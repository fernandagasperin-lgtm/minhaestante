// Povoa o banco de testes LOCAL com algumas pessoas e livros de demonstração.
// Uso: npm run dev:db  (em outro terminal)  →  node dev/seed.mjs
// As contas abaixo só existem no banco local; a senha é a mesma para todas.

import { createClient } from '@supabase/supabase-js';

const URL_ = process.env.SUPABASE_URL || 'http://localhost:54321';
if (!/^http:\/\/(localhost|127\.0\.0\.1)/.test(URL_)) throw new Error('O seed só roda contra o banco local.');
export const DEMO_PASSWORD = 'estante-demo';

const FIELDS = 'key,title,author_name,first_publish_year,cover_i,editions,editions.key,editions.title,editions.language,editions.isbn,editions.cover_i';
async function book(q) {
  const r = await fetch(`https://openlibrary.org/search.json?q=${encodeURIComponent(q)}&lang=pt&limit=1&fields=${FIELDS}`);
  const d = (await r.json()).docs[0];
  await new Promise((ok) => setTimeout(ok, 1000));
  const ed = d.editions?.docs?.[0];
  const cover = (id) => (id ? `https://covers.openlibrary.org/b/id/${id}-M.jpg` : null);
  return {
    title: d.title, authors: (d.author_name ?? []).slice(0, 2).join(', '), year: d.first_publish_year ?? null,
    cover_url: cover(d.cover_i) ?? cover(ed?.cover_i), ol_work_key: d.key.replace('/works/', ''),
    ol_edition_key: ed?.key.replace('/books/', '') ?? null, edition_title: ed?.title ?? null,
    edition_cover_url: cover(ed?.cover_i), language: ed?.language?.[0] ?? null,
    isbn13: ed?.isbn?.find((i) => /^97[89]\d{10}$/.test(i)) ?? null,
  };
}

async function person(name, username, patch) {
  const c = createClient(URL_, 'chave-anon-local', { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await c.auth.signUp({ email: `${username}@demo.local`, password: DEMO_PASSWORD, options: { data: { display_name: name, username, invite: process.env.SEED_INVITE } } });
  if (error) throw new Error(`${name}: ${error.message}`);
  const call = async (fn, args) => { const r = await c.rpc(fn, args); if (r.error) throw new Error(`${fn}: ${r.error.message}`); return r.data; };
  if (patch) await call('update_profile', { p_patch: patch });
  return { id: data.user.id, call };
}

const titles = ['cem anos de solidão garcia marquez', '1984 orwell', 'dom casmurro machado de assis', 'a hora da estrela clarice lispector',
  'ensaio sobre a cegueira saramago', 'torto arado itamar vieira junior', 'a amiga genial elena ferrante', 'grande sertão veredas'];
console.log('Buscando 8 livros na Open Library…');
const B = [];
for (const t of titles) B.push(await book(t));

const ana = await person('Ana Lima', 'ana', { visibility: 'public', requests_from: 'followers', bio: 'Romances longos e café.' });
const bruno = await person('Bruno Reis', 'bruno', { requests_from: 'followers' });
const carla = await person('Carla Dias', 'carla', { visibility: 'private' });

await ana.call('add_book', { p_book: B[0], p_patch: { status: 'read', finished_on: '2026-03-10', owned: true } });
await ana.call('add_book', { p_book: B[2], p_patch: { status: 'read', owned: true } });
await ana.call('add_book', { p_book: B[4], p_patch: { status: 'read', finished_on: '2026-08-02' } });
await ana.call('add_book', { p_book: B[5], p_patch: { status: 'reading', owned: true } });
await ana.call('add_book', { p_book: B[6], p_patch: { status: 'want' } });
await bruno.call('add_book', { p_book: B[1], p_patch: { status: 'read', finished_on: '2025-12-20' } });
await bruno.call('add_book', { p_book: B[0], p_patch: { status: 'reading' } });
await bruno.call('add_book', { p_book: B[7], p_patch: { owned: true } });
await bruno.call('add_book', { p_book: B[3], p_patch: { status: 'read' } });
await carla.call('add_book', { p_book: B[3], p_patch: { status: 'read' } });
await bruno.call('follow', { p_user: ana.id });

// Marina é a conta para você entrar e experimentar: segue a Ana e o Bruno (já aprovada).
const marina = await person('Marina Teste', 'marina');
await marina.call('follow', { p_user: ana.id });
await marina.call('follow', { p_user: bruno.id });
await bruno.call('respond_follow', { p_follower: marina.id, p_accept: true });

console.log('Pronto: ana (pública), bruno (só amigos), carla (privada), marina (para você entrar). E-mail: <usuario>@demo.local');
