// Teste do fluxo completo com vários usuários e configurações de privacidade.
// Sobe um banco em memória com as migrações reais e fala com ele pelo supabase-js,
// do mesmo jeito que o site faz.   npm test
//
// Para rodar contra um projeto Supabase de testes de verdade:
//   SUPABASE_URL=... SUPABASE_ANON_KEY=... npm test
// (com confirmação de e-mail desligada; as verificações que precisam de acesso
//  direto ao banco são puladas nesse modo).

import { createClient } from '@supabase/supabase-js';
import { createDb, createServer, asUser, ANON_KEY } from '../dev/server.mjs';

let db = null, server = null;
let URL_ = process.env.SUPABASE_URL, KEY = process.env.SUPABASE_ANON_KEY;
if (!URL_) {
  db = await createDb();
  server = createServer(db);
  await new Promise((r) => server.listen(0, r));
  URL_ = `http://localhost:${server.address().port}`;
  KEY = ANON_KEY;
}

let passed = 0, failed = 0, section = '';
const group = (name) => { section = name; console.log(`\n${name}`); };
function check(name, cond, extra) {
  if (cond) { passed++; console.log(`  ok   ${name}`); }
  else { failed++; console.log(`  FALHOU ${name}${extra !== undefined ? ' → ' + JSON.stringify(extra) : ''}`); }
}
const eq = (name, got, want) => check(name, JSON.stringify(got) === JSON.stringify(want), { got, want });

const run = Date.now().toString(36);
// Em um Supabase real, use um domínio de e-mail aceito por ele: TEST_EMAIL_DOMAIN=...
const DOMAIN = process.env.TEST_EMAIL_DOMAIN || 'teste.local';
const client = () => createClient(URL_, KEY, { auth: { persistSession: false, autoRefreshToken: false } });
async function signUp(name, username, mail = username) {
  const c = client();
  const { data, error } = await c.auth.signUp({
    email: `${mail}.${run}@${DOMAIN}`, password: 'senha-de-teste-123',
    options: { data: { display_name: name, username, invite: process.env.TEST_INVITE } },
  });
  if (error) throw new Error(`cadastro de ${name}: ${error.message}`);
  const call = async (fn, args) => {
    const { data, error } = await c.rpc(fn, args);
    if (error) throw new Error(error.message);
    return data;
  };
  const fails = async (fn, args) => {
    const { error } = await c.rpc(fn, args);
    return error ? error.message : null;
  };
  const me = await call('me');
  return { id: data.user.id, username: me.username, call, fails, c };
}

// ------------------------------------------------------------------
group('1. Cadastro e perfis');
if (db) {
  // Com um código cadastrado, só entra quem o informa; depois o cadastro volta a ficar aberto para o resto do teste.
  await db.query("insert into app.invites values ('convite-123')");
  const tryUp = async (invite) => (await client().auth.signUp({ email: `conv${Math.random().toString(36).slice(2)}.${run}@${DOMAIN}`, password: 'senha-de-teste-123', options: { data: { display_name: 'Convidado', invite } } }));
  check('sem código de convite não cria conta', !!(await tryUp(undefined)).error);
  check('código errado não cria conta', !!(await tryUp('errado-999')).error);
  const ok = await tryUp(' Convite-123 ');
  check('com o código certo cria conta', !ok.error && !!ok.data.session, ok.error?.message);
  check('o código não fica nos dados da conta', ok.data.user?.user_metadata?.invite === undefined);
  await db.query('delete from app.invites');
}
const ana = await signUp('Ana Lima', 'ana');
const bruno = await signUp('Bruno Reis', 'bruno');
const carla = await signUp('Carla Dias', 'carla');
const davi = await signUp('Davi Luz', 'davi');
const ana2 = await signUp('Ana Souza', 'ana', 'ana.souza');
check('perfil criado no cadastro', (await ana.call('me')).display_name === 'Ana Lima');
check('username repetido ganha sufixo', ana2.username !== ana.username && ana2.username.startsWith('ana'), ana2.username);
eq('perfil novo nasce "só amigos"', (await ana.call('me')).visibility, 'friends');
check('username em uso é recusado', /username_taken/.test(await davi.fails('update_profile', { p_patch: { username: bruno.username } })));
check('visibilidade inválida é recusada', /invalid_profile/.test(await davi.fails('update_profile', { p_patch: { visibility: 'todos' } })));

await ana.call('update_profile', { p_patch: { visibility: 'public', bio: 'Leio de tudo.' } });
await carla.call('update_profile', { p_patch: { visibility: 'private' } });
// Bruno fica no padrão: só amigos aprovados.

group('2. Acesso sem login e acesso direto às tabelas');
const anon = client();
check('anônimo não chama me()', !!(await anon.rpc('me')).error);
check('anônimo não busca pessoas', !!(await anon.rpc('search_people', { p_q: 'ana' })).error);
// Pela API (é o que um curioso faria com a chave pública): nenhuma tabela devolve linhas.
const TABLES = ['profiles', 'follows', 'works', 'editions', 'library_entries', 'conversations', 'messages', 'merge_suggestions'];
for (const [who, c] of [['usuário logado', davi.c], ['anônimo', anon]]) {
  let leaked = [];
  for (const tb of TABLES) {
    const { data } = await c.from(tb).select('*').limit(1);
    if (data && data.length) leaked.push(tb);
  }
  eq(`${who} não obtém linhas de nenhuma tabela pela API`, leaked, []);
  const { data: w } = await c.from('profiles').update({ is_admin: true }).eq('id', davi.id).select();
  check(`${who} não altera perfis pela API`, !w || w.length === 0);
}
check('ninguém virou administrador', (await davi.call('me')).is_admin === false);
if (db) {
  const tables = ['profiles', 'follows', 'works', 'editions', 'library_entries', 'conversations', 'messages', 'merge_suggestions'];
  for (const who of [davi.id, null]) {
    let blocked = 0;
    for (const t of tables) {
      try { await asUser(db, who, (tx) => tx.query(`select * from public.${t} limit 1`)); }
      catch (e) { if (/permission denied/.test(e.message)) blocked++; }
    }
    eq(`${who ? 'usuário logado' : 'anônimo'} não lê nenhuma tabela diretamente`, blocked, tables.length);
  }
  let wrote = true;
  try { await asUser(db, davi.id, (tx) => tx.query(`update public.profiles set is_admin = true where id = $1`, [davi.id])); }
  catch { wrote = false; }
  check('usuário não consegue se tornar administrador', !wrote);
  let helper = true;
  try { await asUser(db, davi.id, (tx) => tx.query(`select app.can_view($1, $2)`, [ana.id, bruno.id])); }
  catch { helper = false; }
  check('funções auxiliares (schema app) não são chamáveis pelo cliente', !helper);
}

group('3. Encontrar pessoas e seguir');
const found = await davi.call('search_people', { p_q: 'bruno' });
check('busca encontra pelo nome', found.length === 1 && found[0].username === bruno.username);
check('busca ignora acento e caixa', (await davi.call('search_people', { p_q: 'ANA' })).length === 2);
eq('seguir perfil público é aceito na hora', await davi.call('follow', { p_user: ana.id }), 'accepted');
eq('seguir perfil "só amigos" vira solicitação', await davi.call('follow', { p_user: bruno.id }), 'pending');
eq('seguir perfil privado vira solicitação', await davi.call('follow', { p_user: carla.id }), 'pending');
check('não dá para seguir a si mesmo', /cannot_follow_self/.test(await davi.fails('follow', { p_user: davi.id })));
eq('Bruno vê 1 solicitação pendente', (await bruno.call('me')).pending_requests, 1);
eq('a solicitação aparece nas conexões dele', (await bruno.call('connections')).requests.map((p) => p.username), [davi.username]);

// ------------------------------------------------------------------
group('4. Biblioteca: obra x edição');
const CEM = { title: 'Cien años de soledad', authors: 'Gabriel García Márquez', year: 1967, ol_work_key: 'OL274505W',
  cover_url: 'https://covers.openlibrary.org/b/id/12627383-M.jpg' };
const cemPt = { ...CEM, isbn13: '9788501110367', ol_edition_key: 'OL35663961M', edition_title: 'Cem Anos De Solidão', language: 'por', publisher: 'Record' };
const cemEn = { ...CEM, isbn13: '9780060883287', ol_edition_key: 'OL7284957M', edition_title: 'One Hundred Years of Solitude', language: 'eng' };

const a1 = await ana.call('add_book', { p_book: cemPt, p_patch: { status: 'read', finished_on: '2026-03-10', owned: true } });
const b1 = await bruno.call('add_book', { p_book: cemEn, p_patch: { status: 'reading' } });
eq('edições em idiomas diferentes caem na MESMA obra', a1.work.id, b1.work.id);
eq('Ana vê o título da edição dela', a1.work.title, 'Cem Anos De Solidão');
eq('Bruno vê o título da edição dele', b1.work.title, 'One Hundred Years of Solitude');
eq('data de conclusão gravada', a1.finished_on, '2026-03-10');

const noEd = await carla.call('add_book', { p_book: CEM, p_patch: { status: 'want' } });
check('registrar sem edição funciona (edição é opcional)', noEd.work.id === a1.work.id && noEd.edition === null);

const m1 = await ana.call('add_book', { p_book: { title: 'O Livro Raro', authors: 'Fulano de Tal' }, p_patch: { status: 'read' } });
const m2 = await bruno.call('add_book', { p_book: { title: 'O Livro Raro', authors: 'Fulano de Tal' }, p_patch: { owned: true } });
check('cadastro manual funciona sem nenhuma API externa', !!m1.work.id);
check('títulos iguais NÃO são unidos automaticamente', m1.work.id !== m2.work.id);
check('livro sem título é recusado', /title_required/.test(await ana.fails('add_book', { p_book: { authors: 'X' }, p_patch: { status: 'read' } })));

group('5. Status de leitura e posse são independentes');
const W = a1.work.id;
let e = await davi.call('save_entry', { p_work: W, p_patch: { owned: true } });
check('tenho, sem status de leitura', e.owned === true && e.status === null);
e = await davi.call('save_entry', { p_work: W, p_patch: { status: 'want' } });
check('quero ler + tenho', e.owned === true && e.status === 'want');
e = await davi.call('save_entry', { p_work: W, p_patch: { status: 'read', finished_on: '2026-11-02' } });
eq('lido com data', [e.status, e.finished_on], ['read', '2026-11-02']);
e = await davi.call('save_entry', { p_work: W, p_patch: { status: 'reading' } });
eq('voltar para "lendo" limpa a data', [e.status, e.finished_on], ['reading', null]);
e = await davi.call('save_entry', { p_work: W, p_patch: { status: 'read' } });
eq('lido sem data (data é opcional)', [e.status, e.finished_on], ['read', null]);
e = await davi.call('save_entry', { p_work: W, p_patch: { status: null } });
check('tirar o status mantém a posse', e.owned === true && e.status === null);
e = await davi.call('save_entry', { p_work: W, p_patch: { owned: false } });
check('sem status e sem posse, sai da biblioteca', e === null && (await davi.call('library')).length === 0);
check('status inválido é recusado', /invalid_status/.test(await davi.fails('save_entry', { p_work: W, p_patch: { status: 'abandonei' } })));
check('data no futuro é recusada', /finished_in_future/.test(await davi.fails('save_entry', { p_work: W, p_patch: { status: 'read', finished_on: '2999-01-01' } })));

// ------------------------------------------------------------------
group('6. Privacidade da biblioteca');
eq('Davi vê a biblioteca da Ana (pública)', (await davi.call('library', { p_username: ana.username })).length, 2);
eq('Davi NÃO vê a do Bruno antes da aprovação', await davi.call('library', { p_username: bruno.username }), null);
check('perfil do Bruno aparece, mas sem contagens', (await davi.call('get_profile', { p_username: bruno.username })).counts === null);
await bruno.call('respond_follow', { p_follower: davi.id, p_accept: true });
eq('depois de aprovado, vê', (await davi.call('library', { p_username: bruno.username })).length, 2);
await carla.call('respond_follow', { p_follower: davi.id, p_accept: true });
eq('perfil privado não mostra nada nem para seguidor aprovado', await davi.call('library', { p_username: carla.username }), null);
eq('quem não segue não vê perfil "só amigos"', await ana2.call('library', { p_username: bruno.username }), null);
eq('quem não segue vê perfil público', (await ana2.call('library', { p_username: ana.username })).length, 2);

await bruno.call('save_entry', { p_work: m2.work.id, p_patch: { private: true } });
eq('livro marcado como privado some para os outros', (await davi.call('library', { p_username: bruno.username })).length, 1);
eq('...mas continua na biblioteca do dono', (await bruno.call('library')).length, 2);

group('7. Página da obra: quais amigos leram');
let work = await davi.call('get_work', { p_work: W });
eq('Davi vê Ana (leu) e Bruno (lendo); Carla (privada) não aparece',
  work.friends.map((f) => [f.username, f.status]).sort(), [[ana.username, 'read'], [bruno.username, 'reading']]);
eq('a obra lista as duas edições', work.editions.map((x) => x.language).sort(), ['eng', 'por']);
eq('quem não segue ninguém não vê amigos', (await ana2.call('get_work', { p_work: W })).friends, []);
eq('livro privado do Bruno não aparece na página da obra', (await davi.call('get_work', { p_work: m2.work.id })).friends, []);
await davi.call('save_entry', { p_work: W, p_patch: { status: 'want' } });
const inCommon = (await davi.call('library', { p_username: ana.username })).filter((x) => x.my_status);
eq('livros em comum com a Ana', inCommon.map((x) => x.my_status), ['want']);

group('8. Busca no catálogo local');
const titles = async (u, q) => (await u.call('search_catalog', { p_q: q })).map((w) => w.id);
check('acha pelo título sem acento', (await titles(davi, 'cem anos solidao')).includes(W));
check('acha pelo título da edição em inglês', (await titles(davi, 'hundred years solitude')).includes(W));
check('acha pelo autor', (await titles(davi, 'garcia marquez')).includes(W));
check('acha pelo ISBN', (await titles(davi, '978-85-01-11036-7')).includes(W));
eq('resultado diz quantos amigos têm o livro', (await davi.call('search_catalog', { p_q: 'solidao' }))[0].friends, 2);
const match = await davi.call('match_catalog', { p_items: [{ ol_work_key: 'OL274505W' }, { isbn13: '9780060883287' }, { ol_work_key: 'OL999W' }] });
check('resultados externos são reconhecidos por identificador', match[0]?.work_id === W && match[1]?.work_id === W && match[2] === null, match);

// ------------------------------------------------------------------
group('9. Feed');
let feed = await davi.call('feed');
check('feed traz atividades de Ana e Bruno', feed.some((f) => f.person.username === ana.username) && feed.some((f) => f.person.username === bruno.username));
check('feed não traz nada da Carla (privada)', !feed.some((f) => f.person.username === carla.username));
check('feed não traz o livro privado do Bruno', !feed.some((f) => f.work.id === m2.work.id));
eq('quem não segue ninguém tem feed vazio', await ana2.call('feed'), []);

group('10. Pedir opinião a um amigo');
check('Ana só aceita pedidos de quem ela também segue (padrão)', /not_allowed/.test(await davi.fails('ask_friend', { p_work: W, p_to: ana.id, p_body: 'Vale a pena?' })));
await ana.call('update_profile', { p_patch: { requests_from: 'followers' } });
check('a página da obra passa a mostrar que pode perguntar', (await davi.call('get_work', { p_work: W })).friends.find((f) => f.username === ana.username).can_ask);
const conv = await davi.call('ask_friend', { p_work: W, p_to: ana.id, p_body: 'Vale a pena? Estou em dúvida.' });
check('pedido enviado', !!conv);
eq('Ana tem 1 mensagem não lida', (await ana.call('me')).unread_messages, 1);
const list = await ana.call('list_conversations');
check('conversa aparece ligada ao livro e à pessoa', list[0].work.id === W && list[0].person.username === davi.username && list[0].unread === 1);
await ana.call('open_conversation', { p_id: conv });
eq('abrir a conversa marca como lida', (await ana.call('me')).unread_messages, 0);
await ana.call('send_message', { p_conversation: conv, p_body: 'Vale muito. Leia sem pressa.' });
const thread = await davi.call('open_conversation', { p_id: conv });
eq('Davi lê a resposta', thread.messages.map((m) => m.mine), [true, false]);
check('quem não participa não abre a conversa', /not_allowed/.test(await bruno.fails('open_conversation', { p_id: conv })));
check('quem não participa não escreve nela', /not_allowed/.test(await bruno.fails('send_message', { p_conversation: conv, p_body: 'oi' })));
check('não dá para pedir opinião a perfil privado', /not_allowed/.test(await davi.fails('ask_friend', { p_work: W, p_to: carla.id, p_body: 'E aí?' })));
await carla.call('update_profile', { p_patch: { visibility: 'friends', requests_from: 'nobody' } });
check('nem a quem desligou os pedidos', /not_allowed/.test(await davi.fails('ask_friend', { p_work: W, p_to: carla.id, p_body: 'E aí?' })));
check('nem sobre um livro que o amigo não tem', /not_allowed/.test(await davi.fails('ask_friend', { p_work: m1.work.id, p_to: bruno.id, p_body: 'E aí?' })));
check('estranho não consegue pedir', /not_allowed/.test(await ana2.fails('ask_friend', { p_work: W, p_to: ana.id, p_body: 'oi' })));

// ------------------------------------------------------------------
group('11. Importação em lote');
const imp = await ana2.call('import_books', { p_items: [
  { book: { title: 'Dom Casmurro', authors: 'Machado de Assis', isbn13: '9788535910663' }, patch: { status: 'read' } },
  { book: { title: 'Grande Sertão: Veredas', authors: 'João Guimarães Rosa' }, patch: { owned: true } },
  { book: { authors: 'Sem Título' }, patch: { status: 'read' } },
  { book: cemPt, patch: { status: 'want' } },
] });
eq('3 importados, 1 recusado, sem derrubar o lote', [imp.imported, imp.failed.length, imp.failed[0].index], [3, 1, 2]);
check('livro importado caiu na obra já existente', (await ana2.call('library')).some((x) => x.work.id === W));
await davi.call('follow', { p_user: ana2.id });
await ana2.call('update_profile', { p_patch: { visibility: 'public' } });
eq('tornar o perfil público aprova as solicitações pendentes', (await davi.call('get_profile', { p_username: ana2.username })).i_follow, 'accepted');
check('importação não inunda o feed dos amigos', !(await davi.call('feed')).some((f) => f.person.username === ana2.username));

const mt = await ana2.call('match_titles', { p_items: [
  { title: 'cem anos de solidao', authors: 'Gabriel García Márquez' },   // título de uma edição, sem acento
  { title: 'Cem anos de solidão', authors: 'Outro Autor' },              // autor diferente: não casa
  { title: 'O Livro Raro', authors: 'Fulano de Tal' },                   // dois cadastros iguais: ambíguo, não casa
  { title: 'Cem anos', authors: 'Gabriel García Márquez' },              // título parcial: não casa
] });
eq('linha sem ISBN só casa com título E autor exatos, e sem ambiguidade', [mt[0]?.id === W, mt[1], mt[2], mt[3]], [true, null, null, null]);
eq('obra sem edição registrada aparece no idioma de quem vê', noEd.work.title, 'Cem Anos De Solidão');

group('12. Duplicatas: sugerir e unificar');
await davi.call('suggest_merge', { p_a: m1.work.id, p_b: m2.work.id });
check('usuário comum não unifica', /admin_only/.test(await davi.fails('merge_works', { p_from: m2.work.id, p_into: m1.work.id })));
check('usuário comum não vê a fila de sugestões', /admin_only/.test(await davi.fails('list_merges')));
if (db) {
  await db.query('update public.profiles set is_admin = true where id = $1', [ana.id]);
  await ana.call('add_book', { p_book: { work_id: m2.work.id }, p_patch: { owned: true } }); // Ana tem as duas
  eq('administradora vê a sugestão', (await ana.call('list_merges')).length, 1);
  await ana.call('merge_works', { p_from: m2.work.id, p_into: m1.work.id });
  const anaLib = (await ana.call('library')).filter((x) => x.work.title === 'O Livro Raro');
  eq('quem tinha as duas fica com um registro, somando as informações', anaLib.map((x) => [x.status, x.owned]), [['read', true]]);
  const brunoLib = (await bruno.call('library')).find((x) => x.work.title === 'O Livro Raro');
  check('a biblioteca do Bruno foi preservada e aponta para a obra unificada', brunoLib?.work.id === m1.work.id && brunoLib.owned && brunoLib.private);
  eq('o endereço antigo da obra continua funcionando', (await bruno.call('get_work', { p_work: m2.work.id })).work.id, m1.work.id);
  eq('fila de sugestões esvaziou', (await ana.call('list_merges')).length, 0);
}

group('13. Deixar de seguir');
await davi.call('unfollow', { p_user: bruno.id });
eq('biblioteca do Bruno volta a ficar fechada', await davi.call('library', { p_username: bruno.username }), null);
check('e ele some do feed', !(await davi.call('feed')).some((f) => f.person.username === bruno.username));
await ana.call('remove_follower', { p_user: davi.id });
eq('Ana removeu Davi dos seguidores', (await davi.call('get_profile', { p_username: ana.username })).i_follow, null);

group('15. Registrar leitura, metas, estantes');
const today = new Date().toISOString().slice(0, 10);
await bruno.call('follow', { p_user: ana.id });
if ((await bruno.call('get_profile', { p_username: ana.username })).i_follow === 'pending') await ana.call('respond_follow', { p_follower: bruno.id, p_accept: true });
eq('quem não segue não vê meta "para amigos"', (await carla.call('goals', { p_username: ana.username })).length, 0);
const year = today.slice(0, 4);
const lv = await ana.call('add_book', { p_book: { title: 'Livro de Metas', authors: 'Autora Teste' }, p_patch: { status: 'want' } });
const lw = lv.work.id;
const l1 = await ana.call('log_reading', { p_work: lw, p_page: 40, p_total: 200 });
eq('registrar leitura conta as páginas e passa o livro para "lendo"', [l1.pages, l1.entry.status, l1.entry.page_now, l1.entry.pages_total], [40, 'reading', 40, 200]);
const l2 = await ana.call('log_reading', { p_work: lw, p_page: 100, p_note: 'capítulo bom' });
eq('o segundo registro conta só a diferença', [l2.pages, l2.finished], [60, false]);
check('página negativa é recusada', !!(await ana.fails('log_reading', { p_work: lw, p_page: -1 })));
let ov = await ana.call('reading_overview');
eq('o calendário soma as páginas do dia', ov.days.find((d) => d.d === today)?.pages, 100);
eq('o livro aparece em "lendo" com o progresso', ov.reading.find((e) => e.work.id === lw)?.page_now, 100);
await ana.call('delete_log', { p_id: ov.logs[0].id });
ov = await ana.call('reading_overview');
eq('apagar um registro devolve o livro à página anterior', [ov.reading.find((e) => e.work.id === lw)?.page_now, ov.days.find((d) => d.d === today)?.pages], [40, 40]);
const gp = await ana.call('save_goal', { p_goal: { name: 'Mil páginas', kind: 'pages', target: 1000, starts_on: year + '-01-01', visibility: 'friends' } });
const gb = await ana.call('save_goal', { p_goal: { name: 'Doze livros', kind: 'books', target: 12, starts_on: year + '-01-01', ends_on: year + '-12-31' } });
eq('meta de páginas usa os registros', gp.value, 40);
const booksBefore = gb.value;
const l3 = await ana.call('log_reading', { p_work: lw, p_page: 200 });
eq('chegar à última página conclui o livro', [l3.finished, l3.entry.status, l3.entry.finished_on], [true, 'read', today]);
const goals = await ana.call('goals');
eq('o mesmo registro alimenta as duas metas', [goals.find((g) => g.id === gp.id).value, goals.find((g) => g.id === gb.id).value], [200, booksBefore + 1]);
eq('amigo vê a meta "para amigos" e não a privada', (await bruno.call('goals', { p_username: ana.username })).map((g) => g.name), ['Mil páginas']);
check('meta sem nome é recusada', !!(await ana.fails('save_goal', { p_goal: { name: ' ', kind: 'pages', target: 10 } })));
const eb = await ana.call('add_book', { p_book: { title: 'Livro Digital', authors: 'Autora Teste' }, p_patch: { status: 'reading' } });
const lp = await ana.call('log_reading', { p_work: eb.work.id, p_page: 35, p_unit: 'percent' });
eq('livro digital registra porcentagem sem inventar páginas', [lp.pages, lp.entry.page_now, lp.entry.pages_total, lp.entry.unit], [0, 35, 100, 'percent']);
eq('favorito e total de páginas ajustáveis', (await ana.call('set_entry_extra', { p_work: lw, p_patch: { favorite: true, pages_total: 220 } })).favorite, true);
const sh = await ana.call('save_shelf', { p_shelf: { name: 'Para reler', visibility: 'friends' } });
await ana.call('set_shelf_item', { p_shelf: sh, p_work: lw, p_on: true });
eq('estante personalizada guarda o livro', (await ana.call('shelves'))[0].works.map((w) => w.id), [lw]);
eq('amigo vê a estante', (await bruno.call('shelves', { p_username: ana.username })).length, 1);
check('não mexo na estante de outra pessoa', !!(await bruno.fails('set_shelf_item', { p_shelf: sh, p_work: lw, p_on: false })));
const px = await bruno.call('profile_extras', { p_username: ana.username });
check('perfil mostra favoritos e livros do ano', px.favorites.some((w) => w.id === lw) && px.read_year >= 1);
await ana.call('update_profile', { p_patch: { share_reading: false } });
eq('calendário escondido quando a pessoa não compartilha', await bruno.call('reading_overview', { p_username: ana.username }), null);
await ana.call('update_profile', { p_patch: { share_reading: true } });
check('e visível quando compartilha', (await bruno.call('reading_overview', { p_username: ana.username })).days.length >= 1);

group('16. Desafios entre amigos');
const ch = await ana.call('save_challenge', { p: { name: 'Mês entre páginas', kind: 'pages', target: 1000, starts_on: year + '-01-01', ends_on: year + '-12-31', ranking: true } });
let cj = await ana.call('get_challenge', { p_id: ch });
eq('quem cria já participa e vê o próprio progresso', [cj.members.length, cj.mine, cj.is_owner], [1, 200, true]);
check('quem não participa não vê o desafio', !!(await carla.fails('get_challenge', { p_id: ch })));
eq('o link mostra o desafio antes de entrar', (await bruno.call('peek_invite', { p_kind: 'challenge', p_code: cj.code })).name, 'Mês entre páginas');
check('código errado não entra', !!(await bruno.fails('join_challenge', { p_code: 'nao-existe' })));
await bruno.call('join_challenge', { p_code: cj.code });
const bb = await bruno.call('add_book', { p_book: { title: 'Livro do Bruno', authors: 'B' }, p_patch: { status: 'reading' } });
await bruno.call('log_reading', { p_work: bb.work.id, p_page: 300, p_total: 900 });
cj = await ana.call('get_challenge', { p_id: ch });
eq('o ranking ordena por progresso', cj.members.map((m) => [m.username, m.value]), [[bruno.username, 300], [ana.username, 200]]);
eq('o desafio aparece na lista de quem participa', (await bruno.call('challenges')).map((c) => c.id), [ch]);
check('só quem criou edita', !!(await bruno.fails('save_challenge', { p: { id: ch, name: 'X', target: 1, starts_on: today, ends_on: today } })));
await bruno.call('leave_challenge', { p_id: ch });
eq('sair tira a pessoa do desafio', (await ana.call('get_challenge', { p_id: ch })).members.length, 1);
await ana.call('leave_challenge', { p_id: ch });
eq('quem criou, ao sair, encerra o desafio', (await ana.call('challenges')).length, 0);

group('17. Clubes de leitura');
const cl = await ana.call('save_club', { p: { name: 'Clube do Teste', description: 'Um livro por mês' } });
let club = await ana.call('get_club', { p_id: cl });
eq('quem cria administra', [club.role, club.members.length], ['admin', 1]);
check('quem não participa não vê o clube', !!(await carla.fails('get_club', { p_id: cl })));
await bruno.call('join_club', { p_code: club.code });
await bruno.call('club_propose', { p_club: cl, p_work: bb.work.id });
await ana.call('club_propose', { p_club: cl, p_work: lw });
club = await ana.call('get_club', { p_id: cl });
eq('indicações entram na votação já com o voto de quem indicou', club.candidates.map((c) => c.votes), [1, 1]);
const cand = club.candidates.find((c) => c.work.id === bb.work.id);
await ana.call('club_vote', { p_read: cand.read_id, p_on: true });
eq('votar soma', (await ana.call('get_club', { p_id: cl })).candidates[0].votes, 2);
check('participante comum não escolhe a leitura', /admin_only/.test(await bruno.fails('club_set_current', { p_club: cl, p_read: cand.read_id })));
await ana.call('club_set_current', { p_club: cl, p_read: cand.read_id });
await ana.call('club_milestone', { p_club: cl, p: { label: 'Parte 1', until_page: 300, due_on: today } });
await ana.call('club_meeting', { p_club: cl, p: { title: 'Encontro', starts_at: new Date(Date.now() + 864e5).toISOString(), place: 'Online' } });
await bruno.call('club_post', { p_club: cl, p_body: 'O final da parte 1 me pegou.', p_spoiler_page: 300 });
await bruno.call('club_post', { p_club: cl, p_body: 'Bem-vindas!' });
club = await ana.call('get_club', { p_id: cl });
eq('leitura atual com cronograma e encontro', [club.current.work.id, club.current.milestones.length, club.meetings.length], [bb.work.id, 1, 1]);
eq('quem não chegou à página não vê o spoiler; aviso geral aparece', club.posts.map((p) => p.hidden), [false, true]);
eq('quem escreveu vê o próprio texto', (await bruno.call('get_club', { p_id: cl })).posts.map((p) => p.hidden), [false, false]);
await ana.call('log_reading', { p_work: bb.work.id, p_page: 300, p_total: 900 });
club = await ana.call('get_club', { p_id: cl });
eq('ao chegar à página, o texto aparece', club.posts.map((p) => p.hidden), [false, false]);
eq('o andamento de cada pessoa aparece no clube', club.members.map((m) => m.progress), [33, 33]);
await ana.call('club_set_current', { p_club: cl, p_read: null });
eq('leitura encerrada vai para o histórico', (await ana.call('get_club', { p_id: cl })).history.length, 1);
eq('clube aparece na lista', (await bruno.call('clubs')).map((c) => c.name), ['Clube do Teste']);
await bruno.call('leave_club', { p_id: cl });
await ana.call('leave_club', { p_id: cl });
eq('último administrador que sai encerra o clube', (await ana.call('clubs')).length, 0);

group('18. Um registro, vários efeitos; privacidade; mural; clubes públicos');
const nb = await ana.call('add_book', { p_book: { title: 'Livro do Mural', authors: 'Autora Teste' }, p_patch: { status: 'reading' } });
const nw = nb.work.id;
const gDays = await ana.call('save_goal', { p_goal: { name: 'Quatro dias', kind: 'days_week', target: 4 } });
const goalValue = async (id) => (await ana.call('goals')).find((g) => g.id === id).value;
const pages0 = await goalValue(gp.id);
const ch2 = await ana.call('save_challenge', { p: { name: 'Páginas juntas', kind: 'pages', target: 500, starts_on: today, ends_on: today, ranking: false } });
const code2 = (await ana.call('get_challenge', { p_id: ch2 })).code;
await bruno.call('join_challenge', { p_code: code2 });
const mine2 = async () => (await ana.call('get_challenge', { p_id: ch2 })).mine;
const c0 = await mine2();
const r1 = await ana.call('log_reading', { p_work: nw, p_page: 30, p_total: 300, p_note: 'anotação só minha' });
const r1b = await ana.call('log_reading', { p_work: nw, p_page: 30, p_total: 300, p_note: 'anotação só minha' });
eq('envio repetido não vira um segundo registro', [r1.pages, r1b.repeated, r1b.pages], [30, true, 0]);
await ana.call('log_reading', { p_work: nw, p_page: 50 });
eq('um registro atualiza livro, meta de páginas e desafio', [(await ana.call('get_work', { p_work: nw })).mine.page_now, await goalValue(gp.id), await mine2()], [50, pages0 + 50, c0 + 50]);
eq('vários registros no mesmo dia contam um dia só', await goalValue(gDays.id), 1);
eq('e somam uma vez no calendário', (await ana.call('reading_overview')).days.filter((d) => d.d === today).length, 1);
const lastLog = (await ana.call('reading_overview')).logs[0];
eq('o registro fica guardado com a anotação para quem escreveu', [lastLog.page, lastLog.pages, (await ana.call('reading_overview')).logs[1].note], [50, 20, 'anotação só minha']);
await ana.call('update_log', { p_id: lastLog.id, p_patch: { pages: 25 } });
eq('corrigir um registro recalcula meta e desafio', [await goalValue(gp.id), await mine2()], [pages0 + 55, c0 + 55]);
check('não corrijo registro de outra pessoa', !!(await bruno.fails('update_log', { p_id: lastLog.id, p_patch: { pages: 1 } })));
check('nem apago', !!(await bruno.fails('delete_log', { p_id: lastLog.id })));
await ana.call('delete_log', { p_id: lastLog.id });
eq('apagar recalcula tudo e devolve a página', [await goalValue(gp.id), await mine2(), (await ana.call('get_work', { p_work: nw })).mine.page_now], [pages0 + 30, c0 + 30, 30]);

eq('ninguém mais recebe a lista de registros nem as anotações', (await bruno.call('reading_overview', { p_username: ana.username })).logs, null);
let mural = await bruno.call('challenge_feed', { p_id: ch2 });
const item = mural.find((i) => i.type === 'log' && i.work.id === nw);
check('participante vê no mural o registro de quem está no desafio', !!item && item.pages === 30 && item.person.username === ana.username);
check('o mural não leva anotações pessoais', !JSON.stringify(mural).includes('anotação só minha'));
check('quem não participa não vê o mural', !!(await carla.fails('challenge_feed', { p_id: ch2 })));
const hist = await ana.call('goal_history', { p_id: gp.id });
eq('histórico da meta mostra os dias que contaram', [hist.days[0].d, hist.days[0].pages > 0], [today, true]);
check('amigo vê o histórico da meta compartilhada', (await bruno.call('goal_history', { p_id: gp.id })).days.length >= 1);
check('e não o de uma meta privada', !!(await bruno.fails('goal_history', { p_id: gb.id })));
eq('meta de livros lista os livros concluídos', (await ana.call('goal_history', { p_id: gb.id })).books.some((b) => b.work.id === lw), true);
await ana.call('save_entry', { p_work: nw, p_patch: { private: true } });
check('livro escondido some do mural', !(await bruno.call('challenge_feed', { p_id: ch2 })).some((i) => i.type === 'log' && i.work.id === nw));
eq('e sai da conta do desafio', await mine2(), c0);
const histFriend = await bruno.call('goal_history', { p_id: gp.id });
check('e do histórico que o amigo vê', (histFriend.days.find((d) => d.d === today)?.pages ?? 0) === hist.days[0].pages - 30);
await ana.call('save_entry', { p_work: nw, p_patch: { private: false } });

await bruno.call('challenge_react', { p_id: ch2, p_target: item.id, p_emoji: 'clap' });
const seen = async (who) => (await who.call('challenge_feed', { p_id: ch2 })).find((i) => i.id === item.id);
eq('reação aparece para todos, marcada só para quem reagiu', [(await seen(ana)).counts, (await seen(ana)).reacted, (await seen(bruno)).reacted, (await seen(ana)).mine], [{ clap: 1 }, null, 'clap', true]);
await bruno.call('challenge_react', { p_id: ch2, p_target: item.id, p_emoji: 'fire' });
eq('trocar a reação não soma duas', (await seen(ana)).counts, { fire: 1 });
await bruno.call('challenge_react', { p_id: ch2, p_target: item.id, p_emoji: null });
eq('e dá para tirar', (await seen(ana)).counts, {});
check('quem não participa não reage', !!(await carla.fails('challenge_react', { p_id: ch2, p_target: item.id, p_emoji: 'clap' })));
check('nem comenta', !!(await carla.fails('challenge_post', { p_id: ch2, p_body: 'oi' })));
await bruno.call('challenge_post', { p_id: ch2, p_body: 'Boa!', p_log: item.id });
await ana.call('challenge_post', { p_id: ch2, p_body: 'Vamos juntas.' });
mural = await ana.call('challenge_feed', { p_id: ch2 });
eq('comentário fica sob o registro; recado entra no mural', [(await seen(ana)).comments.map((c) => c.body), mural.some((i) => i.type === 'post' && i.body === 'Vamos juntas.')], [['Boa!'], true]);
const wallPost = mural.find((i) => i.type === 'post');
check('participante não apaga recado alheio', !!(await bruno.fails('challenge_delete_post', { p_post: wallPost.id })));
await ana.call('challenge_delete_post', { p_post: (await seen(ana)).comments[0].id });
eq('quem criou o desafio modera', (await seen(ana)).comments.length, 0);
await bruno.call('challenge_post', { p_id: ch2, p_body: 'Saindo.' });
await bruno.call('leave_challenge', { p_id: ch2 });
check('quem sai leva os próprios recados', !(await ana.call('challenge_feed', { p_id: ch2 })).some((i) => i.body === 'Saindo.'));
check('e deixa de ver o mural', !!(await bruno.fails('challenge_feed', { p_id: ch2 })));
await ana.call('leave_challenge', { p_id: ch2 });
await ana.call('delete_goal', { p_id: gDays.id });

const pub = await ana.call('save_club', { p: { name: 'Clube Aberto', visibility: 'public' } });
const priv = await ana.call('save_club', { p: { name: 'Clube Fechado' } });
eq('só clubes públicos aparecem para descobrir', (await carla.call('discover_clubs')).map((c) => c.name), ['Clube Aberto']);
check('clube fechado só por convite', !!(await carla.fails('join_public_club', { p_id: priv })));
check('e não abre para quem não participa', !!(await carla.fails('get_club', { p_id: priv })));
await carla.call('join_public_club', { p_id: pub });
eq('depois de entrar, sai da lista de descoberta', (await carla.call('discover_clubs')).length, 0);
await ana.call('club_propose', { p_club: pub, p_work: nw });
await ana.call('club_set_current', { p_club: pub, p_read: (await ana.call('get_club', { p_id: pub })).candidates[0].read_id });
await ana.call('club_post', { p_club: pub, p_body: 'O segredo da página 200.', p_spoiler_page: 200 });
const veiled = (await carla.call('get_club', { p_id: pub })).posts[0];
eq('spoiler não sai do servidor para quem não chegou lá', [veiled.hidden, veiled.body], [true, null]);
eq('só quando a pessoa pede para ler', await carla.call('club_read_post', { p_post: veiled.id }), 'O segredo da página 200.');
check('e nunca para quem não é do clube', !!(await bruno.fails('club_read_post', { p_post: veiled.id })));
await carla.call('leave_club', { p_id: pub });
await ana.call('leave_club', { p_id: pub });
await ana.call('leave_club', { p_id: priv });

// ------------------------------------------------------------------
group('19. Porcentagem única, autores repetidos, meta individual e coletiva');
const dup = await ana.call('add_book', { p_book: { title: 'Livro de Autor Repetido', authors: 'Itamar Vieira Junior, Itamar Vieira Júnior' }, p_patch: { status: 'reading' } });
eq('autor repetido com grafias diferentes vira um só, com acento', dup.work.authors, 'Itamar Vieira Júnior');
const trio = await ana.call('add_book', { p_book: { title: 'Livro a Seis Mãos', authors: 'Ana Souza,  Bia Lima , ana souza, Caio Reis' }, p_patch: { owned: true } });
eq('autores diferentes continuam, na ordem', trio.work.authors, 'Ana Souza, Bia Lima, Caio Reis');
await ana.call('update_work', { p_work: dup.work.id, p_patch: { authors: 'Itamar Vieira Júnior, ITAMAR VIEIRA JUNIOR' } });
eq('corrigir a obra também limpa a repetição', (await ana.call('get_work', { p_work: dup.work.id })).work.authors, 'Itamar Vieira Júnior');

const pw = dup.work.id;
await ana.call('log_reading', { p_work: pw, p_page: 214, p_total: 312 });
const clubP = await ana.call('save_club', { p: { name: 'Clube da Porcentagem' } });
await ana.call('club_propose', { p_club: clubP, p_work: pw });
const clubRead = (await ana.call('get_club', { p_id: clubP })).candidates[0].read_id;
await ana.call('club_set_current', { p_club: clubP, p_read: clubRead });
const progressOf = async () => (await ana.call('get_club', { p_id: clubP })).members[0].progress;
eq('214 de 312 páginas é 69% no clube, como na estante', await progressOf(), 69);
const gWork = await ana.call('save_goal', { p_goal: { name: 'Terminar o livro', kind: 'work', target: 100, work_id: pw } });
eq('e 69% na meta do livro', (await ana.call('goals')).find((g) => g.id === gWork.id).value, 69);
await ana.call('log_reading', { p_work: pw, p_page: 311 });
eq('falta uma página: 99%, não 100%', await progressOf(), 99);
await ana.call('log_reading', { p_work: pw, p_page: 40, p_unit: 'percent' });
eq('livro acompanhado por porcentagem usa a porcentagem informada', [await progressOf(), (await ana.call('goals')).find((g) => g.id === gWork.id).value], [40, 40]);
if (db) {
  const pct = async (st, u, p, t) => (await db.query('select app.pct($1, $2, $3, $4) as r', [st, u, p, t])).rows[0].r;
  eq('primeira página de um livro longo já mostra 1%', await pct('reading', 'page', 1, 1000), 1);
  eq('sem registro é 0%', await pct('reading', 'page', 0, 300), 0);
  eq('livro concluído é 100%', await pct('read', 'page', 10, 300), 100);
  eq('sem total de páginas não há porcentagem', await pct('reading', 'page', 50, null), null);
}

const before = async (u) => (await u.call('get_challenge', { p_id: chG }));
const chG = await ana.call('save_challenge', { p: { name: 'Mil páginas do grupo', kind: 'pages', target: 1000, starts_on: today, ends_on: today, ranking: false, collective: true } });
await bruno.call('join_challenge', { p_code: (await before(ana)).code });
const g0 = await before(ana);
eq('desafio coletivo se declara coletivo', g0.collective, true);
eq('o total do grupo é a soma de quem participa', g0.total, g0.members.reduce((t, m) => t + m.value, 0));
const bGroup = await bruno.call('add_book', { p_book: { title: 'Livro do Bruno no Grupo', authors: 'Autor B' }, p_patch: { status: 'reading' } });
await bruno.call('log_reading', { p_work: bGroup.work.id, p_page: 25, p_total: 250 });
const g1 = await before(ana);
eq('o registro de outra pessoa soma no grupo, não no meu', [g1.total - g0.total, g1.mine - g0.mine], [25, 0]);
const chI = await ana.call('save_challenge', { p: { name: 'Cada um com a sua', kind: 'pages', target: 100, starts_on: today, ends_on: today } });
eq('sem dizer nada, o desafio nasce com meta individual', (await ana.call('get_challenge', { p_id: chI })).collective, false);
const chW = await ana.call('save_challenge', { p: { name: 'Lendo juntos', kind: 'work', target: 100, work_id: pw, starts_on: today, ends_on: today, collective: true } });
eq('ler um mesmo livro nunca é meta coletiva', (await ana.call('get_challenge', { p_id: chW })).collective, false);
check('só quem criou muda o tipo de meta', !!(await bruno.fails('save_challenge', { p: { id: chG, name: 'x', target: 1, starts_on: today, ends_on: today, collective: false } })));

group('14. Entrar com Google mantém o convite');
if (db) {
  await db.query("insert into app.invites values ('convite-123')");
  // É assim que o Supabase grava uma conta criada pelo Google: sem código, provedor "google".
  const g = (await db.query(`insert into auth.users (email, encrypted_password, raw_user_meta_data, raw_app_meta_data)
    values ($1, '', '{"full_name": "Gabi do Google"}', '{"provider": "google", "providers": ["google"]}') returning id`, [`gabi.${run}@${DOMAIN}`])).rows[0];
  const as = (fn, args = {}) => asUser(db, g.id, async (tx) => {
    const keys = Object.keys(args);
    return (await tx.query(`select public.${fn}(${keys.map((k, i) => `${k} => $${i + 1}`).join(', ')}) as r`, keys.map((k) => args[k]))).rows[0].r;
  });
  const fails = async (fn, args) => { try { await as(fn, args); return ''; } catch (e) { return e.message; } };
  eq('conta do Google nasce sem perfil', (await db.query('select count(*)::int as n from public.profiles where id = $1', [g.id])).rows[0].n, 0);
  eq('"quem sou eu" responde vazio, sem erro', await as('me'), null);
  check('sem convite, não obtém o código de convite', /invite_required/.test(await fails('invite_code')));
  check('sem convite, não vê o feed', /invite_required/.test(await fails('feed')));
  check('sem convite, não busca pessoas', /invite_required/.test(await fails('search_people', { p_q: 'ana' })));
  check('sem convite, não vê perfis', /invite_required/.test(await fails('get_profile', { p_username: ana.username })));
  check('sem convite, não adiciona livros', /invite_required/.test(await fails('add_book', { p_book: JSON.stringify({ title: 'X' }), p_patch: JSON.stringify({ owned: true }) })));
  check('código errado é recusado', /invite_invalid/.test(await fails('redeem_invite', { p_code: 'errado-999' })));
  eq('e continua sem perfil', (await db.query('select count(*)::int as n from public.profiles where id = $1', [g.id])).rows[0].n, 0);
  const me = await as('redeem_invite', { p_code: ' Convite-123 ' });
  eq('com o código certo, o perfil é criado com o nome do Google', [me.display_name, me.username], ['Gabi do Google', 'gabidogoogle']);
  check('e o app passa a responder', Array.isArray(await as('feed')));
  eq('quem participa obtém o código para convidar', await as('invite_code'), 'convite-123');
  eq('informar o código de novo não muda nada', (await as('redeem_invite', { p_code: 'qualquer' })).username, 'gabidogoogle');
  check('por e-mail, sem código, a conta continua não sendo criada',
    !!(await client().auth.signUp({ email: `semconv.${run}@${DOMAIN}`, password: 'senha-de-teste-123', options: { data: { display_name: 'Sem Convite' } } })).error);
  await db.query('delete from app.invites');
}

group('Privacidade coerente');
{
  const eva = await signUp('Eva Sol', 'eva');
  const year = new Date().getFullYear();
  await eva.call('update_profile', { p_patch: { visibility: 'public' } });
  await eva.call('save_goal', { p_goal: { name: 'Meta aberta', kind: 'pages', target: 100, starts_on: year + '-01-01', visibility: 'public' } });
  const hid = await eva.call('add_book', { p_book: { title: 'Livro Guardado', authors: 'Autora Teste' }, p_patch: { status: 'reading' } });
  await eva.call('save_goal', { p_goal: { name: 'Terminar o guardado', kind: 'work', target: 100, work_id: hid.work.id, starts_on: year + '-01-01', visibility: 'public' } });
  eq('perfil público: quem não segue vê as metas abertas', (await davi.call('goals', { p_username: 'eva' })).map((g) => g.name), ['Meta aberta', 'Terminar o guardado']);
  await eva.call('save_entry', { p_work: hid.work.id, p_patch: { private: true } });
  eq('meta de um livro escondido não aparece para os outros', (await davi.call('goals', { p_username: 'eva' })).map((g) => g.name), ['Meta aberta']);
  eq('e continua aparecendo para a dona', (await eva.call('goals')).length, 2);
  await eva.call('update_profile', { p_patch: { visibility: 'private' } });
  eq('perfil privado: meta "para todos" não vaza', await davi.call('goals', { p_username: 'eva' }), []);
  await eva.call('update_profile', { p_patch: { visibility: 'friends' } });
  eq('perfil só para amigos: quem não segue não vê meta "para todos"', await davi.call('goals', { p_username: 'eva' }), []);
  await eva.call('update_profile', { p_patch: { visibility: 'public' } });
  const fechado = await eva.call('save_club', { p: { name: 'Clube Fechado da Eva' } });
  const aberto = await eva.call('save_club', { p: { name: 'Clube Aberto da Eva', visibility: 'public' } });
  await eva.call('save_challenge', { p: { name: 'Desafio da Eva', kind: 'pages', target: 100, starts_on: year + '-01-01', ends_on: year + '-12-31' } });
  const x = await davi.call('profile_extras', { p_username: 'eva' });
  eq('perfil não mostra clube fechado nem desafio a quem não participa', [x.clubs.map((c) => c.name), x.challenges.length], [['Clube Aberto da Eva'], 0]);
  const own = await eva.call('profile_extras', { p_username: 'eva' });
  eq('quem participa continua vendo os seus', [own.clubs.length, own.challenges.length], [2, 1]);
  void fechado; void aberto;
}

console.log(`\n${passed} verificações passaram, ${failed} falharam.${db ? '' : `\nContas de teste criadas neste projeto: e-mails terminados em .${run}@${DOMAIN}`}`);
server?.close();
process.exit(failed ? 1 : 0);
