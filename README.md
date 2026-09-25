# Estante

Sua biblioteca pessoal — o "Kindle para livros físicos". App mobile para acompanhar o que você lê, onde parou, e sua estante.

## Stack

- Expo + React Native + TypeScript + Expo Router
- Supabase (Postgres, Auth, RLS)
- TanStack Query
- Camada de abstração de API de livros: Google Books (principal) + Open Library (fallback)

## Instalação

```bash
npm install
```

## Configuração do Supabase

1. Crie um projeto em [supabase.com](https://supabase.com).
2. Copie `.env.example` para `.env` e preencha com a URL e a anon key do projeto (Project Settings → API):

```bash
cp .env.example .env
```

3. Rode as migrations, na ordem, pelo SQL Editor do painel do Supabase (ou via CLI):

```
supabase/migrations/0001_init.sql
supabase/migrations/0002_functions_triggers.sql
```

4. (Opcional) Rode `supabase/seed.sql` para popular alguns livros de demonstração (works/editions fictícios — não depende de usuário logado).

Se preferir usar a CLI oficial:

```bash
npx supabase link --project-ref SEU_PROJECT_REF
npx supabase db push
```

## Rodando o app

```bash
npx expo start
```

Abra no Expo Go (QR code), no simulador iOS (`i`) ou emulador Android (`a`). Web também funciona (`w`), com escopo reduzido.

## Deploy no Railway (versão web)

O app é exportado como SPA web (`expo export -p web`) e servido como arquivos estáticos. Configuração já pronta em [`railway.json`](railway.json).

1. Suba o repositório para o GitHub (veja seção abaixo).
2. No [Railway](https://railway.app), crie um novo projeto → **Deploy from GitHub repo** → selecione este repositório.
3. Railway detecta o `railway.json` automaticamente (builder Nixpacks, `npm run build:web` no build, `npm run start:web` no start).
4. Em **Variables**, defina as mesmas chaves do `.env`:
   - `EXPO_PUBLIC_SUPABASE_URL`
   - `EXPO_PUBLIC_SUPABASE_ANON_KEY`
   - `EXPO_PUBLIC_OPENAI_KEY` (opcional, necessário para Escanear estante / Fotografar página)
   - `EXPO_PUBLIC_MOCK_MODE` (deixe `false` ou remova em produção)
5. Deploy. Railway injeta `PORT` automaticamente; o `serve` já está configurado para escutar nessa porta (`npm run start:web`).
6. Gere um domínio público em **Settings → Networking → Generate Domain**.

Cada push na branch conectada dispara um novo deploy automaticamente.

### Publicando no GitHub

Se o repositório ainda não tem remoto configurado:

```bash
git remote add origin https://github.com/SEU_USUARIO/SEU_REPO.git
git push -u origin master
```

(Crie o repositório vazio antes, em github.com/new — sem README/gitignore, para não conflitar com o histórico local.)

## Estrutura de pastas

```
app/
  (auth)/          telas de autenticação (login/cadastro)
  (tabs)/          as 4 abas: Início, Biblioteca, Buscar, Eu
  book/[id].tsx     detalhe de livro (preview de busca ou livro da biblioteca)
components/        componentes de UI reutilizáveis
lib/
  books-provider/   camada de abstração de API de livros externa
  api.ts            todas as chamadas de leitura/escrita ao Supabase
  auth-context.tsx  estado de sessão
  theme.ts          design tokens (cores, espaçamento, tipografia)
supabase/
  migrations/       schema versionado
  seed.sql          dados de demonstração
types/database.ts  tipos compartilhados com o schema do banco
```

## Modelo de dados (resumo)

- `works` / `editions` — obra conceitual vs. edição física (ISBN, capa, páginas variam por edição)
- `user_books` — status de leitura (`want_to_read/reading/read`) e posse física (`owned/borrowed/loaned/not_owned`) são independentes
- `reading_progress_entries` — histórico append-only; página atual é sempre derivada da última entrada
- `reading_days` — base do hábito/streak (1 por dia com leitura, não por página)
- `reviews` — opinião simples (adorei/gostei/ok/não gostei) com visibilidade por avaliação
- `friendships`, `loans` — modelados desde já para a Fase 2 (conexões e empréstimos), sem UI ainda

Privacidade é reforçada via Row Level Security no Postgres, não apenas no app.

## O que está no MVP (Fase 1)

Login por e-mail/senha, busca de livros, adicionar à biblioteca, status de leitura e posse, registrar página, "só li hoje", histórico recente na Home, finalizar livro, avaliação com nota pessoal e privacidade, filtros de biblioteca.

## Fora do MVP (Fases 2 e 3)

Conexões entre usuários, biblioteca pública de amigos, empréstimos, streak visual, scanner de ISBN, círculos de leitura — tabelas já modeladas no schema, telas ainda não implementadas.
