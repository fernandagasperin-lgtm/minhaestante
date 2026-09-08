-- Funções de apoio: perfil automático no signup, e o caminho único e transacional
-- para registrar progresso de leitura.

-- O username nunca é confiado ao cliente: se dois usuários se cadastrarem com o
-- mesmo prefixo de e-mail (joao@gmail.com e joao@empresa.com), um sufixo derivado
-- do id garante unicidade sem depender de retry ou de o cliente adivinhar certo.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
declare
  v_base text;
begin
  v_base := lower(regexp_replace(coalesce(new.raw_user_meta_data ->> 'username', 'leitor'), '[^a-z0-9_]', '', 'gi'));
  if v_base = '' then
    v_base := 'leitor';
  end if;

  insert into public.profiles (id, username, display_name)
  values (
    new.id,
    v_base || '_' || substr(new.id::text, 1, 6),
    coalesce(nullif(trim(new.raw_user_meta_data ->> 'display_name'), ''), 'Leitor')
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- Qualquer registro de progresso, sessão ou "li hoje" marca o dia como dia de leitura.
create or replace function public.mark_reading_day(p_user_id uuid, p_day date default current_date)
returns void
language sql
security definer set search_path = public
as $$
  insert into reading_days (user_id, day)
  values (p_user_id, p_day)
  on conflict (user_id, day) do nothing;
$$;

-- Efeitos colaterais de um novo registro de progresso: atualiza o estado corrente do
-- livro (current_page/last_read_at/started_at), promove want_to_read -> reading no
-- primeiro registro, e marca o dia de leitura. Roda dentro da mesma transação do
-- INSERT que a disparou (trigger AFTER INSERT), então nunca fica um dos dois sem o outro.
create or replace function public.on_progress_entry_insert()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  perform public.mark_reading_day(new.user_id, (new.created_at at time zone 'utc')::date);

  update user_books
  set current_page = new.new_page,
      last_read_at = new.created_at,
      started_at = coalesce(started_at, new.created_at),
      status = case when status = 'want_to_read' then 'reading' else status end
  where id = new.user_book_id;

  return new;
end;
$$;

create trigger on_progress_entry_insert
  after insert on reading_progress_entries
  for each row execute procedure public.on_progress_entry_insert();

-- ---------------------------------------------------------------------------
-- log_reading_progress: o único caminho que o app usa para registrar leitura.
--
-- Por que uma RPC em vez de o cliente fazer INSERT direto:
-- o app antigo lia current_page do cache local (React Query) e mandava esse valor
-- como "previous_page". Se dois dispositivos/abas registrassem leitura quase ao
-- mesmo tempo, ou se o cache estivesse simplesmente desatualizado, o previous_page
-- gravado no histórico ficava errado — o histórico é append-only, então esse erro
-- fica permanente. Aqui o servidor lê o current_page na hora, com "for update"
-- (trava a linha até o fim da transação), então duas chamadas concorrentes para o
-- mesmo livro são serializadas e cada uma vê o resultado da anterior.
-- ---------------------------------------------------------------------------
create or replace function public.log_reading_progress(
  p_user_book_id uuid,
  p_new_page integer,
  p_source text default 'manual'
)
returns reading_progress_entries
language plpgsql
security definer set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_previous_page integer;
  v_entry reading_progress_entries;
begin
  if v_user_id is null then
    raise exception 'not authenticated';
  end if;

  select current_page into v_previous_page
  from user_books
  where id = p_user_book_id and user_id = v_user_id
  for update;

  if not found then
    raise exception 'user_book % not found for current user', p_user_book_id;
  end if;

  insert into reading_progress_entries (user_id, user_book_id, previous_page, new_page, source)
  values (v_user_id, p_user_book_id, v_previous_page, p_new_page, p_source)
  returning * into v_entry;

  return v_entry;
end;
$$;

grant execute on function public.log_reading_progress(uuid, integer, text) to authenticated;

-- "Só li hoje": mesmo caminho, mas sem avançar página — o current_page é lido no
-- servidor e regravado como novo valor, só para deixar a entrada no histórico e
-- disparar mark_reading_day via on_progress_entry_insert.
create or replace function public.mark_book_read_today(p_user_book_id uuid)
returns reading_progress_entries
language plpgsql
security definer set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_current_page integer;
  v_entry reading_progress_entries;
begin
  if v_user_id is null then
    raise exception 'not authenticated';
  end if;

  select current_page into v_current_page
  from user_books
  where id = p_user_book_id and user_id = v_user_id
  for update;

  if not found then
    raise exception 'user_book % not found for current user', p_user_book_id;
  end if;

  insert into reading_progress_entries (user_id, user_book_id, previous_page, new_page, source)
  values (v_user_id, p_user_book_id, v_current_page, v_current_page, 'log_only')
  returning * into v_entry;

  return v_entry;
end;
$$;

grant execute on function public.mark_book_read_today(uuid) to authenticated;
