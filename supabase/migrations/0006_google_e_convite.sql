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
