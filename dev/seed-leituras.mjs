// Dados de exemplo para as telas de Leituras, desafios e clubes (só no banco local).
// Uso: node dev/seed-leituras.mjs   (depois de node dev/seed.mjs)
import { createClient } from '@supabase/supabase-js';
import { readFileSync } from 'node:fs';

// A mesma senha de demonstração do seed.mjs (importá-lo rodaria o cadastro de novo).
const DEMO_PASSWORD = /DEMO_PASSWORD = '([^']+)'/.exec(readFileSync(new URL('./seed.mjs', import.meta.url), 'utf8'))[1];

const API = process.env.VITE_SUPABASE_URL || 'http://localhost:54321';
async function as(username) {
  const c = createClient(API, 'local-anon-key', { auth: { persistSession: false } });
  const { error } = await c.auth.signInWithPassword({ email: `${username}@demo.local`, password: DEMO_PASSWORD });
  if (error) throw error;
  return async (fn, args) => { const { data, error: e } = await c.rpc(fn, args); if (e) throw new Error(`${fn}: ${e.message}`); return data; };
}
const day = (ago) => { const d = new Date(); d.setDate(d.getDate() - ago); return d.toISOString().slice(0, 10); };

const marina = await as('marina');
const ana = await as('ana');
const anaLib = await ana('library');
const pickA = anaLib[0].work.id, pickB = anaLib[1].work.id, pickC = anaLib[2]?.work.id ?? pickA;
await marina('save_entry', { p_work: pickA, p_patch: { status: 'reading' } });
await marina('save_entry', { p_work: pickB, p_patch: { status: 'reading', owned: true } });
await marina('save_entry', { p_work: pickC, p_patch: { status: 'read', finished_on: day(9) } });
let page = 0;
for (const [ago, add] of [[12, 22], [10, 18], [8, 35], [7, 12], [5, 28], [3, 55], [2, 20], [0, 24]]) {
  page += add;
  await marina('log_reading', { p_work: pickA, p_page: page, p_total: 312, p_date: day(ago), p_note: ago === 3 ? 'Não consegui parar.' : null });
}
await marina('log_reading', { p_work: pickB, p_page: 40, p_unit: 'percent', p_date: day(1) });
await marina('set_entry_extra', { p_work: pickC, p_patch: { favorite: true } });
const y = new Date().getFullYear();
await marina('save_goal', { p_goal: { name: `Ler 12 livros em ${y}`, kind: 'books', target: 12, starts_on: `${y}-01-01`, ends_on: `${y}-12-31`, visibility: 'friends' } });
await marina('save_goal', { p_goal: { name: 'Ler quatro dias por semana', kind: 'days_week', target: 4 } });
await marina('save_goal', { p_goal: { name: '20 páginas por dia', kind: 'pages_day', target: 20 } });
const shelf = await marina('save_shelf', { p_shelf: { name: 'Para reler' } });
await marina('set_shelf_item', { p_shelf: shelf, p_work: pickC, p_on: true });
const ch = await marina('save_challenge', { p: { name: 'Janeiro entre páginas', kind: 'pages', target: 1000, starts_on: day(20), ends_on: day(-20), ranking: true } });
const code = (await marina('get_challenge', { p_id: ch })).code;
await ana('join_challenge', { p_code: code });
await ana('log_reading', { p_work: anaLib[0].work.id, p_page: 140, p_total: 300, p_date: day(2) });
const mural = await marina('challenge_feed', { p_id: ch });
const anaLog = mural.find((i) => i.type === 'log' && !i.mine);
await marina('challenge_react', { p_id: ch, p_target: anaLog.id, p_emoji: 'clap' });
await marina('challenge_post', { p_id: ch, p_body: 'Que ritmo, Ana!', p_log: anaLog.id });
await ana('challenge_post', { p_id: ch, p_body: 'Quem topa terminar até domingo?' });
// Um desafio de meta coletiva, para ver a diferença na interface.
const chG = await ana('save_challenge', { p: { name: 'Mil páginas juntas', kind: 'pages', target: 1000, starts_on: day(10), ends_on: day(-30), ranking: false, collective: true } });
await marina('join_challenge', { p_code: (await ana('get_challenge', { p_id: chG })).code });
const club = await marina('save_club', { p: { name: 'Clube da Varanda', description: 'Um livro por mês, conversa sem pressa.' } });
const clubCode = (await marina('get_club', { p_id: club })).code;
await ana('join_club', { p_code: clubCode });
await marina('club_propose', { p_club: club, p_work: pickA });
await ana('club_propose', { p_club: club, p_work: pickB });
const cands = (await marina('get_club', { p_id: club })).candidates;
await marina('club_set_current', { p_club: club, p_read: cands.find((c) => c.work.id === pickA).read_id });
await marina('club_milestone', { p_club: club, p: { label: 'Parte 1', until_page: 120, due_on: day(-7) } });
await marina('club_meeting', { p_club: club, p: { title: 'Conversa sobre a parte 1', starts_at: new Date(Date.now() + 7 * 864e5).toISOString(), place: 'Na varanda da Marina' } });
await ana('club_post', { p_club: club, p_body: 'O final me pegou de surpresa.', p_spoiler_page: 300 });
await marina('club_post', { p_club: club, p_body: 'Bem-vindas! Começamos pela parte 1.' });
// Um clube aberto, criado por outra pessoa, para a tela de descoberta.
const bruno = await as('bruno');
const aberto = await bruno('save_club', { p: { name: 'Leitoras de domingo', description: 'Ficção contemporânea, um livro por mês.', visibility: 'public' } });
const brunoLib = await bruno('library');
if (brunoLib[0]) {
  await bruno('club_propose', { p_club: aberto, p_work: brunoLib[0].work.id });
  await bruno('club_set_current', { p_club: aberto, p_read: (await bruno('get_club', { p_id: aberto })).candidates[0].read_id });
}
console.log('Pronto: leituras, metas, estante, desafio e clube de exemplo para marina.');
