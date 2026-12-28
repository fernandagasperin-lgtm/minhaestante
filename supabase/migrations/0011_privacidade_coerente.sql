-- =========================================================
-- 0011: a regra geral de privacidade do perfil vale para tudo.
--  * Metas: a visibilidade da meta não passa por cima de um perfil privado ou só para amigos,
--    e a meta de um livro escondido não revela o livro.
--  * Perfil: clubes fechados e desafios só aparecem para quem também participa.
-- =========================================================

create or replace function public.goals(p_username text default null) returns jsonb
language plpgsql stable security definer set search_path = public, app as $fn$
declare v uuid := app.uid(); o uuid;
begin
  if p_username is null then o := v; else select id into o from profiles where username = lower(p_username); end if;
  if o is null then raise exception 'user_not_found'; end if;
  if not app.can_view(v, o) then return '[]'::jsonb; end if;
  return (select coalesce(jsonb_agg(app.goal_json(g, v) order by g.created_at), '[]'::jsonb)
    from goals g where g.user_id = o and app.sees(v, o, g.visibility)
      and (o = v or g.work_id is null or not exists (
        select 1 from library_entries le where le.user_id = o and le.work_id = app.live_work(g.work_id) and le.private)));
end $fn$;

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
    'challenges', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'member', true)), '[]'::jsonb)
      from challenges c join challenge_members m on m.challenge_id = c.id and m.user_id = o
      where c.ends_on >= current_date
        and exists (select 1 from challenge_members x where x.challenge_id = c.id and x.user_id = v)),
    'clubs', (select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name,
        'member', exists (select 1 from club_members x where x.club_id = c.id and x.user_id = v))), '[]'::jsonb)
      from clubs c join club_members m on m.club_id = c.id and m.user_id = o
      where c.visibility = 'public' or exists (select 1 from club_members x where x.club_id = c.id and x.user_id = v)));
end $fn$;
