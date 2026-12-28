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
