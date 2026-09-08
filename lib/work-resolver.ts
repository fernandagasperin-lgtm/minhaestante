/**
 * Motor de resolução de obras (Work Resolver)
 *
 * Problema: um mesmo livro existe em dezenas de edições (idiomas, editoras, datas).
 * A Open Library modela isso como Works → Editions. Usamos ol_work_id como âncora
 * canônica, com Wikidata como segunda âncora e match_key fuzzy como fallback final.
 *
 * Fontes de dados (todas gratuitas, sem chave obrigatória):
 *   1. Open Library  — hierarquia Work/Edition, ol_work_id canônico
 *   2. Google Books  — fallback de ISBN quando OL não conhece; cobre lançamentos recentes
 *   3. Wikidata      — identificadores cruzados (QID, P648=OL, P675=GB, P212=ISBN-13)
 *   4. OL Search     — busca por título+autor quando não há ISBN
 *
 * Hierarquia de resolução:
 *   ISBN fornecido
 *     → OL /isbn/{isbn}.json → ol_work_id
 *     → fallback: Wikidata por ISBN → extrai ol_work_id via P648
 *     → fallback: Google Books /volumes?q=isbn:{isbn} → metadados
 *   Sem ISBN
 *     → OL Search /search.json?title=&author= → ol_work_id do primeiro resultado
 *     → fallback: match_key fuzzy no banco
 *   Banco
 *     → SELECT works WHERE ol_work_id = ?
 *     → SELECT works WHERE match_key = ?
 *     → INSERT novo work
 */

import { supabase } from './supabase';
import { MOCK_MODE } from './supabase';

// ─────────────────────────────────────────────────────────────
// Normalização de texto
// ─────────────────────────────────────────────────────────────

/** Remove acentos, minúsculas, elimina artigos (pt/en/es/fr/it) e pontuação. */
export function normalizeText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')           // diacríticos
    .toLowerCase()
    .replace(/[^\w\s]/g, ' ')          // pontuação → espaço (apóstrofo isola l, d)
    .replace(/\b(o|a|os|as|um|uma|uns|umas|the|an|el|la|los|las|le|les|il|lo|gli|de|do|da|dos|das|l|d)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Extrai sobrenome normalizado. "J.R.R. Tolkien" → "tolkien" */
export function normalizeAuthor(author: string): string {
  const parts = normalizeText(author).split(' ').filter(Boolean);
  return parts[parts.length - 1] ?? normalizeText(author);
}

/** Chave fuzzy: "titulo_normalizado::sobrenome" */
export function makeMatchKey(title: string, author: string): string {
  return `${normalizeText(title)}::${normalizeAuthor(author)}`;
}

// ─────────────────────────────────────────────────────────────
// Tipos compartilhados
// ─────────────────────────────────────────────────────────────

export interface BookSourceData {
  olWorkId: string | null;
  olEditionId: string | null;
  wikidataId: string | null;
  googleBooksId: string | null;
  title: string | null;
  author: string | null;
  description: string | null;
  coverUrl: string | null;
  pageCount: number | null;
  publishedDate: string | null;
  language: string | null;
  isbn13: string | null;
  firstPublishedYear: number | null;
  source: 'open_library' | 'google_books' | 'wikidata' | 'ol_search';
}

// ─────────────────────────────────────────────────────────────
// Fonte 1 — Open Library (ISBN)
// ─────────────────────────────────────────────────────────────

interface OLIsbnResp {
  key: string;
  works?: Array<{ key: string }>;
  title?: string;
  publish_date?: string;
  number_of_pages?: number;
  covers?: number[];
  languages?: Array<{ key: string }>;
}

interface OLWorkResp {
  key: string;
  title?: string;
  description?: string | { value: string };
  first_publish_year?: number;
  covers?: number[];
}

function olLanguage(languages?: Array<{ key: string }>): string | null {
  if (!languages?.length) return null;
  const map: Record<string, string> = {
    por: 'pt', eng: 'en', spa: 'es', fra: 'fr', ita: 'it',
    deu: 'de', jpn: 'ja', zho: 'zh', ara: 'ar', rus: 'ru',
  };
  const code = languages[0].key.replace('/languages/', '');
  return map[code] ?? code.slice(0, 2);
}

function olDescription(d?: string | { value: string }): string | null {
  if (!d) return null;
  return typeof d === 'string' ? d : d.value;
}

const OL_HEADERS = { 'User-Agent': 'Estante-App/1.0 (fernanda.gasperin@gmail.com)' };

/** Busca edição na Open Library pelo ISBN. Retorna ol_work_id e metadados. */
export async function fetchOLByIsbn(isbn: string): Promise<BookSourceData | null> {
  try {
    const res = await fetch(`https://openlibrary.org/isbn/${encodeURIComponent(isbn)}.json`, { headers: OL_HEADERS });
    if (!res.ok) return null;
    const d: OLIsbnResp = await res.json();
    const workKey = d.works?.[0]?.key ?? null;
    return {
      source: 'open_library',
      olWorkId: workKey ? workKey.replace('/works/', '') : null,
      olEditionId: d.key.replace('/books/', ''),
      wikidataId: null,
      googleBooksId: null,
      title: d.title ?? null,
      author: null,
      description: null,
      coverUrl: d.covers?.[0] ? `https://covers.openlibrary.org/b/id/${d.covers[0]}-L.jpg` : null,
      pageCount: d.number_of_pages ?? null,
      publishedDate: d.publish_date ?? null,
      language: olLanguage(d.languages),
      isbn13: isbn.length === 13 ? isbn : null,
      firstPublishedYear: null,
    };
  } catch { return null; }
}

/** Busca metadados canônicos de um Work na Open Library. */
export async function fetchOLWork(olWorkId: string): Promise<Pick<BookSourceData, 'title' | 'description' | 'firstPublishedYear' | 'coverUrl'> | null> {
  try {
    const res = await fetch(`https://openlibrary.org/works/${olWorkId}.json`, { headers: OL_HEADERS });
    if (!res.ok) return null;
    const d: OLWorkResp = await res.json();
    return {
      title: d.title ?? null,
      description: olDescription(d.description),
      firstPublishedYear: d.first_publish_year ?? null,
      coverUrl: d.covers?.[0] ? `https://covers.openlibrary.org/b/id/${d.covers[0]}-L.jpg` : null,
    };
  } catch { return null; }
}

/** Busca por título+autor na OL Search API quando não há ISBN. */
export async function searchOLByTitleAuthor(title: string, author: string): Promise<BookSourceData | null> {
  try {
    const params = new URLSearchParams({
      title: title.slice(0, 100),
      author: author.slice(0, 100),
      limit: '1',
      fields: 'key,title,author_name,first_publish_year,cover_i,isbn,language',
    });
    const res = await fetch(`https://openlibrary.org/search.json?${params}`, { headers: OL_HEADERS });
    if (!res.ok) return null;
    const data = await res.json();
    const doc = data.docs?.[0];
    if (!doc) return null;
    const olWorkId = doc.key?.replace('/works/', '') ?? null;
    const isbn13 = doc.isbn?.find((i: string) => i.length === 13) ?? null;
    return {
      source: 'ol_search',
      olWorkId,
      olEditionId: null,
      wikidataId: null,
      googleBooksId: null,
      title: doc.title ?? null,
      author: doc.author_name?.[0] ?? null,
      description: null,
      coverUrl: doc.cover_i ? `https://covers.openlibrary.org/b/id/${doc.cover_i}-L.jpg` : null,
      pageCount: null,
      publishedDate: doc.first_publish_year ? String(doc.first_publish_year) : null,
      language: doc.language?.[0]?.slice(0, 2) ?? null,
      isbn13,
      firstPublishedYear: doc.first_publish_year ?? null,
    };
  } catch { return null; }
}

// ─────────────────────────────────────────────────────────────
// Fonte 2 — Google Books (ISBN fallback)
// ─────────────────────────────────────────────────────────────

interface GBVolumeInfo {
  title?: string;
  authors?: string[];
  description?: string;
  publishedDate?: string;
  pageCount?: number;
  language?: string;
  imageLinks?: { thumbnail?: string; smallThumbnail?: string };
  industryIdentifiers?: Array<{ type: string; identifier: string }>;
}

/** Busca na Google Books pelo ISBN. Fallback quando OL não conhece o livro. */
export async function fetchGoogleBooksByIsbn(isbn: string): Promise<BookSourceData | null> {
  try {
    const res = await fetch(
      `https://www.googleapis.com/books/v1/volumes?q=isbn:${encodeURIComponent(isbn)}&maxResults=1`
    );
    if (!res.ok) return null;
    const data = await res.json();
    const item = data.items?.[0];
    if (!item) return null;
    const vi: GBVolumeInfo = item.volumeInfo ?? {};
    const ids: Array<{ type: string; identifier: string }> = vi.industryIdentifiers ?? [];
    const isbn13 = ids.find((i) => i.type === 'ISBN_13')?.identifier ?? (isbn.length === 13 ? isbn : null);
    const coverUrl = vi.imageLinks?.thumbnail?.replace('http://', 'https://').replace('&edge=curl', '') ?? null;
    return {
      source: 'google_books',
      olWorkId: null,          // Google Books não tem work hierarchy
      olEditionId: null,
      wikidataId: null,
      googleBooksId: item.id ?? null,
      title: vi.title ?? null,
      author: vi.authors?.[0] ?? null,
      description: vi.description ?? null,
      coverUrl,
      pageCount: vi.pageCount ?? null,
      publishedDate: vi.publishedDate ?? null,
      language: vi.language ?? null,
      isbn13,
      firstPublishedYear: vi.publishedDate ? parseInt(vi.publishedDate.slice(0, 4), 10) || null : null,
    };
  } catch { return null; }
}

// ─────────────────────────────────────────────────────────────
// Fonte 3 — Wikidata (SPARQL)
// ─────────────────────────────────────────────────────────────

const WIKIDATA_SPARQL = 'https://query.wikidata.org/sparql';
const WIKIDATA_HEADERS = {
  'Accept': 'application/sparql-results+json',
  'User-Agent': 'Estante-App/1.0 (fernanda.gasperin@gmail.com)',
};

/** Busca no Wikidata pelo ISBN-13 (P212). Retorna QID e identificadores cruzados. */
export async function fetchWikidataByIsbn(isbn13: string): Promise<BookSourceData | null> {
  const sparql = `
    SELECT ?item ?olWork ?gbId ?title WHERE {
      ?item wdt:P212 "${isbn13}" .
      OPTIONAL { ?item wdt:P629 ?edition . ?edition wdt:P648 ?olEdition }
      OPTIONAL { ?item wdt:P648 ?olWork }
      OPTIONAL { ?item wdt:P675 ?gbId }
      OPTIONAL { ?item rdfs:label ?title FILTER(LANG(?title) = "en") }
    } LIMIT 1
  `;
  try {
    const url = `${WIKIDATA_SPARQL}?query=${encodeURIComponent(sparql)}`;
    const res = await fetch(url, { headers: WIKIDATA_HEADERS });
    if (!res.ok) return null;
    const data = await res.json();
    const binding = data.results?.bindings?.[0];
    if (!binding) return null;
    const qid = binding.item?.value?.replace('http://www.wikidata.org/entity/', '') ?? null;
    const olWorkId = binding.olWork?.value ?? null;
    const googleBooksId = binding.gbId?.value ?? null;
    const title = binding.title?.value ?? null;
    return {
      source: 'wikidata',
      olWorkId,
      olEditionId: null,
      wikidataId: qid,
      googleBooksId,
      title,
      author: null,
      description: null,
      coverUrl: null,
      pageCount: null,
      publishedDate: null,
      language: null,
      isbn13,
      firstPublishedYear: null,
    };
  } catch { return null; }
}

/** Busca no Wikidata por ol_work_id (P648) — enriquecimento de work já conhecido. */
export async function fetchWikidataByOLWorkId(olWorkId: string): Promise<{ wikidataId: string; googleBooksId: string | null } | null> {
  const sparql = `
    SELECT ?item ?gbId WHERE {
      ?item wdt:P648 "${olWorkId}" .
      OPTIONAL { ?item wdt:P675 ?gbId }
    } LIMIT 1
  `;
  try {
    const url = `${WIKIDATA_SPARQL}?query=${encodeURIComponent(sparql)}`;
    const res = await fetch(url, { headers: WIKIDATA_HEADERS });
    if (!res.ok) return null;
    const data = await res.json();
    const b = data.results?.bindings?.[0];
    if (!b) return null;
    return {
      wikidataId: b.item?.value?.replace('http://www.wikidata.org/entity/', '') ?? '',
      googleBooksId: b.gbId?.value ?? null,
    };
  } catch { return null; }
}

// ─────────────────────────────────────────────────────────────
// Busca multi-fonte: tenta todas as fontes em cascata
// ─────────────────────────────────────────────────────────────

/**
 * Dada uma entrada (ISBN ou título+autor), consulta todas as fontes
 * disponíveis e retorna os dados consolidados da melhor resposta.
 * Nunca lança — fontes individuais silenciam suas falhas.
 */
export async function fetchFromAllSources(input: {
  isbn?: string | null;
  title: string;
  author: string;
}): Promise<BookSourceData | null> {
  const { isbn, title, author } = input;

  if (isbn) {
    // 1. Open Library por ISBN (melhor fonte: tem work hierarchy)
    const ol = await fetchOLByIsbn(isbn);
    if (ol?.olWorkId) return ol;

    // 2. Wikidata por ISBN (segunda âncora: links cruzados)
    const wd = await fetchWikidataByIsbn(isbn);
    if (wd?.olWorkId) {
      // Wikidata conhece o OL work ID — ótimo para cruzamento
      return wd;
    }

    // 3. Google Books por ISBN (fallback: metadados mesmo sem work ID)
    const gb = await fetchGoogleBooksByIsbn(isbn);
    if (gb) {
      // Merge: se Wikidata achou algo, combinar
      if (wd) return { ...gb, wikidataId: wd.wikidataId };
      return gb;
    }

    // 4. Se OL encontrou algo mas sem work ID, retornar mesmo assim
    if (ol) return ol;
  }

  // 5. Sem ISBN: buscar na OL por título+autor
  const olSearch = await searchOLByTitleAuthor(title, author);
  return olSearch;
}

// ─────────────────────────────────────────────────────────────
// Resolução de Work no banco (modo real)
// ─────────────────────────────────────────────────────────────

export interface WorkResolutionInput {
  title: string;
  author: string;
  isbn?: string | null;
  description?: string | null;
  olWorkIdHint?: string | null;
  googleBooksId?: string | null;
}

export interface WorkResolutionResult {
  workId: string;
  olWorkId: string | null;
  wikidataId: string | null;
  isNew: boolean;
  source: 'ol_id' | 'wikidata_id' | 'match_key' | 'created';
}

/** Encontra ou cria um Work no banco. Modo real (Supabase). */
export async function resolveWork(input: WorkResolutionInput): Promise<WorkResolutionResult> {
  let olWorkId = input.olWorkIdHint ?? null;
  let wikidataId: string | null = null;
  let sourceData: BookSourceData | null = null;

  // --- Busca multi-fonte ---
  if (!olWorkId) {
    sourceData = await fetchFromAllSources({
      isbn: input.isbn,
      title: input.title,
      author: input.author,
    });
    olWorkId = sourceData?.olWorkId ?? null;
    wikidataId = sourceData?.wikidataId ?? null;
  }

  // --- Enriquecer com Wikidata se temos ol_work_id mas não wikidata_id ---
  if (olWorkId && !wikidataId) {
    const wd = await fetchWikidataByOLWorkId(olWorkId);
    wikidataId = wd?.wikidataId ?? null;
  }

  // --- Buscar por ol_work_id no banco ---
  if (olWorkId) {
    const { data: existing } = await supabase
      .from('works').select('id, ol_work_id, wikidata_id').eq('ol_work_id', olWorkId).maybeSingle();
    if (existing) {
      // Aproveitar para enriquecer wikidata_id se estava faltando
      if (wikidataId && !existing.wikidata_id) {
        await supabase.from('works').update({ wikidata_id: wikidataId }).eq('id', existing.id);
      }
      return { workId: existing.id, olWorkId, wikidataId: existing.wikidata_id ?? wikidataId, isNew: false, source: 'ol_id' };
    }
  }

  // --- Buscar por wikidata_id no banco ---
  if (wikidataId) {
    const { data: existing } = await supabase
      .from('works').select('id, ol_work_id, wikidata_id').eq('wikidata_id', wikidataId).maybeSingle();
    if (existing) {
      if (olWorkId && !existing.ol_work_id) {
        await supabase.from('works').update({ ol_work_id: olWorkId }).eq('id', existing.id);
      }
      return { workId: existing.id, olWorkId: existing.ol_work_id ?? olWorkId, wikidataId, isNew: false, source: 'wikidata_id' };
    }
  }

  // --- Buscar por match_key (fuzzy) ---
  const matchKey = makeMatchKey(input.title, input.author);
  const { data: fuzzyMatch } = await supabase
    .from('works').select('id, ol_work_id, wikidata_id').eq('match_key', matchKey).maybeSingle();
  if (fuzzyMatch) {
    const updates: Record<string, string> = {};
    if (olWorkId && !fuzzyMatch.ol_work_id) updates.ol_work_id = olWorkId;
    if (wikidataId && !fuzzyMatch.wikidata_id) updates.wikidata_id = wikidataId;
    if (Object.keys(updates).length) {
      await supabase.from('works').update(updates).eq('id', fuzzyMatch.id);
    }
    return { workId: fuzzyMatch.id, olWorkId: fuzzyMatch.ol_work_id ?? olWorkId, wikidataId: fuzzyMatch.wikidata_id ?? wikidataId, isNew: false, source: 'match_key' };
  }

  // --- Buscar metadados canônicos ---
  let olMeta: Pick<BookSourceData, 'title' | 'description' | 'firstPublishedYear' | 'coverUrl'> | null = null;
  if (olWorkId) {
    olMeta = await fetchOLWork(olWorkId);
  }

  // --- Criar novo Work ---
  const { data: newWork, error } = await supabase
    .from('works')
    .insert({
      title: olMeta?.title ?? sourceData?.title ?? input.title,
      primary_author: sourceData?.author ?? input.author,
      description: olMeta?.description ?? sourceData?.description ?? input.description ?? null,
      ol_work_id: olWorkId,
      wikidata_id: wikidataId,
      match_key: matchKey,
      ol_description: olMeta?.description ?? null,
      first_published_year: olMeta?.firstPublishedYear ?? sourceData?.firstPublishedYear ?? null,
      cover_url: olMeta?.coverUrl ?? sourceData?.coverUrl ?? null,
    })
    .select('id')
    .single();
  if (error) throw error;

  return { workId: newWork.id, olWorkId, wikidataId, isNew: true, source: 'created' };
}

// ─────────────────────────────────────────────────────────────
// Mock (sem Supabase, sem rede)
// ─────────────────────────────────────────────────────────────

const mockWorks: Map<string, { id: string; olWorkId: string | null; wikidataId: string | null; matchKey: string }> = new Map();
let mockWorkCounter = 1;

export async function resolveWorkMock(input: WorkResolutionInput): Promise<WorkResolutionResult> {
  await new Promise((r) => setTimeout(r, 10));

  // ol_work_id como âncora primária
  if (input.olWorkIdHint) {
    const existing = [...mockWorks.values()].find((w) => w.olWorkId === input.olWorkIdHint);
    if (existing) return { workId: existing.id, olWorkId: existing.olWorkId, wikidataId: existing.wikidataId, isNew: false, source: 'ol_id' };
  }

  // fuzzy
  const matchKey = makeMatchKey(input.title, input.author);
  const fuzzy = mockWorks.get(matchKey);
  if (fuzzy) return { workId: fuzzy.id, olWorkId: fuzzy.olWorkId, wikidataId: fuzzy.wikidataId, isNew: false, source: 'match_key' };

  // criar
  const id = `mock-work-${mockWorkCounter++}`;
  const entry = { id, olWorkId: input.olWorkIdHint ?? null, wikidataId: null, matchKey };
  mockWorks.set(matchKey, entry);
  return { workId: id, olWorkId: entry.olWorkId, wikidataId: null, isNew: true, source: 'created' };
}

/** Ponto de entrada unificado. */
export async function resolveWorkAuto(input: WorkResolutionInput): Promise<WorkResolutionResult> {
  return MOCK_MODE ? resolveWorkMock(input) : resolveWork(input);
}
