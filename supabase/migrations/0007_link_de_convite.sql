-- =========================================================
-- LINK DE CONVITE: quem já participa pode chamar outras pessoas.
-- Devolve o código em vigor só para quem tem perfil (app.uid() recusa os demais).
-- Sem código cadastrado (cadastro aberto), devolve null.
-- =========================================================
create or replace function public.invite_code() returns text
language plpgsql stable security definer set search_path = public, app as $fn$
begin
  perform app.uid();
  return (select code from app.invites order by code limit 1);
end $fn$;

revoke execute on function public.invite_code() from public, anon;
grant execute on function public.invite_code() to authenticated;
