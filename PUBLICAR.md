# Colocar a Estante no ar (versão de teste, gratuita)

Duas contas gratuitas, nenhuma pede cartão: **Supabase** (login e banco) e **Cloudflare** (hospedagem do site).
O banco da versão antiga não é usado nem alterado em nenhum passo.

## 1. Supabase — banco novo

1. Entre em https://supabase.com/dashboard e clique em **New project**.
   - Nome: `estante-teste`. Região: **South America (São Paulo)**. Plano: **Free**.
   - A "Database password" que ele pede fica só com você; o site não a usa.
   - Confirme que é um projeto **novo** — não o `tjzbozdt…` da versão antiga.
2. Menu **SQL Editor** → **New query**. Abra o arquivo `supabase/instalar.sql`, copie tudo, cole e clique em **Run**.
   Deve aparecer "Success. No rows returned". (Se o banco já tiver tabelas, o arquivo se recusa a rodar e não muda nada.)
3. Menu **Authentication** → **Sign In / Providers** → **Email**: desligue **Confirm email** e salve.
   Motivo: o e-mail embutido do plano gratuito envia pouquíssimas mensagens por hora; com a confirmação ligada, seus amigos não conseguiriam se cadastrar no mesmo dia.
4. Menu **Project Settings** → **API** (ou **API Keys**). Anote dois valores:
   - **Project URL** (`https://xxxx.supabase.co`)
   - chave **anon** / **publishable** (pública; pode ir no site). **Nunca** use a `service_role` / `secret`.

## 2. Cloudflare Pages — o site

1. Crie a conta em https://dash.cloudflare.com/sign-up (plano Free).
2. **Workers & Pages** → **Create** → aba **Pages** → **Connect to Git** → autorize o GitHub e escolha o repositório `minhaestante`.
3. Configure:
   - Project name: `estante` (vira o endereço `https://estante.pages.dev`; se estiver ocupado, ele sugere outro)
   - Production branch: **novo-site**
   - Build command: `npm run build`
   - Build output directory: `dist`
   - Environment variables: `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY`, com os valores do passo 1.4
4. **Save and Deploy**. Em dois ou três minutos aparece o endereço `https://….pages.dev`.

A partir daí, cada alteração enviada à branch `novo-site` republica o site sozinha.

## 3. Ligar um ao outro (recuperação de senha)

No Supabase: **Authentication** → **URL Configuration**:
- **Site URL**: o endereço `https://….pages.dev`
- **Redirect URLs**: adicione `https://….pages.dev/**` e `http://localhost:5173/**`

Sem isso, o link do e-mail "esqueci a senha" leva a um endereço errado.

## 4. Validar antes de compartilhar

```bash
SUPABASE_URL=https://xxxx.supabase.co SUPABASE_ANON_KEY=... TEST_EMAIL_DOMAIN=... npm test
```

Roda o fluxo completo (cadastro, login, privacidade, conexões, busca, leituras, conversas, importação) no projeto real.
Ele cria contas de teste (nomes `ana`, `bruno`… com um sufixo), que podem ser apagadas depois em **Authentication → Users**.

## Limites do plano gratuito que vale conhecer

- Supabase pausa o projeto após **7 dias sem uso**; basta reativar no painel. 500 MB de banco, 50 mil usuários ativos por mês.
- O e-mail embutido do Supabase é limitado a poucas mensagens por hora: "esqueci a senha" funciona, mas não para muita gente ao mesmo tempo.
- Cloudflare Pages: 500 publicações por mês, tráfego sem limite.
