// Ambiente de testes local: um Postgres de verdade (PGlite) com as MESMAS migrações
// de supabase/migrations, atrás de um servidor que imita o mínimo do Supabase que o
// site usa: login por e-mail/senha (/auth/v1) e chamadas de função (/rest/v1/rpc).
//
// Serve só para desenvolver e testar sem Docker e sem tocar em nenhum banco real.
// Não é para produção. Uso:  npm run dev:db   (dados em dev/.data; --memory para descartar)

import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PGlite } from '@electric-sql/pglite';
import { unaccent } from '@electric-sql/pglite/contrib/unaccent';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';

const here = path.dirname(fileURLToPath(import.meta.url));
const SECRET = 'segredo-apenas-para-desenvolvimento-local';
export const ANON_KEY = 'chave-anon-local';

// O que o Supabase já traz pronto e as migrações pressupõem.
const PRELUDE = `
  create role anon nologin;
  create role authenticated nologin;
  create schema auth;
  create schema extensions;
  create table auth.users (
    id uuid primary key default gen_random_uuid(),
    email text unique not null,
    encrypted_password text not null,
    raw_user_meta_data jsonb not null default '{}',
    raw_app_meta_data jsonb not null default '{"provider": "email"}',
    created_at timestamptz not null default now()
  );
  create function auth.uid() returns uuid language sql stable as $$
    select nullif(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub', '')::uuid
  $$;
  grant usage on schema public, extensions to anon, authenticated;
  -- Como no Supabase: por padrão, tudo em public nasce liberado para anon/authenticated.
  -- As migrações é que precisam fechar.
  alter default privileges in schema public grant all on tables to anon, authenticated;
  alter default privileges in schema public grant execute on functions to anon, authenticated;
`;

export async function createDb(dataDir) {
  const db = new PGlite({ dataDir, extensions: { unaccent, pg_trgm } });
  await db.waitReady;
  const fresh = (await db.query(`select 1 from pg_roles where rolname = 'authenticated'`)).rows.length === 0;
  if (fresh) {
    await db.exec(PRELUDE);
    const dir = path.join(here, '..', 'supabase', 'migrations');
    for (const f of fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
      try {
        await db.exec(fs.readFileSync(path.join(dir, f), 'utf8'));
      } catch (e) {
        throw new Error(`Migração ${f} falhou: ${e.message}`);
      }
    }
  }
  return db;
}

// Executa SQL como um usuário (ou anônimo), exatamente como a API faria.
export async function asUser(db, userId, fn) {
  return db.transaction(async (tx) => {
    await tx.query(`select set_config('request.jwt.claims', $1, true)`, [
      userId ? JSON.stringify({ sub: userId, role: 'authenticated' }) : '',
    ]);
    await tx.exec(`set local role ${userId ? 'authenticated' : 'anon'}`);
    return fn(tx);
  });
}

const b64 = (o) => Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64url');
function sign(payload) {
  const head = b64({ alg: 'HS256', typ: 'JWT' }) + '.' + b64(payload);
  return head + '.' + crypto.createHmac('sha256', SECRET).update(head).digest('base64url');
}
function verify(token) {
  const [h, p, s] = (token || '').split('.');
  if (!s) return null;
  const good = crypto.createHmac('sha256', SECRET).update(h + '.' + p).digest('base64url');
  if (good !== s) return null;
  const payload = JSON.parse(Buffer.from(p, 'base64url').toString());
  return payload.exp > Date.now() / 1000 ? payload : null;
}
const hash = (pw, salt = crypto.randomBytes(8).toString('hex')) =>
  salt + ':' + crypto.scryptSync(pw, salt, 32).toString('hex');
const checkPw = (pw, stored) => hash(pw, stored.split(':')[0]) === stored;

function session(u) {
  const now = Math.floor(Date.now() / 1000);
  const user = {
    id: u.id, aud: 'authenticated', role: 'authenticated', email: u.email,
    email_confirmed_at: u.created_at, user_metadata: u.raw_user_meta_data, app_metadata: {},
    created_at: u.created_at,
  };
  return {
    access_token: sign({ sub: u.id, role: 'authenticated', aud: 'authenticated', email: u.email, exp: now + 3600, iat: now }),
    token_type: 'bearer', expires_in: 3600, expires_at: now + 3600,
    refresh_token: sign({ sub: u.id, kind: 'refresh', exp: now + 30 * 86400 }),
    user,
  };
}

export function createServer(db) {
  return http.createServer(async (req, res) => {
    const send = (status, body) => {
      res.writeHead(status, {
        'content-type': 'application/json',
        'access-control-allow-origin': '*',
        'access-control-allow-headers': '*',
        'access-control-allow-methods': 'GET,POST,PUT,OPTIONS',
      });
      res.end(body === undefined ? '' : JSON.stringify(body));
    };
    if (req.method === 'OPTIONS') return send(204);
    try {
      const url = new URL(req.url, 'http://x');
      let raw = '';
      for await (const chunk of req) raw += chunk;
      const body = raw ? JSON.parse(raw) : {};
      const claims = verify((req.headers.authorization || '').replace(/^Bearer /, ''));
      const userRow = async (id) => (await db.query('select * from auth.users where id = $1', [id])).rows[0];

      if (url.pathname === '/auth/v1/signup') {
        const email = String(body.email || '').trim().toLowerCase();
        if (!/^\S+@\S+\.\S+$/.test(email)) return send(422, { code: 422, msg: 'Unable to validate email address: invalid format' });
        if (String(body.password || '').length < 6) return send(422, { code: 422, msg: 'Password should be at least 6 characters' });
        try {
          const r = await db.query(
            'insert into auth.users (email, encrypted_password, raw_user_meta_data) values ($1, $2, $3) returning *',
            [email, hash(body.password), body.data || {}]);
          return send(200, session(r.rows[0]));
        } catch (e) {
          if (/duplicate key/.test(e.message)) return send(422, { code: 422, msg: 'User already registered' });
          if (/invite_required/.test(e.message)) return send(500, { code: 500, error_code: 'unexpected_failure', msg: 'Database error saving new user' });
          throw e;
        }
      }
      if (url.pathname === '/auth/v1/token') {
        if (url.searchParams.get('grant_type') === 'refresh_token') {
          const c = verify(body.refresh_token);
          const u = c?.kind === 'refresh' && (await userRow(c.sub));
          return u ? send(200, session(u)) : send(400, { error: 'invalid_grant', error_description: 'Invalid Refresh Token' });
        }
        const u = (await db.query('select * from auth.users where email = $1', [String(body.email || '').trim().toLowerCase()])).rows[0];
        if (!u || !checkPw(String(body.password || ''), u.encrypted_password)) {
          return send(400, { error: 'invalid_grant', error_description: 'Invalid login credentials' });
        }
        return send(200, session(u));
      }
      if (url.pathname === '/auth/v1/user') {
        const u = claims && (await userRow(claims.sub));
        return u ? send(200, session(u).user) : send(401, { code: 401, msg: 'Invalid JWT' });
      }
      if (url.pathname === '/auth/v1/logout') return send(204);

      const m = url.pathname.match(/^\/rest\/v1\/rpc\/([a-z_]+)$/);
      if (m && req.method === 'POST') {
        const keys = Object.keys(body);
        if (keys.some((k) => !/^[a-z_]+$/.test(k))) return send(400, { message: 'bad parameter' });
        const sql = `select public.${m[1]}(${keys.map((k, i) => `${k} => $${i + 1}`).join(', ')}) as r`;
        try {
          const r = await asUser(db, claims?.sub, (tx) => tx.query(sql, keys.map((k) => body[k])));
          return send(200, r.rows[0].r ?? null);
        } catch (e) {
          const denied = e.code === '42501' || e.code === '28000';
          return send(denied ? 401 : 400, { code: e.code, message: e.message, details: e.detail ?? null, hint: e.hint ?? null });
        }
      }
      send(404, { message: 'not found' });
    } catch (e) {
      send(500, { message: e.message });
    }
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const memory = process.argv.includes('--memory');
  const db = await createDb(memory ? undefined : path.join(here, '.data'));
  // --invite=codigo: liga o cadastro só por convite, como no site, para testar essa jornada aqui.
  const invite = process.argv.find((x) => x.startsWith('--invite='))?.slice(9);
  if (invite) await db.query('insert into app.invites values ($1) on conflict do nothing', [invite]);
  const port = Number(process.env.PORT || 54321);
  createServer(db).listen(port, () => {
    console.log(`Banco de testes local em http://localhost:${port} (${memory ? 'em memória' : 'dev/.data'})`);
  });
}
