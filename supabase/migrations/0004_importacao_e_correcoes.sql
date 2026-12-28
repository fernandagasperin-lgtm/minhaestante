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
