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
