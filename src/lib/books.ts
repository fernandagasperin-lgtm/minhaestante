// Consultas externas, feitas direto do navegador e só quando o catálogo local não basta.
//
//  * Open Library — gratuita, sem chave. Já devolve a OBRA e a melhor edição no idioma pedido.
//  * BrasilAPI (CBL) — gratuita, sem chave. Só por ISBN; cobre livro nacional, sem capa.
//  * Google Books — opcional, só se houver VITE_GOOGLE_BOOKS_KEY. Não informa a obra.
//
// Nada daqui é gravado até a pessoa adicionar o livro.

import type { BookInput } from './api';

const GOOGLE_KEY = import.meta.env.VITE_GOOGLE_BOOKS_KEY as string | undefined;
export const hasGoogle = !!GOOGLE_KEY;

// ---------- ISBN ----------
export function cleanIsbn(raw: string): string | null {
  const s = raw.replace(/[^0-9Xx]/g, '').toUpperCase();
  if (s.length === 13 && /^97[89]\d{10}$/.test(s) && check13(s)) return s;
  if (s.length === 10 && /^\d{9}[\dX]$/.test(s)) {
    const sum = [...s].reduce((a, c, i) => a + (c === 'X' ? 10 : Number(c)) * (10 - i), 0);
    if (sum % 11 !== 0) return null;
    const body = '978' + s.slice(0, 9);
    return body + checkDigit13(body);
  }
  return null;
}
function checkDigit13(body: string) {
  const sum = [...body].reduce((a, c, i) => a + Number(c) * (i % 2 ? 3 : 1), 0);
  return String((10 - (sum % 10)) % 10);
}
const check13 = (s: string) => checkDigit13(s.slice(0, 12)) === s[12];

// ---------- Open Library ----------
const OL_FIELDS = 'key,title,author_name,first_publish_year,cover_i,editions,editions.key,editions.title,editions.language,editions.isbn,editions.cover_i,editions.publisher';
const olCover = (id?: number) => (id ? `https://covers.openlibrary.org/b/id/${id}-M.jpg` : null);

type OlDoc = {
  key: string; title: string; author_name?: string[]; first_publish_year?: number; cover_i?: number;
  editions?: { docs?: { key: string; title?: string; language?: string[]; isbn?: string[]; cover_i?: number; publisher?: string[] }[] };
};

// A Open Library às vezes repete o autor com grafias diferentes (Junior / Júnior).
function uniqueNames(names: string[]) {
  const seen = new Set<string>();
  return names.filter((n) => {
    const k = n.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9]+/g, ' ').trim().toLowerCase();
    return seen.has(k) ? false : (seen.add(k), true);
  });
}

const squash = (t: string) => t.normalize('NFD').replace(/[^a-zA-Z0-9]/g, '').toLowerCase();

function fromOl(d: OlDoc): BookInput {
  const ed = d.editions?.docs?.[0];
  const isbn = ed?.isbn?.map((i) => cleanIsbn(i)).find(Boolean) ?? null;
  return {
    title: d.title,
    authors: uniqueNames(d.author_name ?? []).slice(0, 3).join(', '),
    year: d.first_publish_year ?? null,
    cover_url: olCover(d.cover_i) ?? olCover(ed?.cover_i),
    ol_work_key: d.key.replace('/works/', ''),
    ol_edition_key: ed?.key.replace('/books/', '') ?? null,
    // Só guarda o título da edição quando ele é de fato outro (tradução); se for o mesmo
    // com grafia pior — comum nos dados da Open Library —, vale o título da obra.
    edition_title: ed?.title && squash(ed.title) !== squash(d.title) ? ed.title : null,
    edition_cover_url: olCover(ed?.cover_i),
    isbn13: isbn,
    language: ed?.language?.[0] ?? null,
    publisher: ed?.publisher?.[0]?.slice(0, 120) ?? null,
    source: 'Open Library',
    source_url: `https://openlibrary.org${d.key}`,
  };
}

async function olSearch(q: string, limit: number): Promise<OlDoc[]> {
  const url = `https://openlibrary.org/search.json?q=${encodeURIComponent(q)}&lang=pt&limit=${limit}&fields=${OL_FIELDS}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error('A Open Library não respondeu.');
  return (await res.json()).docs ?? [];
}

// ---------- Google Books (opcional) ----------
type GVolume = {
  id: string;
  volumeInfo: {
    title?: string; authors?: string[]; publisher?: string; publishedDate?: string; language?: string;
    industryIdentifiers?: { type: string; identifier: string }[]; imageLinks?: { thumbnail?: string }; infoLink?: string;
  };
};
function fromGoogle(v: GVolume): BookInput {
  const i = v.volumeInfo;
  const isbn = i.industryIdentifiers?.map((x) => cleanIsbn(x.identifier)).find(Boolean) ?? null;
  const year = Number(i.publishedDate?.slice(0, 4)) || null;
  return {
    title: i.title ?? '', authors: uniqueNames(i.authors ?? []).slice(0, 3).join(', '),
    cover_url: i.imageLinks?.thumbnail?.replace(/^http:/, 'https:') ?? null,
    google_volume_id: v.id, isbn13: isbn, publisher: i.publisher ?? null, language: i.language ?? null,
    edition_year: year && year >= 1400 ? year : null,
    source: 'Google Books', source_url: i.infoLink ?? `https://books.google.com/books?id=${v.id}`,
  };
}
async function googleSearch(q: string, limit: number): Promise<BookInput[]> {
  if (!GOOGLE_KEY) return [];
  const res = await fetch(`https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(q)}&maxResults=${limit}&printType=books&key=${GOOGLE_KEY}`);
  if (!res.ok) return [];
  return ((await res.json()).items ?? []).map(fromGoogle).filter((b: BookInput) => b.title);
}

// ---------- BrasilAPI ----------
async function brasilApi(isbn: string): Promise<BookInput | null> {
  const res = await fetch(`https://brasilapi.com.br/api/isbn/v1/${isbn}`);
  if (!res.ok) return null;
  const b = await res.json();
  if (!b?.title) return null;
  const year = Number(b.year) || null;
  return {
    title: b.subtitle ? `${b.title}: ${b.subtitle}` : b.title,
    authors: uniqueNames(b.authors ?? []).slice(0, 3).join(', '),
    isbn13: isbn, publisher: b.publisher ?? null, language: 'por',
    edition_year: year && year >= 1400 ? year : null,
    cover_url: typeof b.cover_url === 'string' && b.cover_url.startsWith('https://') ? b.cover_url : null,
    source: 'BrasilAPI',
  };
}

// ---------- API usada pelas telas ----------

const plain = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').trim();

// A própria Open Library tem o mesmo livro cadastrado várias vezes. Na LISTA de resultados,
// mostramos só um de cada (mesmo título e algum sobrenome de autor em comum), preferindo o
// que tem capa. É só apresentação: nada é unificado no banco por causa disso.
function collapse(books: BookInput[]): BookInput[] {
  const out: BookInput[] = [];
  for (const b of books) {
    const words = new Set(plain(b.authors).split(' ').filter((w) => w.length >= 4));
    const i = out.findIndex((o) => plain(displayTitle(o)) === plain(displayTitle(b))
      && plain(o.authors).split(' ').some((w) => words.has(w)));
    if (i === -1) out.push(b);
    else if (!displayCover(out[i]) && displayCover(b)) out[i] = b;
  }
  return out;
}

// A busca da Open Library, quando não conhece o título, devolve livros que só citam as
// palavras em algum lugar do texto. Só vale o resultado em que as palavras da busca
// aparecem no título (da obra ou da edição) ou no autor.
const STOP = new Set(['das', 'dos', 'uma', 'uns', 'que', 'com', 'por', 'para', 'the', 'and', 'los', 'las', 'del']);
const keywords = (q: string) => plain(q).split(' ').filter((w) => (w.length >= 3 || /^\d+$/.test(w)) && !STOP.has(w));
function relevant(q: string, texts: (string | null | undefined)[]) {
  const words = keywords(q);
  if (!words.length) return true;
  const hay = ' ' + texts.map((t) => plain(t ?? '')).join(' ');
  return words.filter((w) => hay.includes(' ' + w)).length >= Math.ceil(words.length * 0.6);
}
const relevantBook = (q: string, b: BookInput) => relevant(q, [b.title, b.edition_title, b.authors]);

// ---------- Wikidata ----------
// Ponte para livros traduzidos: a Open Library muitas vezes só conhece o título original.
// A Wikidata sabe o título em português e aponta a obra; os dados do livro continuam vindo
// da Open Library. Gratuita, sem chave.
const WD = 'https://www.wikidata.org/w/api.php?format=json&origin=*';
type WdClaim = { mainsnak?: { datavalue?: { value?: unknown } } };
async function viaWikidata(q: string): Promise<BookInput[]> {
  const found = await fetch(`${WD}&action=query&generator=search&gsrlimit=4&prop=entityterms&wbetlanguage=pt&gsrsearch=${encodeURIComponent(q)}`);
  if (!found.ok) return [];
  const pages = Object.values((await found.json()).query?.pages ?? {}) as { title: string; index: number; entityterms?: { label?: string[]; alias?: string[] } }[];
  const hits = pages.sort((x, y) => x.index - y.index)
    .map((p) => ({ id: p.title, label: p.entityterms?.label?.[0] ?? '', names: [...(p.entityterms?.label ?? []), ...(p.entityterms?.alias ?? [])] }))
    .filter((h) => h.label && h.names.some((n) => relevant(q, [n])))
    .slice(0, 2);
  if (!hits.length) return [];
  const res = await fetch(`${WD}&action=wbgetentities&props=claims&ids=${hits.map((h) => h.id).join('|')}`);
  if (!res.ok) return [];
  const entities = (await res.json()).entities ?? {};
  const out: BookInput[] = [];
  for (const h of hits) {
    const claims = (entities[h.id]?.claims ?? {}) as Record<string, WdClaim[]>;
    const olKey = claims.P648?.map((c) => c.mainsnak?.datavalue?.value).find((v): v is string => typeof v === 'string' && /^OL\d+W$/.test(v));
    const original = (claims.P1476?.[0]?.mainsnak?.datavalue?.value as { text?: string } | undefined)?.text;
    let doc: OlDoc | undefined;
    if (olKey) doc = (await olSearch(`key:/works/${olKey}`, 1))[0];
    else if (original) doc = (await olSearch(original, 5)).find((d) => relevant(original, [d.title]) && d.author_name?.length);
    if (!doc) continue;
    const book = fromOl(doc);
    // O título que a pessoa procurou é o que ela vê; a edição da Open Library pode ser de outro idioma.
    out.push({ ...book, title: h.label, cover_url: book.cover_url ?? book.edition_cover_url ?? null,
      edition_title: null, edition_cover_url: null, ol_edition_key: null, isbn13: null, language: null, publisher: null });
  }
  return out;
}

/**
 * Busca externa por texto livre (título e/ou autor).
 * Com a chave do Google Books, ele é a fonte principal: responde rápido e conhece as edições
 * brasileiras. A Open Library corre em paralelo e só entra se responder a tempo — quando traz
 * o mesmo livro, vale a ficha dela, que identifica a obra. A ordem é a do Google.
 */
export async function searchExternal(q: string): Promise<BookInput[]> {
  const fromOpenLibrary = olSearch(q, 20).then((docs) => collapse(docs.map(fromOl).filter((b) => relevantBook(q, b))).slice(0, 8));
  if (!hasGoogle) {
    const books = await fromOpenLibrary;
    if (books.length === 0) books.push(...(await viaWikidata(q).catch(() => [])));
    return books;
  }
  const google = collapse((await googleSearch(q, 12).catch(() => [])).filter((b) => relevantBook(q, b)));
  const safe = fromOpenLibrary.catch(() => [] as BookInput[]);
  const ol = await Promise.race([safe, sleep(google.length ? 1500 : 9000).then(() => [] as BookInput[])]);
  const same = (x: BookInput, y: BookInput) => plain(displayTitle(x)) === plain(displayTitle(y))
    && plain(x.authors).split(' ').some((w) => w.length >= 4 && plain(y.authors).split(' ').includes(w));
  const used = new Set<BookInput>();
  const books = google.map((g) => {
    const twin = ol.find((o) => !used.has(o) && same(o, g));
    if (!twin) return g;
    used.add(twin);
    return { ...twin, cover_url: twin.cover_url ?? g.cover_url, isbn13: twin.isbn13 ?? g.isbn13 };
  });
  books.push(...ol.filter((o) => !used.has(o)));
  if (books.length === 0) books.push(...(await viaWikidata(q).catch(() => [])));
  return books.slice(0, 12);
}

/** Um ISBN → um livro. Open Library primeiro (dá a obra); depois BrasilAPI; depois Google. */
export async function lookupIsbn(isbn: string): Promise<BookInput | null> {
  try {
    const docs = await olSearch(`isbn:${isbn}`, 1);
    if (docs[0]) return { ...fromOl(docs[0]), isbn13: isbn };
  } catch { /* segue para as outras fontes */ }
  try {
    const br = await brasilApi(isbn);
    if (br) return br;
  } catch { /* idem */ }
  const g = await googleSearch(`isbn:${isbn}`, 1).catch(() => []);
  return g[0] ? { ...g[0], isbn13: isbn } : null;
}

/** Vários ISBNs em poucas chamadas (lotes de 15), para importações. */
export async function lookupIsbns(isbns: string[], onProgress?: (done: number) => void): Promise<Map<string, BookInput>> {
  const out = new Map<string, BookInput>();
  for (let i = 0; i < isbns.length; i += 15) {
    const chunk = isbns.slice(i, i + 15);
    try {
      const docs = await olSearch(`isbn:(${chunk.join(' OR ')})`, 30);
      for (const d of docs) {
        const book = fromOl(d);
        const hit = d.editions?.docs?.flatMap((e) => e.isbn ?? []).map((x) => cleanIsbn(x)).find((x) => x && chunk.includes(x));
        if (hit) out.set(hit, { ...book, isbn13: hit });
      }
    } catch { /* lote sem resposta: esses livros entram só com os dados do arquivo */ }
    onProgress?.(Math.min(i + 15, isbns.length));
    if (i + 15 < isbns.length) await sleep(1100);
  }
  return out;
}

/** Melhor palpite para "título autor" — usado no cadastro em lote. */
export async function guessBook(text: string): Promise<BookInput | null> {
  const docs = await olSearch(text, 3);
  const book = docs.map(fromOl).find((b) => relevantBook(text, b));
  return book ?? null;
}

/** Buscas cruas para a foto da estante: quem chama confere cada resultado contra a lombada. */
export const fromLibrary = async (q: string) => {
  const url = `https://openlibrary.org/search.json?q=${encodeURIComponent(q)}&lang=pt&limit=8&fields=${OL_FIELDS}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(9000) });
  if (!res.ok) throw new Error('A Open Library não respondeu.');
  return ((await res.json()).docs ?? []).map(fromOl) as BookInput[];
};
export const fromGoogleBooks = async (q: string) => {
  if (!GOOGLE_KEY) return [];
  const res = await fetch(`https://www.googleapis.com/books/v1/volumes?q=${encodeURIComponent(q)}&maxResults=8&printType=books&key=${GOOGLE_KEY}`);
  if (!res.ok) throw new Error('O Google Books não respondeu.');
  return ((await res.json()).items ?? []).map(fromGoogle).filter((v: BookInput) => v.title) as BookInput[];
};
export const fromWikidata = (q: string) => viaWikidata(q);

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Título a exibir: o da edição no idioma da pessoa, se houver. */
export const displayTitle = (b: BookInput) => b.edition_title || b.title;
export const displayCover = (b: BookInput) => b.edition_cover_url || b.cover_url || null;
