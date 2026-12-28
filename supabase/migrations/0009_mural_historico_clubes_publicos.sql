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
