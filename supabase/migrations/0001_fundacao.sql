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
