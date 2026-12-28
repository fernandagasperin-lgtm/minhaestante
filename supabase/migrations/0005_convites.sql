-- =========================================================
-- CONVITES: enquanto houver ao menos um código em app.invites, só cria conta quem informar um deles.
-- A checagem acontece no banco, antes de o usuário existir — não dá para contornar pelo site.
-- Tabela vazia = cadastro aberto (é assim no banco de testes local).
--   Trocar o código:   update app.invites set code = 'novo-codigo';
--   Abrir o cadastro:  delete from app.invites;
-- =========================================================
create table app.invites (code text primary key check (code = lower(code) and char_length(code) >= 6));

create or replace function public.check_invite() returns trigger
language plpgsql security definer set search_path = public, app as $fn$
begin
  if exists (select 1 from app.invites)
     and not exists (select 1 from app.invites i where i.code = lower(btrim(coalesce(new.raw_user_meta_data ->> 'invite', '')))) then
    raise exception 'invite_required';
  end if;
  -- o código não fica guardado nos dados da conta
  new.raw_user_meta_data := coalesce(new.raw_user_meta_data, '{}'::jsonb) - 'invite';
  return new;
end $fn$;

create trigger check_invite before insert on auth.users
  for each row execute function public.check_invite();

revoke execute on function public.check_invite() from public, anon, authenticated;
