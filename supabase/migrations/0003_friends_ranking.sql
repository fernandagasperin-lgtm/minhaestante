-- Ranking de leitura: usuário + amigos aceitos, para um período dado.
-- Retorna páginas lidas e dias lidos — suficiente para ordenar e exibir.
create or replace function public.get_friends_ranking(
  p_user_id uuid,
  p_start_date timestamptz
)
returns table(
  user_id     uuid,
  username    text,
  display_name text,
  avatar_url  text,
  pages_read  bigint,
  days_read   bigint
)
language sql
security definer set search_path = public
as $$
  with friend_ids as (
    select
      case when user_id_a = p_user_id then user_id_b else user_id_a end as uid
    from friendships
    where (user_id_a = p_user_id or user_id_b = p_user_id)
      and status = 'accepted'
  ),
  all_ids as (
    select p_user_id as uid
    union all
    select uid from friend_ids
  ),
  progress as (
    select rpe.user_id, coalesce(sum(rpe.pages_read), 0) as pages_read
    from reading_progress_entries rpe
    join all_ids ai on ai.uid = rpe.user_id
    where rpe.created_at >= p_start_date
    group by rpe.user_id
  ),
  days as (
    select rd.user_id, count(distinct rd.day) as days_read
    from reading_days rd
    join all_ids ai on ai.uid = rd.user_id
    where rd.day >= p_start_date::date
    group by rd.user_id
  )
  select
    p.id          as user_id,
    p.username,
    p.display_name,
    p.avatar_url,
    coalesce(pr.pages_read, 0) as pages_read,
    coalesce(d.days_read, 0)   as days_read
  from all_ids ai
  join profiles p on p.id = ai.uid
  left join progress pr on pr.user_id = ai.uid
  left join days     d  on d.user_id  = ai.uid
  order by pages_read desc, days_read desc;
$$;

grant execute on function public.get_friends_ranking(uuid, timestamptz) to authenticated;
