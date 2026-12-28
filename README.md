# Estante

Rede social de leitura centrada em pessoas: encontrei um livro, descobri que um amigo já leu e consigo conversar com ele sobre esse livro.

Site responsivo (mobile-first, instalável como PWA) em React + Vite, com Supabase (login e Postgres).

> A versão anterior (Expo/React Native) está preservada na branch `master` e na etiqueta `legado-expo`.

## Rodar no computador, sem nenhuma conta ou serviço

```bash
npm install
npm run dev:db        # banco de testes local (Postgres embutido) em http://localhost:54321
node dev/seed.mjs     # opcional: cria ana, bruno, carla e marina, com livros
npm run dev           # site em http://localhost:5173
```

Para entrar com uma conta pronta: `marina@demo.local`, senha `estante-demo` (só existe no banco local).

`npm test` roda o fluxo completo com vários usuários e privacidades, mais a leitura de CSV.

O banco de testes local (`dev/server.mjs`) é um Postgres de verdade (PGlite) que aplica as mesmas migrações de `supabase/migrations` e imita o mínimo do Supabase que o site usa. Serve para desenvolver e testar; não é para produção.

## Usar um projeto Supabase

1. Crie um projeto (o plano gratuito basta) e rode, em ordem, os arquivos de `supabase/migrations` no SQL Editor. Eles pressupõem um banco vazio — **não rode no banco da versão antiga**.
2. Copie `.env.example` para `.env.local` e preencha a URL e a chave `anon`.
3. `npm run dev`. Para repetir os testes contra esse projeto: `SUPABASE_URL=... SUPABASE_ANON_KEY=... npm test` (com a confirmação de e-mail desligada no projeto de testes).

Para publicar: `npm run build` gera a pasta `dist`, que é um site estático e cabe em qualquer hospedagem gratuita de arquivos (configure o redirecionamento de todas as rotas para `index.html`).

## Como está organizado

```
src/
  lib/api.ts      cliente Supabase, tipos e chamada de funções
  lib/books.ts    consultas externas (Open Library, BrasilAPI, Google Books opcional)
  lib/csv.ts      leitura de CSV e mapeamento de colunas
  pages/          uma tela por arquivo
  components/ui   capa, avatar, botões de leitura
supabase/migrations/
  0001 perfis, privacidade, conexões
  0002 obras, edições, biblioteca, busca no catálogo
  0003 feed e conversas sobre um livro
  0004 importação em lote, duplicatas e correções
dev/              banco de testes local e dados de demonstração
tests/            fluxo com vários usuários; CSV
```

## Decisões que valem conhecer

**Segurança.** O navegador não lê nem grava nenhuma tabela diretamente: todas têm RLS ligado, sem policies, e privilégios revogados. Tudo passa por funções do banco (`supabase.rpc`) que identificam quem chama e aplicam a privacidade num lugar só. Não há chave secreta no site.

**Privacidade.** Perfil público, só para amigos aprovados (padrão) ou privado. Cada livro pode ser escondido individualmente. Cada pessoa escolhe quem pode pedir sua opinião: quem a segue, só quem ela também segue (padrão) ou ninguém.

**Obra e edição.** A leitura de cada pessoa se liga à obra; a edição (ISBN, idioma, editora) é opcional. Duas pessoas que leram a mesma obra em idiomas diferentes se encontram, e cada uma vê título e capa no seu idioma. Uma obra só é reconhecida como a mesma por identificador externo (chave de obra da Open Library, ISBN ou id de edição já catalogado) — nunca por semelhança de título. Duplicatas são sugeridas por qualquer pessoa e unificadas por um administrador, sem apagar a biblioteca de ninguém.

**Catálogo incremental.** A busca consulta primeiro o catálogo local. Fontes externas só entram quando o catálogo não acha nada ou a pessoa pede, e nada é gravado até o livro ser adicionado. Cadastro manual sempre funciona, sem depender de API.

**Fontes.** Open Library (gratuita, sem chave; pede no máximo 1 requisição por segundo sem identificação — o site respeita). BrasilAPI para ISBN nacional. Google Books só se houver `VITE_GOOGLE_BOOKS_KEY` (exige chave e o crédito "powered by Google").

## Tornar alguém administrador

No SQL Editor do Supabase: `update profiles set is_admin = true where username = '...';`
Administradores veem "Revisar duplicatas" no perfil.

## O que ainda não existe

Envio de capa pelo usuário, foto de perfil, notificações por e-mail ou push, bloqueio de pessoas e migração dos dados do banco antigo.
