// Junta as migrações num arquivo só, para colar de uma vez no SQL Editor do Supabase.
import fs from 'node:fs';
const dir = 'supabase/migrations';
const files = fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
const head = `-- ESTANTE — instalação completa do banco (gerado por scripts/juntar-sql.mjs; não edite à mão).
-- Cole TUDO no SQL Editor de um projeto Supabase NOVO e VAZIO e clique em Run.
-- Não rode no banco da versão antiga do app.

-- Trava de segurança: se já houver tabelas (banco antigo ou instalação repetida), para sem mudar nada.
do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'public') then
    raise exception 'Este banco já tem tabelas. Use um projeto Supabase novo e vazio.';
  end if;
end $$;
`;
fs.writeFileSync('supabase/instalar.sql', 'begin;\n\n' + head + files.map((f) => `\n-- ===== ${f} =====\n` + fs.readFileSync(`${dir}/${f}`, 'utf8')).join('\n') + `
-- Código de convite deste projeto: gerado aqui, aparece no resultado ao rodar.
insert into app.invites values (substr(replace(gen_random_uuid()::text, '-', ''), 1, 10));
commit;

select code as codigo_de_convite from app.invites;
`);
console.log(`supabase/instalar.sql: ${files.length} migrações`);
