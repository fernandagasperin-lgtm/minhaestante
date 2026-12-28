begin;

-- ESTANTE — instalação completa do banco (gerado por scripts/juntar-sql.mjs; não edite à mão).
-- Cole TUDO no SQL Editor de um projeto Supabase NOVO e VAZIO e clique em Run.
-- Não rode no banco da versão antiga do app.

-- Trava de segurança: se já houver tabelas (banco antigo ou instalação repetida), para sem mudar nada.
do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'public') then
    raise exception 'Este banco já tem tabelas. Use um projeto Supabase novo e vazio.';
  end if;
end $$;

-- ===== 0001_fundacao.sql =====
-- Estante 2 — Etapa 1: fundação (perfis, privacidade, conexões)
--
-- Modelo de segurança (vale para todas as migrações):
--   * Nenhuma tabela é legível ou gravável diretamente pelo navegador:
--     RLS ligado, sem policies, e privilégios revogados.
--   * Todo acesso passa por funções em `public` (chamadas via supabase.rpc),
--     que identificam o usuário por auth.uid() e aplicam a privacidade.
--   * Funções auxiliares ficam no schema `app`, que a API não expõe.
--   * Usuários anônimos não executam nada.

create schema if not exists app;
create schema if not exists extensions;
create extension if not exists unaccent with schema extensions;
create extension if not exists pg_trgm with schema extensions;

-- Usuário autenticado ou erro.
create or replace function app.uid() returns uuid
language plpgsql stable as $$
declare v uuid := auth.uid();
begin
  if v is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  return v;
end $$;

-- Texto normalizado para busca: minúsculas, sem acento, sem pontuação.
create or replace function app.norm(t text) returns text
language sql stable set search_path = extensions, pg_catalog as $$
  select btrim(regexp_replace(
    lower(extensions.unaccent(coalesce(t, ''))),
    '[%_\\.,;:!?()\[\]"''’`´\-–—/]+', ' ', 'g'))
$$;

-- Todos os termos de `q` aparecem em `hay` (já normalizado)?
create or replace function app.matches(hay text, q text) returns boolean
language sql stable as $$
  select coalesce(bool_and(hay like '%' || t || '%'), false)
  from unnest(string_to_array(app.norm(q), ' ')) t
  where t <> ''
$$;

-- =========================================================
-- PERFIS
-- visibility:    quem vê a biblioteca  — public | friends (seguidores aprovados) | private
-- requests_from: quem pode pedir opinião — followers | mutual | nobody
-- =========================================================
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text not null unique check (username ~ '^[a-z0-9_.]{3,24}$'),
  display_name text not null check (char_length(display_name) between 1 and 60),
  bio text check (char_length(bio) <= 280),
  avatar_url text,
  visibility text not null default 'friends' check (visibility in ('public', 'friends', 'private')),
  requests_from text not null default 'mutual' check (requests_from in ('followers', 'mutual', 'nobody')),
  language text not null default 'por' check (language ~ '^[a-z]{3}$'),  -- idioma em que prefere ver títulos e capas
  is_admin boolean not null default false,
  search_text text not null default '',
  created_at timestamptz not null default now()
);
create index profiles_search_idx on public.profiles using gin (search_text extensions.gin_trgm_ops);

-- =========================================================
-- CONEXÕES — seguir alguém. Perfil público aceita na hora;
-- nos demais vira solicitação até a pessoa aprovar.
-- =========================================================
create table public.follows (
  follower_id uuid not null references public.profiles (id) on delete cascade,
  followee_id uuid not null references public.profiles (id) on delete cascade,
  status text not null check (status in ('pending', 'accepted')),
  created_at timestamptz not null default now(),
  primary key (follower_id, followee_id),
  check (follower_id <> followee_id)
);
create index follows_followee_idx on public.follows (followee_id, status);

alter table public.profiles enable row level security;
alter table public.follows enable row level security;
revoke all on public.profiles, public.follows from anon, authenticated;

-- Perfil criado automaticamente no cadastro. O username vem dos metadados,
-- é higienizado e ganha sufixo se já existir.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public, app as $$
declare
  v_base text;
  v_name text;
  v_user text;
  n int := 0;
begin
  v_name := left(coalesce(nullif(btrim(new.raw_user_meta_data ->> 'display_name'), ''), 'Leitor'), 60);
  v_base := regexp_replace(lower(extensions.unaccent(coalesce(
    nullif(new.raw_user_meta_data ->> 'username', ''), v_name))), '[^a-z0-9_.]', '', 'g');
  if char_length(v_base) < 3 then v_base := 'leitor'; end if;
  v_base := left(v_base, 20);
  v_user := v_base;
  while exists (select 1 from profiles where username = v_user) loop
    n := n + 1;
    v_user := v_base || n::text;
  end loop;
  insert into profiles (id, username, display_name, search_text)
  values (new.id, v_user, v_name, app.norm(v_name || ' ' || v_user));
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------
-- Regras de privacidade (auxiliares)
-- ---------------------------------------------------------

-- `viewer` segue `owner` com aprovação?
create or replace function app.follows(viewer uuid, owner uuid) returns boolean
language sql stable set search_path = public as $$
  select exists (select 1 from follows f
    where f.follower_id = viewer and f.followee_id = owner and f.status = 'accepted')
$$;

-- `viewer` pode ver a biblioteca de `owner`?
create or replace function app.can_view(viewer uuid, owner uuid) returns boolean
language sql stable set search_path = public as $$
  select viewer = owner or exists (
    select 1 from profiles p
    where p.id = owner
      and (p.visibility = 'public'
        or (p.visibility = 'friends' and app.follows(viewer, owner))))
$$;

-- `viewer` pode pedir opinião a `owner`?
create or replace function app.can_ask(viewer uuid, owner uuid) returns boolean
language sql stable set search_path = public as $$
  select viewer <> owner and app.can_view(viewer, owner) and exists (
    select 1 from profiles p
    where p.id = owner
      and ((p.requests_from = 'followers' and app.follows(viewer, owner))
        or (p.requests_from = 'mutual' and app.follows(viewer, owner) and app.follows(owner, viewer))))
$$;

create or replace function app.lang(v uuid) returns text
language sql stable set search_path = public as $$ select language from profiles where id = v $$;

-- Cartão público de uma pessoa: o mínimo que qualquer usuário logado pode ver.
create or replace function app.person(p public.profiles) returns jsonb
language sql immutable as $$
  select jsonb_build_object(
    'id', p.id, 'username', p.username,
    'display_name', p.display_name, 'avatar_url', p.avatar_url)
$$;

-- Cartão + como eu me relaciono com a pessoa.
create or replace function app.person_rel(v uuid, p public.profiles) returns jsonb
language sql stable set search_path = public as $$
  select app.person(p) || jsonb_build_object(
    'i_follow', (select f.status from follows f where f.follower_id = v and f.followee_id = p.id),
    'follows_me', (select f.status from follows f where f.follower_id = p.id and f.followee_id = v))
$$;

-- ---------------------------------------------------------
-- API
-- ---------------------------------------------------------

create or replace function public.me() returns jsonb
language plpgsql stable security definer set search_path = public, app as $$
declare v uuid := app.uid(); r jsonb;
begin
  select (to_jsonb(p) - 'search_text') || jsonb_build_object(
    'pending_requests', (select count(*) from follows f where f.followee_id = v and f.status = 'pending'))
  into r from profiles p where p.id = v;
  return r;
end $$;

-- p_patch: display_name, username, bio, visibility, requests_from (só o que mudar)
create or replace function public.update_profile(p_patch jsonb) returns jsonb
language plpgsql security definer set search_path = public, app as $$
declare v uuid := app.uid();
begin
  begin
    update profiles set
      display_name = case when p_patch ? 'display_name' then btrim(p_patch ->> 'display_name') else display_name end,
      username = case when p_patch ? 'username' then lower(btrim(p_patch ->> 'username')) else username end,
      bio = case when p_patch ? 'bio' then nullif(btrim(p_patch ->> 'bio'), '') else bio end,
      visibility = case when p_patch ? 'visibility' then p_patch ->> 'visibility' else visibility end,
      requests_from = case when p_patch ? 'requests_from' then p_patch ->> 'requests_from' else requests_from end,
      language = case when p_patch ? 'language' then p_patch ->> 'language' else language end
    where id = v;
  exception
    when unique_violation then raise exception 'username_taken';
    when check_violation then raise exception 'invalid_profile';
  end;
  update profiles set search_text = app.norm(display_name || ' ' || username) where id = v;
  -- Perfil que vira público não tem mais o que aprovar.
  update follows f set status = 'accepted'
  where f.followee_id = v and f.status = 'pending'
    and (select visibility from profiles where id = v) = 'public';
  return public.me();
end $$;

create or replace function public.search_people(p_q text) returns jsonb
language sql stable security definer set search_path = public, app as $$
  select coalesce(jsonb_agg(app.person_rel(app.uid(), p) order by p.display_name), '[]'::jsonb)
  from (
    select * from profiles p
    where p.id <> app.uid() and char_length(app.norm(p_q)) >= 2 and app.matches(p.search_text, p_q)
    order by p.display_name limit 30
  ) p
$$;

create or replace function public.follow(p_user uuid) returns text
language plpgsql security definer set search_path = public, app as $$
declare v uuid := app.uid(); v_status text;
begin
  if p_user = v then raise exception 'cannot_follow_self'; end if;
  insert into follows (follower_id, followee_id, status)
  select v, p.id, case when p.visibility = 'public' then 'accepted' else 'pending' end
  from profiles p where p.id = p_user
  on conflict do nothing;
  select status into v_status from follows where follower_id = v and followee_id = p_user;
  if v_status is null then raise exception 'user_not_found'; end if;
  return v_status;
end $$;

create or replace function public.unfollow(p_user uuid) returns void
language sql security definer set search_path = public, app as $$
  delete from follows where follower_id = app.uid() and followee_id = p_user
$$;

-- Aceitar ou recusar quem pediu para me seguir.
create or replace function public.respond_follow(p_follower uuid, p_accept boolean) returns void
language plpgsql security definer set search_path = public, app as $$
declare v uuid := app.uid();
begin
  if p_accept then
    update follows set status = 'accepted' where follower_id = p_follower and followee_id = v;
  else
    delete from follows where follower_id = p_follower and followee_id = v and status = 'pending';
  end if;
end $$;

create or replace function public.remove_follower(p_user uuid) returns void
language sql security definer set search_path = public, app as $$
  delete from follows where follower_id = p_user and followee_id = app.uid()
$$;

create or replace function public.connections() returns jsonb
language plpgsql stable security definer set search_path = public, app as $$
declare v uuid := app.uid();
begin
  return jsonb_build_object(
    'following', (select coalesce(jsonb_agg(app.person_rel(v, p) order by p.display_name), '[]'::jsonb)
      from follows f join profiles p on p.id = f.followee_id where f.follower_id = v),
    'followers', (select coalesce(jsonb_agg(app.person_rel(v, p) order by p.display_name), '[]'::jsonb)
      from follows f join profiles p on p.id = f.follower_id where f.followee_id = v and f.status = 'accepted'),
    'requests', (select coalesce(jsonb_agg(app.person_rel(v, p) order by f.created_at), '[]'::jsonb)
      from follows f join profiles p on p.id = f.follower_id where f.followee_id = v and f.status = 'pending'));
end $$;

revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated;


-- ===== 0002_biblioteca.sql =====
-- Estante 2 — Etapa 2: catálogo incremental e biblioteca pessoal
--
-- OBRA é a entidade social: é a ela que a leitura de cada pessoa se liga.
-- EDIÇÃO (ISBN, idioma, editora, capa) é opcional e só enriquece o registro.
--
-- Uma obra só é reconhecida como "a mesma" por identificador externo confiável
-- (chave de obra da Open Library, ou ISBN / id de edição já catalogado).
-- Nunca por semelhança de título: livros ambíguos ficam separados até que
-- alguém peça a unificação (ver 0004).

create table public.works (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 300),
  authors text not null default '' check (char_length(authors) <= 300),
  first_year int check (first_year between -3000 and 2200),
  cover_url text check (cover_url ~ '^https://' and char_length(cover_url) <= 500),
  ol_work_key text unique check (ol_work_key ~ '^OL[0-9]+W$'),
  search_text text not null default '',
  created_by uuid references public.profiles (id) on delete set null,
  merged_into uuid references public.works (id),
  created_at timestamptz not null default now()
);
create index works_search_idx on public.works using gin (search_text extensions.gin_trgm_ops);

create table public.editions (
  id uuid primary key default gen_random_uuid(),
  work_id uuid not null references public.works (id) on delete cascade,
  title text check (char_length(title) <= 300),
  isbn13 text unique check (isbn13 ~ '^97[89][0-9]{10}$'),
  publisher text check (char_length(publisher) <= 120),
  language text check (char_length(language) <= 12),
  year int check (year between 1400 and 2200),
  cover_url text check (cover_url ~ '^https://' and char_length(cover_url) <= 500),
  ol_edition_key text unique check (ol_edition_key ~ '^OL[0-9]+M$'),
  google_volume_id text unique check (char_length(google_volume_id) <= 40),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index editions_work_idx on public.editions (work_id);

-- status e posse são independentes: posso ter sem ter lido, e ter lido sem ter.
create table public.library_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  work_id uuid not null references public.works (id) on delete restrict,
  edition_id uuid references public.editions (id) on delete set null,
  status text check (status in ('read', 'reading', 'want')),
  owned boolean not null default false,
  finished_on date,
  private boolean not null default false,       -- esconder este livro de todo mundo
  feed_at timestamptz,                          -- quando aparece no feed (nulo = importação silenciosa)
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, work_id),
  check (status is not null or owned),
  check (finished_on is null or status = 'read')
);
create index library_entries_work_idx on public.library_entries (work_id);
create index library_entries_feed_idx on public.library_entries (feed_at desc) where feed_at is not null;

alter table public.works enable row level security;
alter table public.editions enable row level security;
alter table public.library_entries enable row level security;
revoke all on public.works, public.editions, public.library_entries from anon, authenticated;

-- ---------------------------------------------------------
-- Auxiliares
-- ---------------------------------------------------------

-- Segue os redirecionamentos de obras unificadas.
create or replace function app.live_work(p_work uuid) returns uuid
language plpgsql stable set search_path = public as $$
declare w uuid := p_work; nxt uuid; n int := 0;
begin
  loop
    select merged_into into nxt from works where id = w;
    exit when nxt is null or n > 10;
    w := nxt; n := n + 1;
  end loop;
  return w;
end $$;

create or replace function app.refresh_work_search(p_work uuid) returns void
language sql set search_path = public as $$
  update works w set search_text = app.norm(
    w.title || ' ' || w.authors || ' ' ||
    coalesce((select string_agg(distinct e.title, ' ') from editions e where e.work_id = w.id), ''))
  where w.id = p_work
$$;

create or replace function app.isbn13(t text) returns text
language sql immutable as $$
  select case when regexp_replace(coalesce(t, ''), '[^0-9]', '', 'g') ~ '^97[89][0-9]{10}$'
    then regexp_replace(t, '[^0-9]', '', 'g') end
$$;

-- Códigos de idioma em três letras (as fontes misturam "pt" e "por").
create or replace function app.lang3(t text) returns text
language sql immutable as $$
  select case lower(left(btrim(coalesce(t, '')), 2))
    when '' then null
    when 'pt' then 'por' when 'po' then 'por' when 'en' then 'eng' when 'es' then 'spa' when 'sp' then 'spa'
    when 'it' then 'ita' when 'fr' then 'fre' when 'de' then 'ger' when 'ge' then 'ger'
    else lower(left(btrim(t), 3)) end
$$;

-- Cartão da obra, do jeito que a pessoa espera ver:
--   1º a edição que ela registrou; 2º uma edição no idioma dela; 3º os dados da obra.
-- É isso que deixa a separação obra/edição invisível: quem lê em português vê
-- "Cem anos de solidão", mesmo que a obra tenha sido cadastrada em espanhol.
create or replace function app.work_card(w public.works, e public.editions default null, p_lang text default null) returns jsonb
language sql stable set search_path = public as $$
  select jsonb_build_object(
    'id', w.id,
    'title', coalesce(nullif((e).title, ''), pe.title, w.title),
    'authors', w.authors,
    'year', w.first_year,
    'cover_url', coalesce((e).cover_url, pe.cover_url, w.cover_url))
  from (select 1) one
  left join lateral (
    select ed.title, ed.cover_url from editions ed
    where (e).id is null and p_lang is not null
      and ed.work_id = w.id and ed.language = p_lang and nullif(ed.title, '') is not null
    order by (ed.cover_url is not null) desc, ed.created_at
    limit 1) pe on true
$$;

create or replace function app.edition_json(e public.editions) returns jsonb
language sql immutable as $$
  select jsonb_build_object('id', e.id, 'title', e.title, 'isbn13', e.isbn13, 'publisher', e.publisher,
    'language', e.language, 'year', e.year, 'cover_url', e.cover_url)
$$;

create or replace function app.entry_json(le public.library_entries, p_lang text default null) returns jsonb
language sql stable set search_path = public as $$
  select jsonb_build_object(
    'work', app.work_card(w, e, p_lang),
    'status', le.status, 'owned', le.owned, 'finished_on', le.finished_on,
    'private', le.private, 'edition', case when e.id is not null then app.edition_json(e) end,
    'updated_at', le.updated_at)
  from works w left join editions e on e.id = le.edition_id
  where w.id = le.work_id
$$;

-- Amigos (pessoas que sigo e cuja biblioteca posso ver) com esta obra.
create or replace function app.friends_with_work(v uuid, p_work uuid) returns jsonb
language sql stable set search_path = public as $$
  select coalesce(jsonb_agg(app.person(p) || jsonb_build_object(
      'status', le.status, 'owned', le.owned, 'finished_on', le.finished_on,
      'can_ask', app.can_ask(v, p.id))
    order by le.updated_at desc), '[]'::jsonb)
  from library_entries le
  join profiles p on p.id = le.user_id
  where le.work_id = p_work and not le.private
    and app.follows(v, p.id) and app.can_view(v, p.id)
$$;

-- Garante obra (e edição, se houver identificador) no catálogo. Devolve os ids.
-- p_book: work_id | title, authors, year, cover_url, ol_work_key,
--         isbn13, ol_edition_key, google_volume_id, edition_title, publisher, language, edition_year, edition_cover_url
create or replace function app.upsert_book(v uuid, p_book jsonb, out o_work uuid, out o_edition uuid)
language plpgsql set search_path = public as $$
declare
  b jsonb := p_book;
  v_isbn text := app.isbn13(b ->> 'isbn13');
  v_olw text := nullif(b ->> 'ol_work_key', '');
  v_ole text := nullif(b ->> 'ol_edition_key', '');
  v_gid text := nullif(b ->> 'google_volume_id', '');
  v_title text := left(btrim(coalesce(b ->> 'title', '')), 300);
  v_cover text := case when b ->> 'cover_url' ~ '^https://' then left(b ->> 'cover_url', 500) end;
  v_ecover text := case when b ->> 'edition_cover_url' ~ '^https://' then left(b ->> 'edition_cover_url', 500) end;
  v_other uuid;
begin
  if v_olw !~ '^OL[0-9]+W$' then v_olw := null; end if;
  if v_ole !~ '^OL[0-9]+M$' then v_ole := null; end if;

  if nullif(b ->> 'work_id', '') is not null then
    o_work := app.live_work((b ->> 'work_id')::uuid);
    if not exists (select 1 from works where id = o_work) then raise exception 'work_not_found'; end if;
  end if;

  -- 1) A edição já é conhecida? Então a obra é a dela.
  select e.id, e.work_id into o_edition, v_other from editions e
  where (v_isbn is not null and e.isbn13 = v_isbn)
     or (v_ole is not null and e.ol_edition_key = v_ole)
     or (v_gid is not null and e.google_volume_id = v_gid)
  order by (e.isbn13 = v_isbn) desc nulls last limit 1;
  if o_edition is not null then
    if o_work is null then
      o_work := app.live_work(v_other);
    elsif app.live_work(v_other) <> o_work then
      o_edition := null;   -- edição pertence a outra obra: não força vínculo
    end if;
  end if;

  -- 2) Obra já conhecida pela chave da Open Library?
  if o_work is null and v_olw is not null then
    select id into o_work from works where ol_work_key = v_olw;
  end if;

  -- 3) Obra nova.
  if o_work is null then
    if v_title = '' then raise exception 'title_required'; end if;
    insert into works (title, authors, first_year, cover_url, ol_work_key, created_by)
    values (v_title, left(btrim(coalesce(b ->> 'authors', '')), 300),
      nullif(b ->> 'year', '')::int, v_cover, v_olw, v)
    returning id into o_work;
  else
    -- Completa o que faltava, sem sobrescrever.
    update works set
      cover_url = coalesce(cover_url, v_cover, v_ecover),
      first_year = coalesce(first_year, nullif(b ->> 'year', '')::int),
      ol_work_key = case when ol_work_key is null and v_olw is not null
        and not exists (select 1 from works x where x.ol_work_key = v_olw) then v_olw else ol_work_key end
    where id = o_work;
    -- Mesma edição apontando para duas obras nossas: provável duplicata.
    -- Registra a sugestão; a unificação é sempre decisão humana.
    if v_olw is not null then
      select id into v_other from works where ol_work_key = v_olw and id <> o_work;
      if v_other is not null then
        perform app.note_duplicate(v, o_work, v_other);
      end if;
    end if;
  end if;

  -- 4) Edição nova, se veio algum identificador.
  if o_edition is null and (v_isbn is not null or v_ole is not null or v_gid is not null) then
    insert into editions (work_id, title, isbn13, publisher, language, year, cover_url,
      ol_edition_key, google_volume_id, created_by)
    values (o_work, nullif(left(btrim(coalesce(b ->> 'edition_title', b ->> 'title', '')), 300), ''),
      v_isbn, nullif(left(b ->> 'publisher', 120), ''), app.lang3(b ->> 'language'),
      nullif(b ->> 'edition_year', '')::int, coalesce(v_ecover, v_cover), v_ole, v_gid, v)
    on conflict do nothing
    returning id into o_edition;
  end if;

  perform app.refresh_work_search(o_work);
end $$;

-- Substituída em 0004; aqui só para a função acima compilar em qualquer ordem.
create or replace function app.note_duplicate(v uuid, a uuid, b uuid) returns void
language sql as $$ select $$;

-- Grava o estado de um livro na biblioteca de `v`.
-- p_patch só traz o que muda: status ('read'|'reading'|'want'|null), owned,
-- finished_on, private, edition_id. Sem status e sem posse, o livro sai da biblioteca.
create or replace function app.save_entry(v uuid, p_work uuid, p_patch jsonb, p_silent boolean default false)
returns jsonb
language plpgsql set search_path = public as $$
declare
  cur library_entries;
  v_status text; v_owned boolean; v_private boolean; v_edition uuid; v_finished date;
  v_changed boolean; r library_entries;
begin
  select * into cur from library_entries where user_id = v and work_id = p_work;
  v_status := case when p_patch ? 'status' then nullif(p_patch ->> 'status', '') else cur.status end;
  v_owned := case when p_patch ? 'owned' then coalesce((p_patch ->> 'owned')::boolean, false) else coalesce(cur.owned, false) end;
  v_private := case when p_patch ? 'private' then coalesce((p_patch ->> 'private')::boolean, false) else coalesce(cur.private, false) end;
  v_edition := case when p_patch ? 'edition_id' then nullif(p_patch ->> 'edition_id', '')::uuid else cur.edition_id end;
  v_finished := case
    when v_status is distinct from 'read' then null
    when p_patch ? 'finished_on' then nullif(p_patch ->> 'finished_on', '')::date
    else cur.finished_on end;

  if v_status is not null and v_status not in ('read', 'reading', 'want') then raise exception 'invalid_status'; end if;
  if v_finished > current_date + 1 then raise exception 'finished_in_future'; end if;
  if v_edition is not null and not exists (select 1 from editions where id = v_edition and work_id = p_work) then
    v_edition := null;
  end if;

  if v_status is null and not v_owned then
    delete from library_entries where user_id = v and work_id = p_work;
    return null;
  end if;

  v_changed := cur.id is null or v_status is distinct from cur.status or (v_owned and not cur.owned);

  insert into library_entries as le (user_id, work_id, edition_id, status, owned, finished_on, private, feed_at)
  values (v, p_work, v_edition, v_status, v_owned, v_finished, v_private,
    case when p_silent then null else now() end)
  on conflict (user_id, work_id) do update set
    edition_id = excluded.edition_id, status = excluded.status, owned = excluded.owned,
    finished_on = excluded.finished_on, private = excluded.private, updated_at = now(),
    feed_at = case when v_changed and not p_silent then now() else le.feed_at end
  returning * into r;
  return app.entry_json(r, app.lang(v));
end $$;

-- ---------------------------------------------------------
-- API
-- ---------------------------------------------------------

-- Adiciona um livro (do catálogo, de uma busca externa ou digitado) à minha biblioteca.
create or replace function public.add_book(p_book jsonb, p_patch jsonb) returns jsonb
language plpgsql security definer set search_path = public, app as $$
declare v uuid := app.uid(); w uuid; e uuid; patch jsonb := coalesce(p_patch, '{}'::jsonb);
begin
  select o_work, o_edition into w, e from app.upsert_book(v, p_book);
  if e is not null and not patch ? 'edition_id' then
    patch := patch || jsonb_build_object('edition_id', e);
  end if;
  return app.save_entry(v, w, patch);
end $$;

create or replace function public.save_entry(p_work uuid, p_patch jsonb) returns jsonb
language sql security definer set search_path = public, app as $$
  select app.save_entry(app.uid(), app.live_work(p_work), p_patch)
$$;

-- Biblioteca de alguém (a minha, se p_username for nulo), respeitando a privacidade.
-- Cada item traz também o meu status para o mesmo livro ("em comum").
create or replace function public.library(p_username text default null) returns jsonb
language plpgsql stable security definer set search_path = public, app as $$
declare v uuid := app.uid(); o uuid;
begin
  if p_username is null then o := v;
  else select id into o from profiles where username = lower(p_username); end if;
  if o is null then raise exception 'user_not_found'; end if;
  if not app.can_view(v, o) then return null; end if;
  return (
    select coalesce(jsonb_agg(app.entry_json(le, app.lang(v)) || jsonb_build_object('my_status', mine.status)
      order by le.updated_at desc), '[]'::jsonb)
    from library_entries le
    left join library_entries mine on mine.user_id = v and mine.work_id = le.work_id and o <> v
    where le.user_id = o and (o = v or not le.private));
end $$;

-- Perfil de alguém: o cartão sempre; a biblioteca só se a privacidade permitir.
create or replace function public.get_profile(p_username text) returns jsonb
language plpgsql stable security definer set search_path = public, app as $$
declare v uuid := app.uid(); p profiles; can boolean;
begin
  select * into p from profiles where username = lower(p_username);
  if p.id is null then raise exception 'user_not_found'; end if;
  can := app.can_view(v, p.id);
  return app.person_rel(v, p) || jsonb_build_object(
    'bio', p.bio, 'visibility', p.visibility, 'is_me', p.id = v,
    'can_view', can, 'can_ask', app.can_ask(v, p.id),
    'following', (select count(*) from follows where follower_id = p.id and status = 'accepted'),
    'followers', (select count(*) from follows where followee_id = p.id and status = 'accepted'),
    'counts', case when can then (
      select jsonb_build_object(
        'read', count(*) filter (where status = 'read'),
        'reading', count(*) filter (where status = 'reading'),
        'want', count(*) filter (where status = 'want'),
        'owned', count(*) filter (where owned))
      from library_entries where user_id = p.id and (p.id = v or not private)) end);
end $$;

-- Página da obra: dados, edições conhecidas, meu registro e os amigos que a têm.
create or replace function public.get_work(p_work uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app as $$
declare v uuid := app.uid(); w works; mine library_entries;
begin
  select * into w from works where id = app.live_work(p_work);
  if w.id is null then raise exception 'work_not_found'; end if;
  select * into mine from library_entries where user_id = v and work_id = w.id;
  return jsonb_build_object(
    'work', app.work_card(w, null, app.lang(v)) || jsonb_build_object('ol_work_key', w.ol_work_key, 'original_title', w.title,
      'editable', w.created_by = v or (select is_admin from profiles where id = v)),
    'editions', (select coalesce(jsonb_agg(app.edition_json(e) order by e.language, e.year), '[]'::jsonb)
      from editions e where e.work_id = w.id),
    'mine', case when mine.id is not null then app.entry_json(mine, app.lang(v)) end,
    'friends', app.friends_with_work(v, w.id));
end $$;

-- Busca no catálogo local (título, autor ou ISBN). Vem antes de qualquer consulta externa.
create or replace function public.search_catalog(p_q text) returns jsonb
language plpgsql stable security definer set search_path = public, app as $$
declare v uuid := app.uid(); v_isbn text := app.isbn13(p_q);
begin
  return (
    select coalesce(jsonb_agg(card order by friends desc, title), '[]'::jsonb) from (
      select w.title, jsonb_array_length(app.friends_with_work(v, w.id)) as friends,
        app.work_card(w, (select e from editions e where e.work_id = w.id and nullif(e.title, '') is not null
            and app.matches(app.norm(e.title), p_q) order by (e.language = app.lang(v)) desc nulls last limit 1), app.lang(v)) || jsonb_build_object(
          'friends', jsonb_array_length(app.friends_with_work(v, w.id)),
          'my_status', (select status from library_entries where user_id = v and work_id = w.id)) as card
      from works w
      where w.merged_into is null and (
        (v_isbn is not null and exists (select 1 from editions e where e.work_id = w.id and e.isbn13 = v_isbn))
        or (v_isbn is null and char_length(app.norm(p_q)) >= 2 and app.matches(w.search_text, p_q)))
      limit 30) s);
end $$;

-- Para resultados de busca externa: quais já estão no catálogo, e com quantos amigos.
-- p_items: [{ol_work_key, isbn13, google_volume_id}] → lista paralela de null | {work_id, friends, my_status}
create or replace function public.match_catalog(p_items jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app as $$
declare v uuid := app.uid(); it jsonb; w uuid; r jsonb := '[]'::jsonb;
begin
  for it in select * from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) limit 60 loop
    w := null;
    select id into w from works where ol_work_key = nullif(it ->> 'ol_work_key', '');
    if w is null then
      select work_id into w from editions
      where isbn13 = app.isbn13(it ->> 'isbn13') or google_volume_id = nullif(it ->> 'google_volume_id', '') limit 1;
    end if;
    if w is null then
      r := r || 'null'::jsonb;
    else
      w := app.live_work(w);
      r := r || jsonb_build_array(jsonb_build_object('work_id', w,
        'friends', jsonb_array_length(app.friends_with_work(v, w)),
        'my_status', (select status from library_entries where user_id = v and work_id = w)));
    end if;
  end loop;
  return r;
end $$;

-- Informa a edição que eu li (ISBN, idioma, editora) — sempre opcional.
create or replace function public.set_my_edition(p_work uuid, p_edition jsonb) returns jsonb
language plpgsql security definer set search_path = public, app as $$
declare v uuid := app.uid(); w uuid := app.live_work(p_work); e uuid;
begin
  if not exists (select 1 from library_entries where user_id = v and work_id = w) then
    raise exception 'not_in_library';
  end if;
  if p_edition ? 'id' then
    e := (p_edition ->> 'id')::uuid;
  else
    select id into e from editions where isbn13 = app.isbn13(p_edition ->> 'isbn13') and work_id = w;
    if e is null then
      insert into editions (work_id, title, isbn13, publisher, language, year, created_by)
      values (w, nullif(left(btrim(p_edition ->> 'title'), 300), ''), app.isbn13(p_edition ->> 'isbn13'),
        nullif(left(btrim(p_edition ->> 'publisher'), 120), ''), app.lang3(p_edition ->> 'language'),
        nullif(p_edition ->> 'year', '')::int, v)
      returning id into e;
      perform app.refresh_work_search(w);
    end if;
  end if;
  return app.save_entry(v, w, jsonb_build_object('edition_id', e), true);
end $$;

revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated;


-- ===== 0003_social.sql =====
-- Estante 2 — Etapa 3: feed e conversas sobre um livro
--
-- O feed não tem tabela própria: é a própria biblioteca das pessoas que sigo,
-- ordenada pela última mudança (feed_at).
--
-- Pedir opinião abre uma conversa entre duas pessoas SOBRE UMA OBRA.
-- Não é um chat genérico: toda conversa nasce de um livro que o amigo tem.

create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  work_id uuid not null references public.works (id) on delete restrict,
  asker_id uuid not null references public.profiles (id) on delete cascade,
  friend_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  last_at timestamptz not null default now(),
  unique (work_id, asker_id, friend_id),
  check (asker_id <> friend_id)
);
create index conversations_asker_idx on public.conversations (asker_id, last_at desc);
create index conversations_friend_idx on public.conversations (friend_id, last_at desc);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  sender_id uuid not null references public.profiles (id) on delete cascade,
  body text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index messages_conversation_idx on public.messages (conversation_id, created_at);

alter table public.conversations enable row level security;
alter table public.messages enable row level security;
revoke all on public.conversations, public.messages from anon, authenticated;

-- Atividade recente das pessoas que sigo (e que me deixam ver).
create or replace function public.feed(p_before timestamptz default null, p_limit int default 30) returns jsonb
language plpgsql stable security definer set search_path = public, app as $$
declare v uuid := app.uid();
begin
  return (
    select coalesce(jsonb_agg(item order by feed_at desc), '[]'::jsonb) from (
      select le.feed_at, jsonb_build_object(
        'person', app.person(p), 'work', app.work_card(w, e, app.lang(v)),
        'status', le.status, 'owned', le.owned, 'finished_on', le.finished_on, 'at', le.feed_at,
        'my_status', (select status from library_entries m where m.user_id = v and m.work_id = le.work_id)) as item
      from follows f
      join profiles p on p.id = f.followee_id and p.visibility <> 'private'
      join library_entries le on le.user_id = p.id and not le.private and le.feed_at is not null
      join works w on w.id = le.work_id
      left join editions e on e.id = le.edition_id
      where f.follower_id = v and f.status = 'accepted'
        and (p_before is null or le.feed_at < p_before)
      order by le.feed_at desc
      limit least(greatest(p_limit, 1), 100)) s);
end $$;

-- Pede opinião a um amigo sobre uma obra que ele tem. Reaproveita a conversa se já existir.
create or replace function public.ask_friend(p_work uuid, p_to uuid, p_body text) returns uuid
language plpgsql security definer set search_path = public, app as $$
declare v uuid := app.uid(); w uuid := app.live_work(p_work); c uuid;
begin
  if not app.can_ask(v, p_to) then raise exception 'not_allowed'; end if;
  if not exists (select 1 from library_entries
      where user_id = p_to and work_id = w and not private) then
    raise exception 'not_allowed';
  end if;
  insert into conversations (work_id, asker_id, friend_id) values (w, v, p_to)
  on conflict (work_id, asker_id, friend_id) do update set last_at = now()
  returning id into c;
  insert into messages (conversation_id, sender_id, body) values (c, v, btrim(p_body));
  return c;
end $$;

create or replace function public.send_message(p_conversation uuid, p_body text) returns void
language plpgsql security definer set search_path = public, app as $$
declare v uuid := app.uid();
begin
  update conversations set last_at = now()
  where id = p_conversation and v in (asker_id, friend_id);
  if not found then raise exception 'not_allowed'; end if;
  insert into messages (conversation_id, sender_id, body) values (p_conversation, v, btrim(p_body));
end $$;

create or replace function public.list_conversations() returns jsonb
language plpgsql stable security definer set search_path = public, app as $$
declare v uuid := app.uid();
begin
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
        'id', c.id, 'work', app.work_card(w, null, app.lang(v)), 'person', app.person(p), 'i_asked', c.asker_id = v,
        'last_at', c.last_at,
        'last_body', (select left(m.body, 140) from messages m where m.conversation_id = c.id order by m.created_at desc limit 1),
        'unread', (select count(*) from messages m where m.conversation_id = c.id and m.sender_id <> v and m.read_at is null))
      order by c.last_at desc), '[]'::jsonb)
    from conversations c
    join works w on w.id = c.work_id
    join profiles p on p.id = case when c.asker_id = v then c.friend_id else c.asker_id end
    where v in (c.asker_id, c.friend_id));
end $$;

-- Abre uma conversa e marca como lidas as mensagens recebidas.
create or replace function public.open_conversation(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public, app as $$
declare v uuid := app.uid(); c conversations;
begin
  select * into c from conversations where id = p_id and v in (asker_id, friend_id);
  if c.id is null then raise exception 'not_allowed'; end if;
  update messages set read_at = now()
  where conversation_id = c.id and sender_id <> v and read_at is null;
  return jsonb_build_object(
    'id', c.id,
    'work', (select app.work_card(w, null, app.lang(v)) from works w where w.id = c.work_id),
    'person', (select app.person(p) from profiles p
      where p.id = case when c.asker_id = v then c.friend_id else c.asker_id end),
    'messages', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', m.id, 'mine', m.sender_id = v, 'body', m.body, 'at', m.created_at) order by m.created_at), '[]'::jsonb)
      from messages m where m.conversation_id = c.id));
end $$;

-- me() passa a informar também as mensagens não lidas.
create or replace function public.me() returns jsonb
language plpgsql stable security definer set search_path = public, app as $$
declare v uuid := app.uid(); r jsonb;
begin
  select (to_jsonb(p) - 'search_text') || jsonb_build_object(
    'pending_requests', (select count(*) from follows f where f.followee_id = v and f.status = 'pending'),
    'unread_messages', (select count(*) from messages m join conversations c on c.id = m.conversation_id
      where v in (c.asker_id, c.friend_id) and m.sender_id <> v and m.read_at is null))
  into r from profiles p where p.id = v;
  return r;
end $$;

revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated;


-- ===== 0004_importacao_e_correcoes.sql =====
-- Estante 2 — Etapa 4: importação em lote, correção e unificação de duplicatas

-- Importa vários livros de uma vez, sem inundar o feed dos amigos.
-- p_items: [{book: {...}, patch: {...}}] (até 200 por chamada).
-- Um item com problema não derruba os outros.
create or replace function public.import_books(p_items jsonb) returns jsonb
language plpgsql security definer set search_path = public, app as $$
declare
  v uuid := app.uid(); it jsonb; i int := 0; ok int := 0; failed jsonb := '[]'::jsonb;
  w uuid; e uuid; patch jsonb;
begin
  if jsonb_array_length(coalesce(p_items, '[]'::jsonb)) > 200 then raise exception 'too_many_items'; end if;
  for it in select * from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) loop
    begin
      select o_work, o_edition into w, e from app.upsert_book(v, it -> 'book');
      patch := coalesce(it -> 'patch', '{}'::jsonb);
      if e is not null then patch := patch || jsonb_build_object('edition_id', e); end if;
      perform app.save_entry(v, w, patch, true);
      ok := ok + 1;
    exception when others then
      failed := failed || jsonb_build_array(jsonb_build_object('index', i, 'error', sqlerrm));
    end;
    i := i + 1;
  end loop;
  return jsonb_build_object('imported', ok, 'failed', failed);
end $$;

-- Para linhas de importação SEM ISBN: procura no catálogo uma obra com exatamente o mesmo
-- título (da obra ou de uma edição) E o mesmo autor. Só devolve quando há uma única candidata.
-- O resultado é uma sugestão que a pessoa confirma na tela de revisão — não é unificação.
-- p_items: [{title, authors}] → lista paralela de null | cartão da obra
create or replace function public.match_titles(p_items jsonb) returns jsonb
language plpgsql stable security definer set search_path = public, app as $fn$
declare v uuid := app.uid(); it jsonb; r jsonb := '[]'::jsonb; t text; a text; hits uuid[];
begin
  for it in select * from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) limit 300 loop
    t := app.norm(it ->> 'title');
    -- sobrenome: a última palavra do primeiro autor
    a := (regexp_match(app.norm(split_part(coalesce(it ->> 'authors', ''), ',', 1)), '([^ ]+)$'))[1];
    hits := null;
    if char_length(t) >= 2 and a is not null then
      select array_agg(w.id) into hits from works w
      where w.merged_into is null
        and (' ' || app.norm(w.authors) || ' ') like '% ' || a || ' %'
        and (app.norm(w.title) = t or exists (
          select 1 from editions e where e.work_id = w.id and app.norm(e.title) = t));
    end if;
    if coalesce(array_length(hits, 1), 0) = 1 then
      r := r || jsonb_build_array((select app.work_card(w, null, app.lang(v)) from works w where w.id = hits[1]));
    else
      r := r || 'null'::jsonb;
    end if;
  end loop;
  return r;
end $fn$;

-- =========================================================
-- DUPLICATAS — qualquer pessoa sugere; a unificação é feita por um administrador
-- e nunca apaga a biblioteca de ninguém.
-- =========================================================
create table public.merge_suggestions (
  id uuid primary key default gen_random_uuid(),
  work_a uuid not null references public.works (id) on delete cascade,
  work_b uuid not null references public.works (id) on delete cascade,
  suggested_by uuid references public.profiles (id) on delete set null,
  status text not null default 'open' check (status in ('open', 'merged', 'rejected')),
  created_at timestamptz not null default now(),
  unique (work_a, work_b),
  check (work_a < work_b)
);
alter table public.merge_suggestions enable row level security;
revoke all on public.merge_suggestions from anon, authenticated;

create or replace function app.note_duplicate(v uuid, a uuid, b uuid) returns void
language sql set search_path = public as $$
  insert into merge_suggestions (work_a, work_b, suggested_by)
  select least(a, b), greatest(a, b), v where a <> b
  on conflict do nothing
$$;

create or replace function app.require_admin() returns uuid
language plpgsql stable set search_path = public as $$
declare v uuid := app.uid();
begin
  if not coalesce((select is_admin from profiles where id = v), false) then
    raise exception 'admin_only';
  end if;
  return v;
end $$;

create or replace function public.suggest_merge(p_a uuid, p_b uuid) returns void
language sql security definer set search_path = public, app as $$
  select app.note_duplicate(app.uid(), app.live_work(p_a), app.live_work(p_b))
$$;

create or replace function public.list_merges() returns jsonb
language plpgsql stable security definer set search_path = public, app as $$
begin
  perform app.require_admin();
  return (
    select coalesce(jsonb_agg(jsonb_build_object('id', s.id,
        'a', app.work_card(a) || jsonb_build_object('readers', (select count(*) from library_entries where work_id = a.id)),
        'b', app.work_card(b) || jsonb_build_object('readers', (select count(*) from library_entries where work_id = b.id)))
      order by s.created_at), '[]'::jsonb)
    from public.merge_suggestions s
    join works a on a.id = s.work_a join works b on b.id = s.work_b
    where s.status = 'open');
end $$;

-- Une a obra p_from à p_into. Quem tinha qualquer uma das duas continua com o livro;
-- quem tinha as duas fica com um registro só, somando as informações.
create or replace function public.merge_works(p_from uuid, p_into uuid) returns void
language plpgsql security definer set search_path = public, app as $$
declare v_from uuid := app.live_work(p_from); v_into uuid := app.live_work(p_into); v_key text;
begin
  perform app.require_admin();
  if v_from = v_into then return; end if;

  update library_entries t set
    status = coalesce(t.status, s.status), owned = t.owned or s.owned,
    finished_on = case when coalesce(t.status, s.status) = 'read' then coalesce(t.finished_on, s.finished_on) end,
    edition_id = coalesce(t.edition_id, s.edition_id)
  from library_entries s
  where s.work_id = v_from and t.work_id = v_into and s.user_id = t.user_id;
  delete from library_entries s where s.work_id = v_from
    and exists (select 1 from library_entries t where t.work_id = v_into and t.user_id = s.user_id);
  update library_entries set work_id = v_into where work_id = v_from;

  update editions set work_id = v_into where work_id = v_from;

  update messages m set conversation_id = t.id
  from conversations s join conversations t
    on t.work_id = v_into and t.asker_id = s.asker_id and t.friend_id = s.friend_id
  where s.work_id = v_from and m.conversation_id = s.id;
  delete from conversations s where s.work_id = v_from
    and exists (select 1 from conversations t
      where t.work_id = v_into and t.asker_id = s.asker_id and t.friend_id = s.friend_id);
  update conversations set work_id = v_into where work_id = v_from;

  select ol_work_key into v_key from works where id = v_from;
  update works set merged_into = v_into, ol_work_key = null where id = v_from;
  update works w set
    ol_work_key = coalesce(w.ol_work_key, v_key),
    cover_url = coalesce(w.cover_url, (select cover_url from works where id = v_from)),
    first_year = coalesce(w.first_year, (select first_year from works where id = v_from))
  where w.id = v_into;
  perform app.refresh_work_search(v_into);

  update public.merge_suggestions set status = 'merged'
  where status = 'open' and v_from in (work_a, work_b);
end $$;

create or replace function public.reject_merge(p_id uuid) returns void
language plpgsql security definer set search_path = public, app as $$
begin
  perform app.require_admin();
  update public.merge_suggestions set status = 'rejected' where id = p_id;
end $$;

-- Correção de dados da obra: quem cadastrou ou um administrador.
create or replace function public.update_work(p_work uuid, p_patch jsonb) returns void
language plpgsql security definer set search_path = public, app as $$
declare v uuid := app.uid(); w uuid := app.live_work(p_work);
begin
  if not exists (select 1 from works where id = w and created_by = v)
     and not coalesce((select is_admin from profiles where id = v), false) then
    raise exception 'not_allowed';
  end if;
  update works set
    title = case when p_patch ? 'title' then left(btrim(p_patch ->> 'title'), 300) else title end,
    authors = case when p_patch ? 'authors' then left(btrim(p_patch ->> 'authors'), 300) else authors end,
    first_year = case when p_patch ? 'year' then nullif(p_patch ->> 'year', '')::int else first_year end,
    cover_url = case when p_patch ? 'cover_url' then nullif(p_patch ->> 'cover_url', '') else cover_url end
  where id = w;
  perform app.refresh_work_search(w);
end $$;

revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated;


-- ===== 0005_convites.sql =====
-- =========================================================
-- CONVITES: enquanto houver ao menos um código em app.invites, só cria conta quem informar um deles.
-- A checagem acontece no banco, antes de o usuário existir — não dá para contornar pelo site.
-- Tabela vazia = cadastro aberto (é assim no banco de testes local).
--   Trocar o código:   update app.invites set code = 'novo-codigo';
--   Abrir o cadastro:  delete from app.invites;
-- =========================================================
create table app.invites (code text primary key check (code = lower(code) and char_length(code) >= 6));

create or replace function public.check_invite() returns trigger
language plpgsql security definer set search_path = public, app as $fn$
begin
  if exists (select 1 from app.invites)
     and not exists (select 1 from app.invites i where i.code = lower(btrim(coalesce(new.raw_user_meta_data ->> 'invite', '')))) then
    raise exception 'invite_required';
  end if;
  -- o código não fica guardado nos dados da conta
  new.raw_user_meta_data := coalesce(new.raw_user_meta_data, '{}'::jsonb) - 'invite';
  return new;
end $fn$;

create trigger check_invite before insert on auth.users
  for each row execute function public.check_invite();

revoke execute on function public.check_invite() from public, anon, authenticated;


-- ===== 0006_google_e_convite.sql =====
-- =========================================================
-- ENTRAR COM GOOGLE, mantendo o convite obrigatório.
--
-- Pelo Google não há como informar o código na hora em que a conta nasce. Então:
--   * cadastro por e-mail: continua igual — sem código válido, a conta nem é criada;
--   * cadastro pelo Google: a conta nasce SEM perfil. Sem perfil, nenhuma função do app
--     responde (app.uid() recusa). O perfil só é criado quando a pessoa informa um código
--     válido em redeem_invite().
-- =========================================================

-- Cria o perfil a partir dos dados da conta (nome e username higienizados, sufixo se repetir).
create or replace function app.create_profile(p_id uuid, p_meta jsonb) returns void
language plpgsql security definer set search_path = public, app as $fn$
declare
  v_base text; v_name text; v_user text; n int := 0;
begin
  v_name := left(coalesce(nullif(btrim(p_meta ->> 'display_name'), ''), nullif(btrim(p_meta ->> 'full_name'), ''),
    nullif(btrim(p_meta ->> 'name'), ''), 'Leitor'), 60);
  v_base := regexp_replace(lower(extensions.unaccent(coalesce(nullif(p_meta ->> 'username', ''), v_name))), '[^a-z0-9_.]', '', 'g');
  if char_length(v_base) < 3 then v_base := 'leitor'; end if;
  v_base := left(v_base, 20);
  v_user := v_base;
  while exists (select 1 from profiles where username = v_user) loop
    n := n + 1;
    v_user := v_base || n::text;
  end loop;
  insert into profiles (id, username, display_name, search_text)
  values (p_id, v_user, v_name, app.norm(v_name || ' ' || v_user));
end $fn$;

-- Conta criada por e-mail é a única que pode trazer o código nos próprios dados.
create or replace function app.is_email_signup(p_app_meta jsonb) returns boolean
language sql immutable as $fn$ select coalesce(p_app_meta ->> 'provider', 'email') = 'email' $fn$;

create or replace function public.check_invite() returns trigger
language plpgsql security definer set search_path = public, app as $fn$
begin
  if app.is_email_signup(new.raw_app_meta_data)
     and exists (select 1 from app.invites)
     and not exists (select 1 from app.invites i where i.code = lower(btrim(coalesce(new.raw_user_meta_data ->> 'invite', '')))) then
    raise exception 'invite_required';
  end if;
  -- o código não fica guardado nos dados da conta
  new.raw_user_meta_data := coalesce(new.raw_user_meta_data, '{}'::jsonb) - 'invite';
  return new;
end $fn$;

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public, app as $fn$
begin
  -- Pelo Google, com convites ativos: sem perfil até informar o código.
  if not app.is_email_signup(new.raw_app_meta_data) and exists (select 1 from app.invites) then
    return new;
  end if;
  perform app.create_profile(new.id, new.raw_user_meta_data);
  return new;
end $fn$;

-- Toda função do app passa por aqui: sem perfil (convite ainda não informado), nada responde.
create or replace function app.uid() returns uuid
language plpgsql stable security definer set search_path = public, app as $fn$
declare v uuid := auth.uid();
begin
  if v is null then
    raise exception 'not_authenticated' using errcode = '28000';
  end if;
  if not exists (select 1 from public.profiles where id = v) then
    raise exception 'invite_required' using errcode = '28000';
  end if;
  return v;
end $fn$;

-- "Quem sou eu": devolve null para quem entrou mas ainda não tem perfil, em vez de erro.
create or replace function public.me() returns jsonb
language plpgsql stable security definer set search_path = public, app as $fn$
declare v uuid := auth.uid(); r jsonb;
begin
  if v is null then raise exception 'not_authenticated' using errcode = '28000'; end if;
  select (to_jsonb(p) - 'search_text') || jsonb_build_object(
    'pending_requests', (select count(*) from follows f where f.followee_id = v and f.status = 'pending'),
    'unread_messages', (select count(*) from messages m join conversations c on c.id = m.conversation_id
      where v in (c.asker_id, c.friend_id) and m.sender_id <> v and m.read_at is null))
  into r from profiles p where p.id = v;
  return r;
end $fn$;

-- Informa o código de convite depois de entrar pelo Google. Código errado: nada é criado.
create or replace function public.redeem_invite(p_code text) returns jsonb
language plpgsql security definer set search_path = public, app as $fn$
declare v uuid := auth.uid(); u auth.users;
begin
  if v is null then raise exception 'not_authenticated' using errcode = '28000'; end if;
  if not exists (select 1 from profiles where id = v) then
    if exists (select 1 from app.invites)
       and not exists (select 1 from app.invites i where i.code = lower(btrim(coalesce(p_code, '')))) then
      perform pg_sleep(1);  -- desestimula tentativa e erro
      raise exception 'invite_invalid';
    end if;
    select * into u from auth.users where id = v;
    if u.id is null then raise exception 'not_authenticated' using errcode = '28000'; end if;
    perform app.create_profile(v, u.raw_user_meta_data);
  end if;
  return public.me();
end $fn$;

revoke execute on function public.check_invite() from public, anon, authenticated;
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.redeem_invite(text) from public, anon;
grant execute on function public.redeem_invite(text) to authenticated;
revoke execute on function public.me() from public, anon;
grant execute on function public.me() to authenticated;


-- ===== 0007_link_de_convite.sql =====
-- =========================================================
-- LINK DE CONVITE: quem já participa pode chamar outras pessoas.
-- Devolve o código em vigor só para quem tem perfil (app.uid() recusa os demais).
-- Sem código cadastrado (cadastro aberto), devolve null.
-- =========================================================
create or replace function public.invite_code() returns text
language plpgsql stable security definer set search_path = public, app as $fn$
begin
  perform app.uid();
  return (select code from app.invites order by code limit 1);
end $fn$;

revoke execute on function public.invite_code() from public, anon;
grant execute on function public.invite_code() to authenticated;


-- ===== 0008_leituras_desafios_clubes.sql =====
-- =========================================================
-- LEITURAS, METAS, DESAFIOS E CLUBES
-- Um único registro de leitura (reading_logs) alimenta tudo: progresso do livro,
-- calendário, metas pessoais, desafios entre amigos e o andamento nos clubes.
-- Como no resto do app: tabelas fechadas por RLS, acesso só pelas funções.
-- =========================================================

-- ---------- Progresso no próprio livro ----------
alter table public.library_entries
  add column pages_total int check (pages_total between 1 and 20000),
  add column page_now int not null default 0 check (page_now >= 0),
  add column unit text not null default 'page' check (unit in ('page', 'percent')),
  add column started_on date,
  add column favorite boolean not null default false;

alter table public.profiles add column share_reading boolean not null default true;

create table public.reading_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  work_id uuid not null references public.works (id) on delete restrict,
  logged_on date not null default current_date,
  page int not null check (page >= 0),            -- até onde chegou
  pages int not null default 0 check (pages >= 0), -- páginas lidas neste registro (0 em livro por porcentagem)
  note text check (char_length(note) <= 500),
  created_at timestamptz not null default now()
);
create index reading_logs_user_idx on public.reading_logs (user_id, logged_on);
create index reading_logs_work_idx on public.reading_logs (work_id);

create table public.goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  kind text not null check (kind in ('books', 'pages', 'days_week', 'pages_day', 'work')),
  target int not null check (target between 1 and 1000000),
  work_id uuid references public.works (id) on delete set null,
  starts_on date not null default current_date,
  ends_on date,
  visibility text not null default 'private' check (visibility in ('private', 'friends', 'public')),
  created_at timestamptz not null default now(),
  check (ends_on is null or ends_on >= starts_on)
);
create index goals_user_idx on public.goals (user_id);

create table public.shelves (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  visibility text not null default 'friends' check (visibility in ('private', 'friends', 'public')),
  created_at timestamptz not null default now()
);
create table public.shelf_items (
  shelf_id uuid not null references public.shelves (id) on delete cascade,
  work_id uuid not null references public.works (id) on delete cascade,
  added_at timestamptz not null default now(),
  primary key (shelf_id, work_id)
);

create table public.challenges (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  rules text check (char_length(rules) <= 500),
  kind text not null check (kind in ('books', 'pages', 'days', 'work')),
  target int not null check (target between 1 and 1000000),
  work_id uuid references public.works (id) on delete set null,
  starts_on date not null,
  ends_on date not null,
  ranking boolean not null default true,
  code text not null unique default substr(replace(gen_random_uuid()::text, '-', ''), 1, 10),
  created_at timestamptz not null default now(),
  check (ends_on >= starts_on)
);
create table public.challenge_members (
  challenge_id uuid not null references public.challenges (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  joined_at timestamptz not null default now(),
  primary key (challenge_id, user_id)
);

create table public.clubs (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  description text check (char_length(description) <= 500),
  code text not null unique default substr(replace(gen_random_uuid()::text, '-', ''), 1, 10),
  created_at timestamptz not null default now()
);
create table public.club_members (
  club_id uuid not null references public.clubs (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role text not null default 'member' check (role in ('admin', 'member')),
  joined_at timestamptz not null default now(),
  primary key (club_id, user_id)
);
-- Leituras do clube: a atual, as já feitas e as candidatas à próxima.
create table public.club_reads (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs (id) on delete cascade,
  work_id uuid not null references public.works (id) on delete cascade,
  status text not null check (status in ('candidate', 'current', 'done')),
  proposed_by uuid references public.profiles (id) on delete set null,
  started_on date,
  finished_on date,
  created_at timestamptz not null default now(),
  unique (club_id, work_id)
);
create table public.club_votes (
  read_id uuid not null references public.club_reads (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  primary key (read_id, user_id)
);
create table public.club_milestones (
  id uuid primary key default gen_random_uuid(),
  read_id uuid not null references public.club_reads (id) on delete cascade,
  label text not null check (char_length(label) between 1 and 120),
  until_page int check (until_page >= 0),
  due_on date
);
create table public.club_posts (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs (id) on delete cascade,
  read_id uuid references public.club_reads (id) on delete set null,
  user_id uuid not null references public.profiles (id) on delete cascade,
  body text not null check (char_length(body) between 1 and 2000),
  spoiler_page int check (spoiler_page >= 0),  -- o texto comenta o livro até esta página
  created_at timestamptz not null default now()
);
create index club_posts_idx on public.club_posts (club_id, created_at desc);
create table public.club_meetings (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references public.clubs (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 120),
  starts_at timestamptz not null,
  place text check (char_length(place) <= 300),
  created_at timestamptz not null default now()
);

do $do$
declare t text;
begin
  foreach t in array array['reading_logs', 'goals', 'shelves', 'shelf_items', 'challenges', 'challenge_members',
    'clubs', 'club_members', 'club_reads', 'club_votes', 'club_milestones', 'club_posts', 'club_meetings'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $do$;

-- ---------- Apoio ----------
create or replace function app.week_start(d date) returns date
language sql immutable as $fn$ select d - extract(dow from d)::int $fn$;

-- Posso ver algo de `owner` com esta visibilidade?
create or replace function app.sees(viewer uuid, owner uuid, vis text) returns boolean
language sql stable set search_path = public, app as $fn$
  select viewer = owner or vis = 'public' or (vis = 'friends' and app.follows(viewer, owner))
$fn$;

create or replace function app.card(p_work uuid, v uuid) returns jsonb
language sql stable set search_path = public, app as $fn$
  select app.work_card(w, null, app.lang(v)) from works w where p_work is not null and w.id = app.live_work(p_work)
$fn$;

-- O registro do livro agora leva também o progresso.
create or replace function app.entry_json(le public.library_entries, p_lang text default null) returns jsonb
language sql stable set search_path = public as $fn$
  select jsonb_build_object(
    'work', app.work_card(w, e, p_lang),
    'status', le.status, 'owned', le.owned, 'finished_on', le.finished_on,
    'private', le.private, 'edition', case when e.id is not null then app.edition_json(e) end,
    'updated_at', le.updated_at,
    'page_now', le.page_now, 'pages_total', le.pages_total, 'unit', le.unit,
    'started_on', le.started_on, 'favorite', le.favorite)
  from works w left join editions e on e.id = le.edition_id
  where w.id = le.work_id
$fn$;

-- Quando duas obras são unificadas, o que apontava para a antiga passa a apontar para a nova.
create or replace function app.follow_merge() returns trigger
language plpgsql security definer set search_path = public, app as $fn$
begin
  if new.merged_into is not null and old.merged_into is null then
    update reading_logs set work_id = new.merged_into where work_id = new.id;
    update goals set work_id = new.merged_into where work_id = new.id;
    update challenges set work_id = new.merged_into where work_id = new.id;
    delete from shelf_items s where s.work_id = new.id
      and exists (select 1 from shelf_items t where t.shelf_id = s.shelf_id and t.work_id = new.merged_into);
    update shelf_items set work_id = new.merged_into where work_id = new.id;
    delete from club_reads s where s.work_id = new.id
      and exists (select 1 from club_reads t where t.club_id = s.club_id and t.work_id = new.merged_into);
    update club_reads set work_id = new.merged_into where work_id = new.id;
  end if;
  return new;
end $fn$;
create trigger follow_merge after update of merged_into on public.works
  for each row execute function app.follow_merge();

-- =========================================================
-- REGISTRAR LEITURA
-- =========================================================
-- p_page: até onde chegou (página, ou porcentagem quando a unidade é 'percent').
create or replace function public.log_reading(p_work uuid, p_page int, p_date date default null,
  p_note text default null, p_total int default null, p_unit text default null) returns jsonb
language plpgsql security definer set search_path = public, app as $fn$
declare
  v uuid := app.uid(); w uuid := app.live_work(p_work); le library_entries;
  d date := coalesce(p_date, current_date); pg int := p_page; u text; tot int; delta int; fin boolean := false;
begin
  if not exists (select 1 from works where id = w) then raise exception 'work_not_found'; end if;
  if pg is null or pg < 0 then raise exception 'invalid_page'; end if;
  if d > current_date + 1 then raise exception 'finished_in_future'; end if;
  select * into le from library_entries where user_id = v and work_id = w;
  if le.id is null or le.status is null or le.status = 'want' then
    perform app.save_entry(v, w, jsonb_build_object('status', 'reading'));
    select * into le from library_entries where user_id = v and work_id = w;
  end if;
  u := coalesce(nullif(p_unit, ''), le.unit, 'page');
  if u not in ('page', 'percent') then raise exception 'invalid_page'; end if;
  tot := case when u = 'percent' then 100 else coalesce(p_total, case when le.unit = 'page' then le.pages_total end) end;
  if tot is not null and (tot < 1 or tot > 20000) then raise exception 'invalid_page'; end if;
  if tot is not null and pg > tot then pg := tot; end if;
  delta := case when u = 'page' and le.unit = 'page' then greatest(pg - le.page_now, 0)
                when u = 'page' then pg else 0 end;
  insert into reading_logs (user_id, work_id, logged_on, page, pages, note)
  values (v, w, d, pg, delta, nullif(btrim(coalesce(p_note, '')), ''));
  update library_entries set page_now = pg, pages_total = tot, unit = u,
    started_on = least(coalesce(started_on, d), d), updated_at = now()
  where id = le.id;
  if tot is not null and pg >= tot and le.status = 'reading' then
    perform app.save_entry(v, w, jsonb_build_object('status', 'read', 'finished_on', least(d, current_date)));
    fin := true;
  end if;
  return jsonb_build_object('finished', fin, 'pages', delta,
    'entry', (select app.entry_json(x, app.lang(v)) from library_entries x where x.id = le.id));
end $fn$;

-- Corrigir um registro: data, anotação e páginas contadas.
create or replace function public.update_log(p_id uuid, p_patch jsonb) returns void
language plpgsql security definer set search_path = public, app as $fn$
declare v uuid := app.uid();
begin
  update reading_logs set
    logged_on = case when p_patch ? 'logged_on' then (p_patch ->> 'logged_on')::date else logged_on end,
    note = case when p_patch ? 'note' then nullif(btrim(p_patch ->> 'note'), '') else note end,
    pages = case when p_patch ? 'pages' then greatest((p_patch ->> 'pages')::int, 0) else pages end
  where id = p_id and user_id = v and coalesce((p_patch ->> 'logged_on')::date, logged_on) <= current_date + 1;
  if not found then raise exception 'not_yours'; end if;
end $fn$;

-- Apagar um registro: o livro volta para a última página registrada antes dele.
create or replace function public.delete_log(p_id uuid) returns void
language plpgsql security definer set search_path = public, app as $fn$
declare v uuid := app.uid(); w uuid;
begin
  delete from reading_logs where id = p_id and user_id = v returning work_id into w;
  if w is null then raise exception 'not_yours'; end if;
  update library_entries set page_now = coalesce((select rl.page from reading_logs rl
      where rl.user_id = v and rl.work_id = w order by rl.logged_on desc, rl.created_at desc limit 1), 0)
  where user_id = v and work_id = w;
end $fn$;

-- Ajustes do meu registro que não mexem no feed: total de páginas, unidade, início, favorito.
create or replace function public.set_entry_extra(p_work uuid, p_patch jsonb) returns jsonb
language plpgsql security definer set search_path = public, app as $fn$
declare v uuid := app.uid(); w uuid := app.live_work(p_work); r library_entries;
begin
  begin
    update library_entries set
      pages_total = case when p_patch ? 'pages_total' then nullif(p_patch ->> 'pages_total', '')::int else pages_total end,
      unit = case when p_patch ? 'unit' then p_patch ->> 'unit' else unit end,
      started_on = case when p_patch ? 'started_on' then nullif(p_patch ->> 'started_on', '')::date else started_on end,
      favorite = case when p_patch ? 'favorite' then coalesce((p_patch ->> 'favorite')::boolean, false) else favorite end
    where user_id = v and work_id = w returning * into r;
  exception when check_violation then raise exception 'invalid_page';
  end;
  if r.id is null then raise exception 'not_in_library'; end if;
  return app.entry_json(r, app.lang(v));
end $fn$;

-- Tudo o que a página Leituras (e o início) precisa, de mim ou de alguém que me deixa ver.
create or replace function public.reading_overview(p_username text default null, p_year int default null) returns jsonb
language plpgsql stable security definer set search_path = public, app as $fn$
declare
  v uuid := app.uid(); o uuid; y int := coalesce(p_year, extract(year from current_date)::int);
  d0 date; d1 date;
begin
  if p_username is null then o := v; else select id into o from profiles where username = lower(p_username); end if;
  if o is null then raise exception 'user_not_found'; end if;
  if not app.can_view(v, o) then return null; end if;
  if o <> v and not (select share_reading from profiles where id = o) then return null; end if;
  d0 := make_date(y, 1, 1); d1 := make_date(y, 12, 31);
  return jsonb_build_object(
    'year', y,
    'reading', (select coalesce(jsonb_agg(app.entry_json(le, app.lang(v)) order by le.updated_at desc), '[]'::jsonb)
      from library_entries le where le.user_id = o and le.status = 'reading' and (o = v or not le.private)),
    'days', (select coalesce(jsonb_agg(jsonb_build_object('d', t.d, 'pages', t.p) order by t.d), '[]'::jsonb) from (
      select rl.logged_on d, sum(rl.pages) p from reading_logs rl
      where rl.user_id = o and rl.logged_on between d0 and d1
        and (o = v or not exists (select 1 from library_entries le where le.user_id = o and le.work_id = rl.work_id and le.private))
      group by rl.logged_on) t),
    'finished', (select coalesce(jsonb_agg(app.entry_json(le, app.lang(v)) order by le.finished_on), '[]'::jsonb)
      from library_entries le where le.user_id = o and le.status = 'read' and le.finished_on between d0 and d1
        and (o = v or not le.private)),
    'logs', case when o = v then (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'work', app.card(t.work_id, v),
        'logged_on', t.logged_on, 'page', t.page, 'pages', t.pages, 'note', t.note) order by t.logged_on desc, t.created_at desc), '[]'::jsonb)
      from (select * from reading_logs rl where rl.user_id = v order by rl.logged_on desc, rl.created_at desc limit 40) t) end);
end $fn$;

-- =========================================================
-- METAS
-- =========================================================
create or replace function app.goal_json(g public.goals, v uuid) returns jsonb
language sql stable set search_path = public, app as $fn$
  select jsonb_build_object('id', g.id, 'name', g.name, 'kind', g.kind, 'target', g.target,
    'starts_on', g.starts_on, 'ends_on', g.ends_on, 'visibility', g.visibility,
    'work', app.card(g.work_id, v),
    'value', coalesce(case g.kind
      when 'books' then (select count(*) from library_entries le where le.user_id = g.user_id and le.status = 'read'
        and le.finished_on >= g.starts_on and le.finished_on <= coalesce(g.ends_on, current_date + 1))
      when 'pages' then (select sum(rl.pages) from reading_logs rl where rl.user_id = g.user_id
        and rl.logged_on >= g.starts_on and rl.logged_on <= coalesce(g.ends_on, current_date + 1))
      when 'days_week' then (select count(distinct rl.logged_on) from reading_logs rl where rl.user_id = g.user_id
        and rl.logged_on >= greatest(app.week_start(current_date), g.starts_on))
      when 'pages_day' then (select sum(rl.pages) from reading_logs rl where rl.user_id = g.user_id and rl.logged_on = current_date)
      when 'work' then (select case when le.status = 'read' then g.target
          when le.pages_total > 0 then least(g.target, le.page_now * g.target / le.pages_total) else 0 end
        from library_entries le where le.user_id = g.user_id and le.work_id = app.live_work(g.work_id))
    end, 0))
$fn$;

create or replace function public.goals(p_username text default null) returns jsonb
language plpgsql stable security definer set search_path = public, app as $fn$
declare v uuid := app.uid(); o uuid;
begin
  if p_username is null then o := v; else select id into o from profiles where username = lower(p_username); end if;
  if o is null then raise exception 'user_not_found'; end if;
  return (select coalesce(jsonb_agg(app.goal_json(g, v) order by g.created_at), '[]'::jsonb)
    from goals g where g.user_id = o and app.sees(v, o, g.visibility));
end $fn$;

-- p_goal: {id?, name, kind, target, work_id?, starts_on?, ends_on?, visibility?}
create or replace function public.save_goal(p_goal jsonb) returns jsonb
language plpgsql security definer set search_path = public, app as $fn$
declare v uuid := app.uid(); g goals; w uuid := app.live_work(nullif(p_goal ->> 'work_id', '')::uuid);
begin
  if btrim(coalesce(p_goal ->> 'name', '')) = '' then raise exception 'name_required'; end if;
  if (p_goal ->> 'kind') = 'work' and w is null then raise exception 'work_not_found'; end if;
  begin
    if p_goal ? 'id' then
      update goals set name = btrim(p_goal ->> 'name'), target = (p_goal ->> 'target')::int,
        ends_on = nullif(p_goal ->> 'ends_on', '')::date,
        starts_on = coalesce(nullif(p_goal ->> 'starts_on', '')::date, starts_on),
        visibility = coalesce(p_goal ->> 'visibility', visibility)
      where id = (p_goal ->> 'id')::uuid and user_id = v returning * into g;
      if g.id is null then raise exception 'not_yours'; end if;
    else
      if (select count(*) from goals where user_id = v) >= 30 then raise exception 'too_many'; end if;
      insert into goals (user_id, name, kind, target, work_id, starts_on, ends_on, visibility)
      values (v, btrim(p_goal ->> 'name'), p_goal ->> 'kind', (p_goal ->> 'target')::int, w,
        coalesce(nullif(p_goal ->> 'starts_on', '')::date, current_date), nullif(p_goal ->> 'ends_on', '')::date,
        coalesce(p_goal ->> 'visibility', 'private'))
      returning * into g;
    end if;
  exception when check_violation or not_null_violation then raise exception 'invalid_goal';
  end;
  return app.goal_json(g, v);
end $fn$;

create or replace function public.delete_goal(p_id uuid) returns void
language sql security definer set search_path = public, app as $fn$
  delete from goals where id = p_id and user_id = app.uid()
$fn$;

-- =========================================================
-- ESTANTES PERSONALIZADAS
-- =========================================================
create or replace function public.shelves(p_username text default null) returns jsonb
language plpgsql stable security definer set search_path = public, app as $fn$
declare v uuid := app.uid(); o uuid;
begin
  if p_username is null then o := v; else select id into o from profiles where username = lower(p_username); end if;
  if o is null then raise exception 'user_not_found'; end if;
  if not app.can_view(v, o) then return '[]'::jsonb; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'visibility', s.visibility,
      'works', (select coalesce(jsonb_agg(app.card(si.work_id, v) order by si.added_at desc), '[]'::jsonb)
        from shelf_items si where si.shelf_id = s.id
          and (o = v or not exists (select 1 from library_entries le where le.user_id = o and le.work_id = si.work_id and le.private))))
      order by s.created_at), '[]'::jsonb)
    from shelves s where s.user_id = o and app.sees(v, o, s.visibility));
end $fn$;

create or replace function public.save_shelf(p_shelf jsonb) returns uuid
language plpgsql security definer set search_path = public, app as $fn$
declare v uuid := app.uid(); r uuid;
begin
  begin
    if p_shelf ? 'id' then
      update shelves set name = btrim(p_shelf ->> 'name'), visibility = coalesce(p_shelf ->> 'visibility', visibility)
      where id = (p_shelf ->> 'id')::uuid and user_id = v returning id into r;
      if r is null then raise exception 'not_yours'; end if;
    else
      if (select count(*) from shelves where user_id = v) >= 40 then raise exception 'too_many'; end if;
      insert into shelves (user_id, name, visibility)
      values (v, btrim(p_shelf ->> 'name'), coalesce(p_shelf ->> 'visibility', 'friends')) returning id into r;
    end if;
  exception when check_violation or not_null_violation then raise exception 'name_required';
  end;
  return r;
end $fn$;

create or replace function public.delete_shelf(p_id uuid) returns void
language sql security definer set search_path = public, app as $fn$
  delete from shelves where id = p_id and user_id = app.uid()
$fn$;

create or replace function public.set_shelf_item(p_shelf uuid, p_work uuid, p_on boolean) returns void
language plpgsql security definer set search_path = public, app as $fn$
declare v uuid := app.uid(); w uuid := app.live_work(p_work);
begin
  if not exists (select 1 from shelves where id = p_shelf and user_id = v) then raise exception 'not_yours'; end if;
  if p_on then
    insert into shelf_items (shelf_id, work_id) values (p_shelf, w) on conflict do nothing;
  else
    delete from shelf_items where shelf_id = p_shelf and work_id = w;
  end if;
end $fn$;

-- =========================================================
-- DESAFIOS ENTRE AMIGOS
-- =========================================================
-- Quanto `u` já fez no desafio. Livros marcados como privados ficam de fora.
create or replace function app.challenge_value(c public.challenges, u uuid) returns int
language sql stable set search_path = public, app as $fn$
  select coalesce(case c.kind
    when 'books' then (select count(*) from library_entries le where le.user_id = u and le.status = 'read' and not le.private
      and le.finished_on between c.starts_on and c.ends_on)
    when 'pages' then (select sum(rl.pages) from reading_logs rl where rl.user_id = u and rl.logged_on between c.starts_on and c.ends_on
      and not exists (select 1 from library_entries le where le.user_id = u and le.work_id = rl.work_id and le.private))
    when 'days' then (select count(distinct rl.logged_on) from reading_logs rl where rl.user_id = u and rl.logged_on between c.starts_on and c.ends_on)
    when 'work' then (select case when le.status = 'read' then c.target
        when le.pages_total > 0 then least(c.target, le.page_now * c.target / le.pages_total) else 0 end
      from library_entries le where le.user_id = u and le.work_id = app.live_work(c.work_id) and not le.private)
  end, 0)::int
$fn$;

create or replace function app.challenge_json(c public.challenges, v uuid, p_full boolean) returns jsonb
language sql stable set search_path = public, app as $fn$
  select jsonb_build_object('id', c.id, 'name', c.name, 'rules', c.rules, 'kind', c.kind, 'target', c.target,
    'starts_on', c.starts_on, 'ends_on', c.ends_on, 'ranking', c.ranking, 'work', app.card(c.work_id, v),
    'is_owner', c.owner_id = v, 'owner', (select app.person(p) from profiles p where p.id = c.owner_id),
    'member', exists (select 1 from challenge_members m where m.challenge_id = c.id and m.user_id = v),
    'count', (select count(*) from challenge_members m where m.challenge_id = c.id),
    'mine', app.challenge_value(c, v))
  || case when p_full then jsonb_build_object('code', c.code,
    'members', (select coalesce(jsonb_agg(app.person(p) || jsonb_build_object('value', app.challenge_value(c, p.id))
        order by case when c.ranking then app.challenge_value(c, p.id) end desc nulls last, p.display_name), '[]'::jsonb)
      from challenge_members m join profiles p on p.id = m.user_id where m.challenge_id = c.id))
    else '{}'::jsonb end
$fn$;

create or replace function public.challenges() returns jsonb
language sql stable security definer set search_path = public, app as $fn$
  select coalesce(jsonb_agg(app.challenge_json(c, app.uid(), false) order by c.ends_on desc, c.created_at desc), '[]'::jsonb)
  from challenges c join challenge_members m on m.challenge_id = c.id and m.user_id = app.uid()
$fn$;

create or replace function public.get_challenge(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app as $fn$
declare v uuid := app.uid(); c challenges;
begin
  select * into c from challenges where id = p_id;
  if c.id is null or not exists (select 1 from challenge_members where challenge_id = c.id and user_id = v) then
    raise exception 'not_found';
  end if;
  return app.challenge_json(c, v, true);
end $fn$;

-- p: {id?, name, rules?, kind, target, work_id?, starts_on, ends_on, ranking?}
create or replace function public.save_challenge(p jsonb) returns uuid
language plpgsql security definer set search_path = public, app as $fn$
declare v uuid := app.uid(); r uuid; w uuid := app.live_work(nullif(p ->> 'work_id', '')::uuid);
begin
  if btrim(coalesce(p ->> 'name', '')) = '' then raise exception 'name_required'; end if;
  if (p ->> 'kind') = 'work' and w is null then raise exception 'work_not_found'; end if;
  begin
    if p ? 'id' then
      update challenges set name = btrim(p ->> 'name'), rules = nullif(btrim(coalesce(p ->> 'rules', '')), ''),
        target = (p ->> 'target')::int, starts_on = (p ->> 'starts_on')::date, ends_on = (p ->> 'ends_on')::date,
        ranking = coalesce((p ->> 'ranking')::boolean, ranking)
      where id = (p ->> 'id')::uuid and owner_id = v returning id into r;
      if r is null then raise exception 'not_yours'; end if;
    else
      insert into challenges (owner_id, name, rules, kind, target, work_id, starts_on, ends_on, ranking)
      values (v, btrim(p ->> 'name'), nullif(btrim(coalesce(p ->> 'rules', '')), ''), p ->> 'kind', (p ->> 'target')::int, w,
        (p ->> 'starts_on')::date, (p ->> 'ends_on')::date, coalesce((p ->> 'ranking')::boolean, true))
      returning id into r;
      insert into challenge_members (challenge_id, user_id) values (r, v);
    end if;
  exception when check_violation or not_null_violation then raise exception 'invalid_goal';
  end;
  return r;
end $fn$;

-- O que o link mostra antes de a pessoa entrar.
create or replace function public.peek_invite(p_kind text, p_code text) returns jsonb
language plpgsql stable security definer set search_path = public, app as $fn$
declare v uuid := app.uid();
begin
  if p_kind = 'challenge' then
    return (select app.challenge_json(c, v, false) from challenges c where c.code = lower(btrim(p_code)));
  end if;
  return (select jsonb_build_object('id', c.id, 'name', c.name, 'description', c.description,
      'owner', (select app.person(p) from profiles p where p.id = c.owner_id),
      'count', (select count(*) from club_members m where m.club_id = c.id),
      'member', exists (select 1 from club_members m where m.club_id = c.id and m.user_id = v))
    from clubs c where c.code = lower(btrim(p_code)));
end $fn$;

create or replace function public.join_challenge(p_code text) returns uuid
language plpgsql security definer set search_path = public, app as $fn$
declare v uuid := app.uid(); r uuid;
begin
  select id into r from challenges where code = lower(btrim(p_code));
  if r is null then raise exception 'not_found'; end if;
  if (select count(*) from challenge_members where challenge_id = r) >= 200 then raise exception 'too_many'; end if;
  insert into challenge_members (challenge_id, user_id) values (r, v) on conflict do nothing;
  return r;
end $fn$;

-- Sair; se quem sai é quem criou, o desafio é encerrado para todos.
create or replace function public.leave_challenge(p_id uuid) returns void
language plpgsql security definer set search_path = public, app as $fn$
declare v uuid := app.uid();
begin
  if exists (select 1 from challenges where id = p_id and owner_id = v) then
    delete from challenges where id = p_id;
  else
    delete from challenge_members where challenge_id = p_id and user_id = v;
  end if;
end $fn$;

-- =========================================================
-- CLUBES DE LEITURA
-- =========================================================
create or replace function app.club_role(p_club uuid, v uuid) returns text
language sql stable set search_path = public as $fn$
  select role from club_members where club_id = p_club and user_id = v
$fn$;

create or replace function app.require_club(p_club uuid, p_admin boolean default false) returns uuid
language plpgsql stable set search_path = public, app as $fn$
declare v uuid := app.uid(); r text := app.club_role(p_club, v);
begin
  if r is null then raise exception 'not_found'; end if;
  if p_admin and r <> 'admin' then raise exception 'admin_only'; end if;
  return v;
end $fn$;

create or replace function public.clubs() returns jsonb
language sql stable security definer set search_path = public, app as $fn$
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'description', c.description,
      'count', (select count(*) from club_members x where x.club_id = c.id),
      'current', (select app.card(r.work_id, app.uid()) from club_reads r where r.club_id = c.id and r.status = 'current' limit 1))
    order by c.created_at desc), '[]'::jsonb)
  from clubs c join club_members m on m.club_id = c.id and m.user_id = app.uid()
$fn$;

create or replace function public.get_club(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app as $fn$
declare v uuid := app.require_club(p_id); c clubs; cur club_reads; my_page int; my_done boolean;
begin
  select * into c from clubs where id = p_id;
  select * into cur from club_reads where club_id = p_id and status = 'current' limit 1;
  return jsonb_build_object(
    'id', c.id, 'name', c.name, 'description', c.description, 'code', c.code, 'role', app.club_role(p_id, v),
    'members', (select coalesce(jsonb_agg(app.person(p) || jsonb_build_object('role', m.role,
        'progress', (select case when le.status = 'read' then 100 when le.pages_total > 0 then least(100, le.page_now * 100 / le.pages_total) end
          from library_entries le where cur.id is not null and le.user_id = p.id and le.work_id = app.live_work(cur.work_id) and not le.private))
        order by m.role, p.display_name), '[]'::jsonb)
      from club_members m join profiles p on p.id = m.user_id where m.club_id = p_id),
    'current', case when cur.id is not null then jsonb_build_object('read_id', cur.id, 'work', app.card(cur.work_id, v),
      'started_on', cur.started_on,
      'mine', (select app.entry_json(le, app.lang(v)) from library_entries le where le.user_id = v and le.work_id = app.live_work(cur.work_id)),
      'milestones', (select coalesce(jsonb_agg(jsonb_build_object('id', ms.id, 'label', ms.label, 'until_page', ms.until_page, 'due_on', ms.due_on)
        order by ms.due_on nulls last, ms.until_page nulls last), '[]'::jsonb) from club_milestones ms where ms.read_id = cur.id)) end,
    'candidates', (select coalesce(jsonb_agg(jsonb_build_object('read_id', r.id, 'work', app.card(r.work_id, v),
        'by', (select app.person(p) from profiles p where p.id = r.proposed_by),
        'votes', (select count(*) from club_votes cv where cv.read_id = r.id),
        'voted', exists (select 1 from club_votes cv where cv.read_id = r.id and cv.user_id = v))
        order by (select count(*) from club_votes cv where cv.read_id = r.id) desc, r.created_at), '[]'::jsonb)
      from club_reads r where r.club_id = p_id and r.status = 'candidate'),
    'history', (select coalesce(jsonb_agg(jsonb_build_object('work', app.card(r.work_id, v), 'finished_on', r.finished_on)
        order by r.finished_on desc nulls last), '[]'::jsonb) from club_reads r where r.club_id = p_id and r.status = 'done'),
    'posts', (select coalesce(jsonb_agg(t.j order by t.at desc), '[]'::jsonb) from (
      select cp.created_at at, jsonb_build_object('id', cp.id, 'person', app.person(p), 'mine', cp.user_id = v, 'body', cp.body,
        'spoiler_page', cp.spoiler_page, 'at', cp.created_at, 'work', app.card(r.work_id, v),
        -- escondido para quem ainda não chegou lá (e não terminou o livro)
        'hidden', cp.user_id <> v and cp.spoiler_page is not null and r.id is not null and not exists (
          select 1 from library_entries le where le.user_id = v and le.work_id = app.live_work(r.work_id)
            and (le.status = 'read' or (le.unit = 'page' and le.page_now >= cp.spoiler_page)))) j
      from club_posts cp join profiles p on p.id = cp.user_id left join club_reads r on r.id = cp.read_id
      where cp.club_id = p_id order by cp.created_at desc limit 100) t),
    'meetings', (select coalesce(jsonb_agg(jsonb_build_object('id', mt.id, 'title', mt.title, 'starts_at', mt.starts_at, 'place', mt.place)
        order by mt.starts_at), '[]'::jsonb) from club_meetings mt where mt.club_id = p_id and mt.starts_at > now() - interval '1 day'));
end $fn$;

create or replace function public.save_club(p jsonb) returns uuid
language plpgsql security definer set search_path = public, app as $fn$
declare v uuid := app.uid(); r uuid;
begin
  begin
    if p ? 'id' then
      perform app.require_club((p ->> 'id')::uuid, true);
      update clubs set name = btrim(p ->> 'name'), description = nullif(btrim(coalesce(p ->> 'description', '')), '')
      where id = (p ->> 'id')::uuid returning id into r;
    else
      insert into clubs (owner_id, name, description)
      values (v, btrim(p ->> 'name'), nullif(btrim(coalesce(p ->> 'description', '')), '')) returning id into r;
      insert into club_members (club_id, user_id, role) values (r, v, 'admin');
    end if;
  exception when check_violation or not_null_violation then raise exception 'name_required';
  end;
  return r;
end $fn$;

create or replace function public.join_club(p_code text) returns uuid
language plpgsql security definer set search_path = public, app as $fn$
declare v uuid := app.uid(); r uuid;
begin
  select id into r from clubs where code = lower(btrim(p_code));
  if r is null then raise exception 'not_found'; end if;
  if (select count(*) from club_members where club_id = r) >= 500 then raise exception 'too_many'; end if;
  insert into club_members (club_id, user_id) values (r, v) on conflict do nothing;
  return r;
end $fn$;

-- Sair do clube. O último administrador que sai encerra o clube.
create or replace function public.leave_club(p_id uuid) returns void
language plpgsql security definer set search_path = public, app as $fn$
declare v uuid := app.require_club(p_id);
begin
  delete from club_members where club_id = p_id and user_id = v;
  if not exists (select 1 from club_members where club_id = p_id and role = 'admin') then
    delete from clubs where id = p_id;
  end if;
end $fn$;

create or replace function public.club_set_role(p_club uuid, p_user uuid, p_role text) returns void
language plpgsql security definer set search_path = public, app as $fn$
declare v uuid := app.require_club(p_club, true);
begin
  if p_role not in ('admin', 'member') or p_user = v then raise exception 'not_yours'; end if;
  update club_members set role = p_role where club_id = p_club and user_id = p_user;
end $fn$;

-- Indicar um livro para a próxima leitura (qualquer participante).
create or replace function public.club_propose(p_club uuid, p_work uuid) returns void
language plpgsql security definer set search_path = public, app as $fn$
declare v uuid := app.require_club(p_club); w uuid := app.live_work(p_work); r uuid;
begin
  if not exists (select 1 from works where id = w) then raise exception 'work_not_found'; end if;
  insert into club_reads (club_id, work_id, status, proposed_by) values (p_club, w, 'candidate', v)
  on conflict (club_id, work_id) do nothing returning id into r;
  if r is not null then insert into club_votes (read_id, user_id) values (r, v); end if;
end $fn$;

create or replace function public.club_vote(p_read uuid, p_on boolean) returns void
language plpgsql security definer set search_path = public, app as $fn$
declare v uuid; c uuid;
begin
  select club_id into c from club_reads where id = p_read and status = 'candidate';
  if c is null then raise exception 'not_found'; end if;
  v := app.require_club(c);
  if p_on then insert into club_votes (read_id, user_id) values (p_read, v) on conflict do nothing;
  else delete from club_votes where read_id = p_read and user_id = v; end if;
end $fn$;

-- Administração escolhe a leitura atual; a anterior vai para o histórico. p_read nulo só encerra a atual.
create or replace function public.club_set_current(p_club uuid, p_read uuid) returns void
language plpgsql security definer set search_path = public, app as $fn$
begin
  perform app.require_club(p_club, true);
  update club_reads set status = 'done', finished_on = current_date where club_id = p_club and status = 'current';
  if p_read is not null then
    update club_reads set status = 'current', started_on = current_date, finished_on = null
    where id = p_read and club_id = p_club;
    if not found then raise exception 'not_found'; end if;
    delete from club_votes where read_id = p_read;
  end if;
end $fn$;

create or replace function public.club_remove_read(p_read uuid) returns void
language plpgsql security definer set search_path = public, app as $fn$
declare c uuid; who uuid; v uuid;
begin
  select club_id, proposed_by into c, who from club_reads where id = p_read and status = 'candidate';
  if c is null then raise exception 'not_found'; end if;
  v := app.require_club(c);
  if who is distinct from v and app.club_role(c, v) <> 'admin' then raise exception 'admin_only'; end if;
  delete from club_reads where id = p_read;
end $fn$;

-- Cronograma da leitura atual. p: {label, until_page?, due_on?}; p_delete apaga um item.
create or replace function public.club_milestone(p_club uuid, p jsonb default null, p_delete uuid default null) returns void
language plpgsql security definer set search_path = public, app as $fn$
declare cur uuid;
begin
  perform app.require_club(p_club, true);
  if p_delete is not null then
    delete from club_milestones ms using club_reads r where ms.id = p_delete and r.id = ms.read_id and r.club_id = p_club;
    return;
  end if;
  select id into cur from club_reads where club_id = p_club and status = 'current' limit 1;
  if cur is null then raise exception 'not_found'; end if;
  begin
    insert into club_milestones (read_id, label, until_page, due_on)
    values (cur, btrim(p ->> 'label'), nullif(p ->> 'until_page', '')::int, nullif(p ->> 'due_on', '')::date);
  exception when check_violation or not_null_violation then raise exception 'name_required';
  end;
end $fn$;

create or replace function public.club_post(p_club uuid, p_body text, p_spoiler_page int default null) returns void
language plpgsql security definer set search_path = public, app as $fn$
declare v uuid := app.require_club(p_club);
begin
  if btrim(coalesce(p_body, '')) = '' then raise exception 'name_required'; end if;
  insert into club_posts (club_id, read_id, user_id, body, spoiler_page)
  values (p_club, (select id from club_reads where club_id = p_club and status = 'current' limit 1), v,
    left(btrim(p_body), 2000), p_spoiler_page);
end $fn$;

create or replace function public.club_delete_post(p_id uuid) returns void
language plpgsql security definer set search_path = public, app as $fn$
declare v uuid := app.uid();
begin
  delete from club_posts cp where cp.id = p_id
    and (cp.user_id = v or app.club_role(cp.club_id, v) = 'admin');
end $fn$;

create or replace function public.club_meeting(p_club uuid, p jsonb default null, p_delete uuid default null) returns void
language plpgsql security definer set search_path = public, app as $fn$
begin
  perform app.require_club(p_club, true);
  if p_delete is not null then delete from club_meetings where id = p_delete and club_id = p_club; return; end if;
  begin
    insert into club_meetings (club_id, title, starts_at, place)
    values (p_club, btrim(p ->> 'title'), (p ->> 'starts_at')::timestamptz, nullif(btrim(coalesce(p ->> 'place', '')), ''));
  exception when check_violation or not_null_violation then raise exception 'name_required';
  end;
end $fn$;

-- =========================================================
-- PERFIL: o que aparece além da estante
-- =========================================================
create or replace function public.profile_extras(p_username text) returns jsonb
language plpgsql stable security definer set search_path = public, app as $fn$
declare v uuid := app.uid(); o uuid; y int := extract(year from current_date)::int;
begin
  select id into o from profiles where username = lower(p_username);
  if o is null then raise exception 'user_not_found'; end if;
  if not app.can_view(v, o) then return null; end if;
  return jsonb_build_object(
    'share_reading', (select share_reading from profiles where id = o),
    'read_year', (select count(*) from library_entries le where le.user_id = o and le.status = 'read'
      and le.finished_on >= make_date(y, 1, 1) and (o = v or not le.private)),
    'favorites', (select coalesce(jsonb_agg(app.card(le.work_id, v) order by le.updated_at desc), '[]'::jsonb)
      from library_entries le where le.user_id = o and le.favorite and (o = v or not le.private)),
    'challenges', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name,
        'member', exists (select 1 from challenge_members x where x.challenge_id = c.id and x.user_id = v))), '[]'::jsonb)
      from challenges c join challenge_members m on m.challenge_id = c.id and m.user_id = o where c.ends_on >= current_date),
    'clubs', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name,
        'member', exists (select 1 from club_members x where x.club_id = c.id and x.user_id = v))), '[]'::jsonb)
      from clubs c join club_members m on m.club_id = c.id and m.user_id = o));
end $fn$;

-- Perfil: nova preferência "mostrar meu calendário de leitura".
create or replace function public.update_profile(p_patch jsonb) returns jsonb
language plpgsql security definer set search_path = public, app as $fn$
declare v uuid := app.uid();
begin
  begin
    update profiles set
      display_name = case when p_patch ? 'display_name' then btrim(p_patch ->> 'display_name') else display_name end,
      username = case when p_patch ? 'username' then lower(btrim(p_patch ->> 'username')) else username end,
      bio = case when p_patch ? 'bio' then nullif(btrim(p_patch ->> 'bio'), '') else bio end,
      visibility = case when p_patch ? 'visibility' then p_patch ->> 'visibility' else visibility end,
      requests_from = case when p_patch ? 'requests_from' then p_patch ->> 'requests_from' else requests_from end,
      language = case when p_patch ? 'language' then p_patch ->> 'language' else language end,
      share_reading = case when p_patch ? 'share_reading' then coalesce((p_patch ->> 'share_reading')::boolean, true) else share_reading end
    where id = v;
  exception
    when unique_violation then raise exception 'username_taken';
    when check_violation then raise exception 'invalid_profile';
  end;
  update profiles set search_text = app.norm(display_name || ' ' || username) where id = v;
  update follows f set status = 'accepted'
  where f.followee_id = v and f.status = 'pending'
    and (select visibility from profiles where id = v) = 'public';
  return public.me();
end $fn$;

revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated;
revoke execute on function public.check_invite() from public, anon, authenticated;
revoke execute on function public.handle_new_user() from public, anon, authenticated;


-- ===== 0009_mural_historico_clubes_publicos.sql =====
-- =========================================================
-- MURAL DOS DESAFIOS, HISTÓRICO DAS METAS, CLUBES PÚBLICOS
-- Nada aqui guarda progresso em duplicidade: mural, metas e ranking continuam
-- sendo lidos dos mesmos registros de leitura (reading_logs).
-- As anotações de um registro são sempre só de quem escreveu.
-- =========================================================

alter table public.clubs
  add column visibility text not null default 'private' check (visibility in ('private', 'public'));

-- Recados no mural de um desafio; com log_id, é um comentário sob aquele registro.
create table public.challenge_posts (
  id uuid primary key default gen_random_uuid(),
  challenge_id uuid not null references public.challenges (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  log_id uuid references public.reading_logs (id) on delete cascade,
  body text not null check (char_length(body) between 1 and 1000),
  created_at timestamptz not null default now()
);
create index challenge_posts_idx on public.challenge_posts (challenge_id, created_at desc);

-- Uma reação por pessoa em cada item do mural (registro ou recado).
create table public.challenge_reactions (
  challenge_id uuid not null references public.challenges (id) on delete cascade,
  target uuid not null,
  user_id uuid not null references public.profiles (id) on delete cascade,
  emoji text not null check (emoji in ('clap', 'heart', 'fire')),
  created_at timestamptz not null default now(),
  primary key (challenge_id, target, user_id)
);

alter table public.challenge_posts enable row level security;
alter table public.challenge_reactions enable row level security;
revoke all on public.challenge_posts, public.challenge_reactions from anon, authenticated;

-- ---------- Registrar leitura: o mesmo toque duas vezes não vira dois registros ----------
create or replace function public.log_reading(p_work uuid, p_page int, p_date date default null,
  p_note text default null, p_total int default null, p_unit text default null) returns jsonb
language plpgsql security definer set search_path = public, app as $fn$
declare
  v uuid := app.uid(); w uuid := app.live_work(p_work); le library_entries;
  d date := coalesce(p_date, current_date); pg int := p_page; u text; tot int; delta int; fin boolean := false;
begin
  if not exists (select 1 from works where id = w) then raise exception 'work_not_found'; end if;
  if pg is null or pg < 0 then raise exception 'invalid_page'; end if;
  if d > current_date + 1 then raise exception 'finished_in_future'; end if;
  select * into le from library_entries where user_id = v and work_id = w;
  if le.id is null or le.status is null or le.status = 'want' then
    perform app.save_entry(v, w, jsonb_build_object('status', 'reading'));
    select * into le from library_entries where user_id = v and work_id = w;
  end if;
  u := coalesce(nullif(p_unit, ''), le.unit, 'page');
  if u not in ('page', 'percent') then raise exception 'invalid_page'; end if;
  tot := case when u = 'percent' then 100 else coalesce(p_total, case when le.unit = 'page' then le.pages_total end) end;
  if tot is not null and (tot < 1 or tot > 20000) then raise exception 'invalid_page'; end if;
  if tot is not null and pg > tot then pg := tot; end if;
  -- Envio repetido (toque duplo, conexão lenta): devolve o estado atual sem registrar de novo.
  if exists (select 1 from reading_logs rl where rl.user_id = v and rl.work_id = w and rl.logged_on = d and rl.page = pg
      and rl.created_at > now() - interval '20 seconds') and le.page_now = pg and le.unit = u then
    return jsonb_build_object('finished', false, 'pages', 0, 'repeated', true, 'entry', app.entry_json(le, app.lang(v)));
  end if;
  delta := case when u = 'page' and le.unit = 'page' then greatest(pg - le.page_now, 0)
                when u = 'page' then pg else 0 end;
  insert into reading_logs (user_id, work_id, logged_on, page, pages, note)
  values (v, w, d, pg, delta, nullif(btrim(coalesce(p_note, '')), ''));
  update library_entries set page_now = pg, pages_total = tot, unit = u,
    started_on = least(coalesce(started_on, d), d), updated_at = now()
  where id = le.id;
  if tot is not null and pg >= tot and le.status = 'reading' then
    perform app.save_entry(v, w, jsonb_build_object('status', 'read', 'finished_on', least(d, current_date)));
    fin := true;
  end if;
  return jsonb_build_object('finished', fin, 'pages', delta,
    'entry', (select app.entry_json(x, app.lang(v)) from library_entries x where x.id = le.id));
end $fn$;

-- =========================================================
-- METAS: histórico do que contou
-- =========================================================
create or replace function public.goal_history(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app as $fn$
declare v uuid := app.uid(); g goals; mine boolean; d1 date;
begin
  select * into g from goals where id = p_id;
  if g.id is null or not app.sees(v, g.user_id, g.visibility) then raise exception 'not_found'; end if;
  mine := g.user_id = v;
  d1 := coalesce(g.ends_on, current_date + 1);
  return jsonb_build_object(
    'goal', app.goal_json(g, v),
    -- dias com leitura no período (livros escondidos só aparecem para quem é dono)
    'days', case when g.kind in ('pages', 'days_week', 'pages_day', 'work') then
      (select coalesce(jsonb_agg(jsonb_build_object('d', t.d, 'pages', t.p) order by t.d desc), '[]'::jsonb) from (
        select rl.logged_on d, sum(rl.pages) p from reading_logs rl
        where rl.user_id = g.user_id and rl.logged_on >= g.starts_on and rl.logged_on <= d1
          and (g.kind <> 'work' or rl.work_id = app.live_work(g.work_id))
          and (mine or not exists (select 1 from library_entries le where le.user_id = g.user_id and le.work_id = rl.work_id and le.private))
        group by rl.logged_on order by rl.logged_on desc limit 120) t)
      else '[]'::jsonb end,
    'books', case when g.kind = 'books' then
      (select coalesce(jsonb_agg(jsonb_build_object('work', app.card(le.work_id, v), 'finished_on', le.finished_on) order by le.finished_on desc), '[]'::jsonb)
        from library_entries le where le.user_id = g.user_id and le.status = 'read'
          and le.finished_on >= g.starts_on and le.finished_on <= d1 and (mine or not le.private))
      else '[]'::jsonb end);
end $fn$;

-- =========================================================
-- DESAFIOS: mural de atividades, reações e comentários
-- =========================================================
create or replace function app.in_challenge(p_challenge uuid, u uuid) returns boolean
language sql stable set search_path = public as $fn$
  select exists (select 1 from challenge_members where challenge_id = p_challenge and user_id = u)
$fn$;

create or replace function app.reactions_json(p_challenge uuid, p_target uuid, v uuid) returns jsonb
language sql stable set search_path = public as $fn$
  select jsonb_build_object(
    'counts', coalesce((select jsonb_object_agg(t.emoji, t.n) from (
      select emoji, count(*) n from challenge_reactions where challenge_id = p_challenge and target = p_target group by emoji) t), '{}'::jsonb),
    'reacted', (select emoji from challenge_reactions where challenge_id = p_challenge and target = p_target and user_id = v))
$fn$;

-- O que os participantes leram dentro do período, mais os recados. Sem anotações pessoais e sem livros escondidos.
create or replace function public.challenge_feed(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app as $fn$
declare v uuid := app.uid(); c challenges;
begin
  select * into c from challenges where id = p_id;
  if c.id is null or not app.in_challenge(p_id, v) then raise exception 'not_found'; end if;
  return (select coalesce(jsonb_agg(t.j order by t.at desc), '[]'::jsonb) from (
    select x.at, x.j || app.reactions_json(p_id, x.id, v) || jsonb_build_object('comments',
      (select coalesce(jsonb_agg(jsonb_build_object('id', cp.id, 'person', app.person(p), 'body', cp.body, 'at', cp.created_at,
          'mine', cp.user_id = v) order by cp.created_at), '[]'::jsonb)
        from challenge_posts cp join profiles p on p.id = cp.user_id where cp.challenge_id = p_id and cp.log_id = x.id)) j
    from (
      select rl.id, least(rl.created_at, (rl.logged_on + 1)::timestamptz) at, jsonb_build_object('type', 'log', 'id', rl.id, 'person', app.person(p), 'mine', rl.user_id = v,
        'work', app.card(rl.work_id, v), 'logged_on', rl.logged_on, 'pages', rl.pages, 'page', rl.page, 'at', rl.created_at,
        'unit', coalesce((select le.unit from library_entries le where le.user_id = rl.user_id and le.work_id = rl.work_id), 'page'),
        'finished', exists (select 1 from library_entries le where le.user_id = rl.user_id and le.work_id = rl.work_id
          and le.status = 'read' and le.finished_on = rl.logged_on and le.page_now = rl.page)) j
      from reading_logs rl join challenge_members m on m.challenge_id = p_id and m.user_id = rl.user_id
        join profiles p on p.id = rl.user_id
      where rl.logged_on between c.starts_on and c.ends_on
        and (c.kind <> 'work' or rl.work_id = app.live_work(c.work_id))
        and not exists (select 1 from library_entries le where le.user_id = rl.user_id and le.work_id = rl.work_id and le.private)
      union all
      select cp.id, cp.created_at, jsonb_build_object('type', 'post', 'id', cp.id, 'person', app.person(p), 'mine', cp.user_id = v,
        'body', cp.body, 'at', cp.created_at)
      from challenge_posts cp join profiles p on p.id = cp.user_id
      where cp.challenge_id = p_id and cp.log_id is null
    ) x order by x.at desc limit 80) t);
end $fn$;

-- Recado no mural; com p_log, comentário sob o registro de alguém do desafio.
create or replace function public.challenge_post(p_id uuid, p_body text, p_log uuid default null) returns void
language plpgsql security definer set search_path = public, app as $fn$
declare v uuid := app.uid();
begin
  if not app.in_challenge(p_id, v) then raise exception 'not_found'; end if;
  if btrim(coalesce(p_body, '')) = '' then raise exception 'name_required'; end if;
  if p_log is not null and not exists (select 1 from reading_logs rl where rl.id = p_log and app.in_challenge(p_id, rl.user_id)) then
    raise exception 'not_found';
  end if;
  insert into challenge_posts (challenge_id, user_id, log_id, body) values (p_id, v, p_log, left(btrim(p_body), 1000));
end $fn$;

-- Apaga o próprio recado; quem criou o desafio pode apagar qualquer um.
create or replace function public.challenge_delete_post(p_post uuid) returns void
language plpgsql security definer set search_path = public, app as $fn$
declare v uuid := app.uid();
begin
  delete from challenge_posts cp where cp.id = p_post
    and (cp.user_id = v or exists (select 1 from challenges c where c.id = cp.challenge_id and c.owner_id = v));
  if not found then raise exception 'not_yours'; end if;
end $fn$;

-- p_emoji nulo tira a reação.
create or replace function public.challenge_react(p_id uuid, p_target uuid, p_emoji text) returns void
language plpgsql security definer set search_path = public, app as $fn$
declare v uuid := app.uid();
begin
  if not app.in_challenge(p_id, v) then raise exception 'not_found'; end if;
  if p_emoji is null then
    delete from challenge_reactions where challenge_id = p_id and target = p_target and user_id = v;
    return;
  end if;
  if p_emoji not in ('clap', 'heart', 'fire') then raise exception 'not_yours'; end if;
  if not exists (select 1 from reading_logs rl where rl.id = p_target and app.in_challenge(p_id, rl.user_id))
     and not exists (select 1 from challenge_posts cp where cp.id = p_target and cp.challenge_id = p_id) then
    raise exception 'not_found';
  end if;
  insert into challenge_reactions (challenge_id, target, user_id, emoji) values (p_id, p_target, v, p_emoji)
  on conflict (challenge_id, target, user_id) do update set emoji = excluded.emoji, created_at = now();
end $fn$;

-- Quem sai do desafio leva junto seus recados e reações de lá.
create or replace function public.leave_challenge(p_id uuid) returns void
language plpgsql security definer set search_path = public, app as $fn$
declare v uuid := app.uid();
begin
  if exists (select 1 from challenges where id = p_id and owner_id = v) then
    delete from challenges where id = p_id;
  else
    delete from challenge_members where challenge_id = p_id and user_id = v;
    delete from challenge_posts where challenge_id = p_id and user_id = v;
    delete from challenge_reactions where challenge_id = p_id and user_id = v;
  end if;
end $fn$;

-- =========================================================
-- CLUBES: públicos (para descobrir) ou só por convite; spoiler guardado no servidor
-- =========================================================
create or replace function public.save_club(p jsonb) returns uuid
language plpgsql security definer set search_path = public, app as $fn$
declare v uuid := app.uid(); r uuid;
begin
  begin
    if p ? 'id' then
      perform app.require_club((p ->> 'id')::uuid, true);
      update clubs set name = btrim(p ->> 'name'), description = nullif(btrim(coalesce(p ->> 'description', '')), ''),
        visibility = coalesce(p ->> 'visibility', visibility)
      where id = (p ->> 'id')::uuid returning id into r;
    else
      insert into clubs (owner_id, name, description, visibility)
      values (v, btrim(p ->> 'name'), nullif(btrim(coalesce(p ->> 'description', '')), ''), coalesce(p ->> 'visibility', 'private'))
      returning id into r;
      insert into club_members (club_id, user_id, role) values (r, v, 'admin');
    end if;
  exception when check_violation or not_null_violation then raise exception 'name_required';
  end;
  return r;
end $fn$;

-- Clubes abertos dos quais ainda não participo.
create or replace function public.discover_clubs() returns jsonb
language sql stable security definer set search_path = public, app as $fn$
  select coalesce(jsonb_agg(t.j order by t.n desc, t.at desc), '[]'::jsonb) from (
    select (select count(*) from club_members x where x.club_id = c.id) n, c.created_at at,
      jsonb_build_object('id', c.id, 'name', c.name, 'description', c.description,
        'count', (select count(*) from club_members x where x.club_id = c.id),
        'current', (select app.card(r.work_id, app.uid()) from club_reads r where r.club_id = c.id and r.status = 'current' limit 1)) j
    from clubs c
    where c.visibility = 'public' and not exists (select 1 from club_members m where m.club_id = c.id and m.user_id = app.uid())
    order by 1 desc, 2 desc limit 30) t
$fn$;

create or replace function public.join_public_club(p_id uuid) returns uuid
language plpgsql security definer set search_path = public, app as $fn$
declare v uuid := app.uid();
begin
  if not exists (select 1 from clubs where id = p_id and visibility = 'public') then raise exception 'not_found'; end if;
  if (select count(*) from club_members where club_id = p_id) >= 500 then raise exception 'too_many'; end if;
  insert into club_members (club_id, user_id) values (p_id, v) on conflict do nothing;
  return p_id;
end $fn$;

-- Texto com spoiler só sai do servidor quando a pessoa pede para ler.
create or replace function public.club_read_post(p_post uuid) returns text
language plpgsql stable security definer set search_path = public, app as $fn$
declare r text; c uuid;
begin
  select body, club_id into r, c from club_posts where id = p_post;
  if c is null then raise exception 'not_found'; end if;
  perform app.require_club(c);
  return r;
end $fn$;

create or replace function public.get_club(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app as $fn$
declare v uuid := app.require_club(p_id); c clubs; cur club_reads;
begin
  select * into c from clubs where id = p_id;
  select * into cur from club_reads where club_id = p_id and status = 'current' limit 1;
  return jsonb_build_object(
    'id', c.id, 'name', c.name, 'description', c.description, 'code', c.code, 'visibility', c.visibility, 'role', app.club_role(p_id, v),
    'members', (select coalesce(jsonb_agg(app.person(p) || jsonb_build_object('role', m.role,
        'progress', (select case when le.status = 'read' then 100 when le.pages_total > 0 then least(100, le.page_now * 100 / le.pages_total) end
          from library_entries le where cur.id is not null and le.user_id = p.id and le.work_id = app.live_work(cur.work_id) and not le.private))
        order by m.role, p.display_name), '[]'::jsonb)
      from club_members m join profiles p on p.id = m.user_id where m.club_id = p_id),
    'current', case when cur.id is not null then jsonb_build_object('read_id', cur.id, 'work', app.card(cur.work_id, v),
      'started_on', cur.started_on,
      'mine', (select app.entry_json(le, app.lang(v)) from library_entries le where le.user_id = v and le.work_id = app.live_work(cur.work_id)),
      'milestones', (select coalesce(jsonb_agg(jsonb_build_object('id', ms.id, 'label', ms.label, 'until_page', ms.until_page, 'due_on', ms.due_on)
        order by ms.due_on nulls last, ms.until_page nulls last), '[]'::jsonb) from club_milestones ms where ms.read_id = cur.id)) end,
    'candidates', (select coalesce(jsonb_agg(jsonb_build_object('read_id', r.id, 'work', app.card(r.work_id, v),
        'by', (select app.person(p) from profiles p where p.id = r.proposed_by),
        'votes', (select count(*) from club_votes cv where cv.read_id = r.id),
        'voted', exists (select 1 from club_votes cv where cv.read_id = r.id and cv.user_id = v))
        order by (select count(*) from club_votes cv where cv.read_id = r.id) desc, r.created_at), '[]'::jsonb)
      from club_reads r where r.club_id = p_id and r.status = 'candidate'),
    'history', (select coalesce(jsonb_agg(jsonb_build_object('work', app.card(r.work_id, v), 'finished_on', r.finished_on)
        order by r.finished_on desc nulls last), '[]'::jsonb) from club_reads r where r.club_id = p_id and r.status = 'done'),
    'posts', (select coalesce(jsonb_agg(t.j order by t.at desc), '[]'::jsonb) from (
      select cp.created_at at, jsonb_build_object('id', cp.id, 'person', app.person(p), 'mine', cp.user_id = v,
        'spoiler_page', cp.spoiler_page, 'at', cp.created_at, 'work', app.card(r.work_id, v))
        || (select jsonb_build_object('hidden', h.hidden, 'body', case when h.hidden then null else cp.body end) from (
          -- escondido para quem ainda não chegou lá (e não terminou o livro)
          select cp.user_id <> v and cp.spoiler_page is not null and r.id is not null and not exists (
            select 1 from library_entries le where le.user_id = v and le.work_id = app.live_work(r.work_id)
              and (le.status = 'read' or (le.unit = 'page' and le.page_now >= cp.spoiler_page))) hidden) h) j
      from club_posts cp join profiles p on p.id = cp.user_id left join club_reads r on r.id = cp.read_id
      where cp.club_id = p_id order by cp.created_at desc limit 100) t),
    'meetings', (select coalesce(jsonb_agg(jsonb_build_object('id', mt.id, 'title', mt.title, 'starts_at', mt.starts_at, 'place', mt.place)
        order by mt.starts_at), '[]'::jsonb) from club_meetings mt where mt.club_id = p_id and mt.starts_at > now() - interval '1 day'));
end $fn$;

revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated;
revoke execute on function public.check_invite() from public, anon, authenticated;
revoke execute on function public.handle_new_user() from public, anon, authenticated;


-- ===== 0010_refinamento_final.sql =====
-- =====================================================================
-- 0010 — Refinamento final
--   * uma única conta de porcentagem de leitura (app.pct), usada em metas, desafios e clubes;
--   * autores repetidos com grafias diferentes (Junior / Júnior) viram um só;
--   * desafios com meta individual (cada pessoa) ou coletiva (o grupo soma).
-- Nada é apagado: só normaliza o texto de autores e acrescenta uma coluna com valor padrão.
-- =====================================================================

-- Quanto do livro foi lido, de 0 a 100. Mesma regra do aplicativo:
-- arredonda para o inteiro mais próximo, mas só mostra 100 quando o livro está concluído
-- e nunca mostra 0 depois da primeira página.
create or replace function app.pct(p_status text, p_unit text, p_page int, p_total int) returns int
language sql immutable as $fn$
  select case
    when p_status = 'read' then 100
    when p_unit = 'percent' then least(100, greatest(0, coalesce(p_page, 0)))
    when p_total > 0 then
      case when p_page >= p_total then 100
           when p_page <= 0 then 0
           else greatest(1, least(99, round(p_page * 100.0 / p_total)::int)) end
  end
$fn$;

-- Autores: tira repetições que só diferem em acento ou caixa, preferindo a grafia acentuada.
create or replace function app.clean_authors(t text) returns text
language sql stable set search_path = extensions, pg_catalog, app as $fn$
  select coalesce(string_agg(d.pick, ', ' order by d.first_pos), '')
  from (
    select (array_agg(s.name order by (s.name <> extensions.unaccent(s.name)) desc, s.pos))[1] as pick, min(s.pos) as first_pos
    from (
      select btrim(regexp_replace(u.x, '\s+', ' ', 'g')) as name, u.ord as pos
      from unnest(string_to_array(coalesce(t, ''), ',')) with ordinality as u(x, ord)
    ) s
    where s.name <> ''
    group by app.norm(s.name)
  ) d
$fn$;

create or replace function app.works_clean_authors() returns trigger
language plpgsql set search_path = public, app as $fn$
begin
  new.authors := left(app.clean_authors(new.authors), 300);
  return new;
end $fn$;

drop trigger if exists works_clean_authors on public.works;
create trigger works_clean_authors before insert or update of authors on public.works
  for each row execute function app.works_clean_authors();

update public.works set authors = authors where authors <> left(app.clean_authors(authors), 300);

-- Desafio com meta coletiva: o grupo soma para chegar ao alvo.
alter table public.challenges add column if not exists collective boolean not null default false;

create or replace function app.goal_json(g public.goals, v uuid) returns jsonb
language sql stable set search_path = public, app as $fn$
  select jsonb_build_object('id', g.id, 'name', g.name, 'kind', g.kind, 'target', g.target,
    'starts_on', g.starts_on, 'ends_on', g.ends_on, 'visibility', g.visibility,
    'work', app.card(g.work_id, v),
    'value', coalesce(case g.kind
      when 'books' then (select count(*) from library_entries le where le.user_id = g.user_id and le.status = 'read'
        and le.finished_on >= g.starts_on and le.finished_on <= coalesce(g.ends_on, current_date + 1))
      when 'pages' then (select sum(rl.pages) from reading_logs rl where rl.user_id = g.user_id
        and rl.logged_on >= g.starts_on and rl.logged_on <= coalesce(g.ends_on, current_date + 1))
      when 'days_week' then (select count(distinct rl.logged_on) from reading_logs rl where rl.user_id = g.user_id
        and rl.logged_on >= greatest(app.week_start(current_date), g.starts_on))
      when 'pages_day' then (select sum(rl.pages) from reading_logs rl where rl.user_id = g.user_id and rl.logged_on = current_date)
      when 'work' then (select least(g.target, coalesce(app.pct(le.status, le.unit, le.page_now, le.pages_total), 0) * g.target / 100)
        from library_entries le where le.user_id = g.user_id and le.work_id = app.live_work(g.work_id))
    end, 0))
$fn$;

create or replace function app.challenge_value(c public.challenges, u uuid) returns int
language sql stable set search_path = public, app as $fn$
  select coalesce(case c.kind
    when 'books' then (select count(*) from library_entries le where le.user_id = u and le.status = 'read' and not le.private
      and le.finished_on between c.starts_on and c.ends_on)
    when 'pages' then (select sum(rl.pages) from reading_logs rl where rl.user_id = u and rl.logged_on between c.starts_on and c.ends_on
      and not exists (select 1 from library_entries le where le.user_id = u and le.work_id = rl.work_id and le.private))
    when 'days' then (select count(distinct rl.logged_on) from reading_logs rl where rl.user_id = u and rl.logged_on between c.starts_on and c.ends_on)
    when 'work' then (select least(c.target, coalesce(app.pct(le.status, le.unit, le.page_now, le.pages_total), 0) * c.target / 100)
      from library_entries le where le.user_id = u and le.work_id = app.live_work(c.work_id) and not le.private)
  end, 0)::int
$fn$;

-- 'total' é a soma do grupo: é o progresso do desafio quando a meta é coletiva.
create or replace function app.challenge_json(c public.challenges, v uuid, p_full boolean) returns jsonb
language sql stable set search_path = public, app as $fn$
  select jsonb_build_object('id', c.id, 'name', c.name, 'rules', c.rules, 'kind', c.kind, 'target', c.target,
    'starts_on', c.starts_on, 'ends_on', c.ends_on, 'ranking', c.ranking, 'collective', c.collective, 'work', app.card(c.work_id, v),
    'is_owner', c.owner_id = v, 'owner', (select app.person(p) from profiles p where p.id = c.owner_id),
    'member', exists (select 1 from challenge_members m where m.challenge_id = c.id and m.user_id = v),
    'count', (select count(*) from challenge_members m where m.challenge_id = c.id),
    'mine', app.challenge_value(c, v),
    'total', (select coalesce(sum(app.challenge_value(c, m.user_id)), 0)::int from challenge_members m where m.challenge_id = c.id))
  || case when p_full then jsonb_build_object('code', c.code,
    'members', (select coalesce(jsonb_agg(app.person(p) || jsonb_build_object('value', app.challenge_value(c, p.id))
        order by case when c.ranking then app.challenge_value(c, p.id) end desc nulls last, p.display_name), '[]'::jsonb)
      from challenge_members m join profiles p on p.id = m.user_id where m.challenge_id = c.id))
    else '{}'::jsonb end
$fn$;

-- p: {id?, name, rules?, kind, target, work_id?, starts_on, ends_on, ranking?, collective?}
create or replace function public.save_challenge(p jsonb) returns uuid
language plpgsql security definer set search_path = public, app as $fn$
declare v uuid := app.uid(); r uuid; w uuid := app.live_work(nullif(p ->> 'work_id', '')::uuid);
begin
  if btrim(coalesce(p ->> 'name', '')) = '' then raise exception 'name_required'; end if;
  if (p ->> 'kind') = 'work' and w is null then raise exception 'work_not_found'; end if;
  begin
    if p ? 'id' then
      update challenges set name = btrim(p ->> 'name'), rules = nullif(btrim(coalesce(p ->> 'rules', '')), ''),
        target = (p ->> 'target')::int, starts_on = (p ->> 'starts_on')::date, ends_on = (p ->> 'ends_on')::date,
        ranking = coalesce((p ->> 'ranking')::boolean, ranking),
        collective = kind <> 'work' and coalesce((p ->> 'collective')::boolean, collective)
      where id = (p ->> 'id')::uuid and owner_id = v returning id into r;
      if r is null then raise exception 'not_yours'; end if;
    else
      insert into challenges (owner_id, name, rules, kind, target, work_id, starts_on, ends_on, ranking, collective)
      values (v, btrim(p ->> 'name'), nullif(btrim(coalesce(p ->> 'rules', '')), ''), p ->> 'kind', (p ->> 'target')::int, w,
        (p ->> 'starts_on')::date, (p ->> 'ends_on')::date, coalesce((p ->> 'ranking')::boolean, true),
        (p ->> 'kind') <> 'work' and coalesce((p ->> 'collective')::boolean, false))
      returning id into r;
      insert into challenge_members (challenge_id, user_id) values (r, v);
    end if;
  exception when check_violation or not_null_violation then raise exception 'invalid_goal';
  end;
  return r;
end $fn$;

create or replace function public.get_club(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public, app as $fn$
declare v uuid := app.require_club(p_id); c clubs; cur club_reads;
begin
  select * into c from clubs where id = p_id;
  select * into cur from club_reads where club_id = p_id and status = 'current' limit 1;
  return jsonb_build_object(
    'id', c.id, 'name', c.name, 'description', c.description, 'code', c.code, 'visibility', c.visibility, 'role', app.club_role(p_id, v),
    'members', (select coalesce(jsonb_agg(app.person(p) || jsonb_build_object('role', m.role,
        'progress', (select app.pct(le.status, le.unit, le.page_now, le.pages_total)
          from library_entries le where cur.id is not null and le.user_id = p.id and le.work_id = app.live_work(cur.work_id) and not le.private))
        order by m.role, p.display_name), '[]'::jsonb)
      from club_members m join profiles p on p.id = m.user_id where m.club_id = p_id),
    'current', case when cur.id is not null then jsonb_build_object('read_id', cur.id, 'work', app.card(cur.work_id, v),
      'started_on', cur.started_on,
      'mine', (select app.entry_json(le, app.lang(v)) from library_entries le where le.user_id = v and le.work_id = app.live_work(cur.work_id)),
      'milestones', (select coalesce(jsonb_agg(jsonb_build_object('id', ms.id, 'label', ms.label, 'until_page', ms.until_page, 'due_on', ms.due_on)
        order by ms.due_on nulls last, ms.until_page nulls last), '[]'::jsonb) from club_milestones ms where ms.read_id = cur.id)) end,
    'candidates', (select coalesce(jsonb_agg(jsonb_build_object('read_id', r.id, 'work', app.card(r.work_id, v),
        'by', (select app.person(p) from profiles p where p.id = r.proposed_by),
        'votes', (select count(*) from club_votes cv where cv.read_id = r.id),
        'voted', exists (select 1 from club_votes cv where cv.read_id = r.id and cv.user_id = v))
        order by (select count(*) from club_votes cv where cv.read_id = r.id) desc, r.created_at), '[]'::jsonb)
      from club_reads r where r.club_id = p_id and r.status = 'candidate'),
    'history', (select coalesce(jsonb_agg(jsonb_build_object('work', app.card(r.work_id, v), 'finished_on', r.finished_on)
        order by r.finished_on desc nulls last), '[]'::jsonb) from club_reads r where r.club_id = p_id and r.status = 'done'),
    'posts', (select coalesce(jsonb_agg(t.j order by t.at desc), '[]'::jsonb) from (
      select cp.created_at at, jsonb_build_object('id', cp.id, 'person', app.person(p), 'mine', cp.user_id = v,
        'spoiler_page', cp.spoiler_page, 'at', cp.created_at, 'work', app.card(r.work_id, v))
        || (select jsonb_build_object('hidden', h.hidden, 'body', case when h.hidden then null else cp.body end) from (
          -- escondido para quem ainda não chegou lá (e não terminou o livro)
          select cp.user_id <> v and cp.spoiler_page is not null and r.id is not null and not exists (
            select 1 from library_entries le where le.user_id = v and le.work_id = app.live_work(r.work_id)
              and (le.status = 'read' or (le.unit = 'page' and le.page_now >= cp.spoiler_page))) hidden) h) j
      from club_posts cp join profiles p on p.id = cp.user_id left join club_reads r on r.id = cp.read_id
      where cp.club_id = p_id order by cp.created_at desc limit 100) t),
    'meetings', (select coalesce(jsonb_agg(jsonb_build_object('id', mt.id, 'title', mt.title, 'starts_at', mt.starts_at, 'place', mt.place)
        order by mt.starts_at), '[]'::jsonb) from club_meetings mt where mt.club_id = p_id and mt.starts_at > now() - interval '1 day'));
end $fn$;

revoke execute on all functions in schema public from public, anon;
grant execute on all functions in schema public to authenticated;
revoke execute on function public.check_invite() from public, anon, authenticated;
revoke execute on function public.handle_new_user() from public, anon, authenticated;

-- Código de convite deste projeto: gerado aqui, aparece no resultado ao rodar.
insert into app.invites values (substr(replace(gen_random_uuid()::text, '-', ''), 1, 10));
commit;

select code as codigo_de_convite from app.invites;
