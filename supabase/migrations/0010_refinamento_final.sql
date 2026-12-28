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
