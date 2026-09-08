/**
 * Motor de resolução de obras (Work Resolver)
 *
 * Problema: um mesmo livro existe em dezenas de edições (idiomas, editoras, datas).
 * A Open Library modela isso como Works → Editions. Usamos o ol_work_id como
 * âncora canônica. Sem ISBN, caímos em fuzzy matching por título + autor.
 *
 * Hierarquia de resolução:
 *   1. ISBN  → Open Library /isbn/{isbn}.json → extrai works[0] (ol_work_id)
 *   2. ol_work_id encontrado → SELECT works WHERE ol_work_id = ?
 *   3. Sem ISBN ou OL não conhece → fuzzy match_key = normalize(title)::normalize(author)
 *   4. Nada encontrado → cria novo Work
 */

import { supabase } from './supabase';
import { MOCK_MODE } from './supabase';

// ---------- Normalização de texto ----------

/**
 * Remove acentos, converte para minúsculas, elimina pontuação e artigos
 * comuns (pt, en, es, fr, it) para gerar uma chave comparável.
 */
export function normalizeText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')   // remove diacríticos
    .toLowerCase()
    .replace(/[^\w\s]/g, ' ')          // pontuação → espaço
    .replace(/\b(o|a|os|as|um|uma|uns|umas|the|a|an|el|la|los|las|le|les|il|lo|gli|le|de|do|da|dos|das)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Extrai o sobrenome do autor para comparação fuzzy.
 * "J.R.R. Tolkien" → "tolkien"
 * "Gabriel García Márquez" → "marquez"
 */
export function normalizeAuthor(author: string): string {
  const parts = normalizeText(author).split(' ').filter(Boolean);
  return parts[parts.length - 1] ?? normalizeText(author);
}

/**
 * Gera a match_key canônica: "titulo_normalizado::sobrenome_normalizado"
 * Usada como fallback quando não há ISBN.
 */
export function makeMatchKey(title: string, author: string): string {
  return `${normalizeText(title)}::${normalizeAuthor(author)}`;
}

// ---------- Open Library ----------

interface OLIsbnResponse {
  key: string;                        // "/books/OL123M"
  works?: Array<{ key: string }>;     // [{ key: "/works/OL12345W" }]
  title?: string;
  authors?: Array<{ key: string }>;
  publishers?: string[];
  publish_date?: string;
  number_of_pages?: number;
  covers?: number[];
  languages?: Array<{ key: string }>; // [{ key: "/languages/por" }]
}

interface OLWorkResponse {
  key: string;             // "/works/OL12345W"
  title?: string;
  description?: string | { value: string };
  first_publish_year?: number;
  covers?: number[];
  authors?: Array<{ author: { key: string }; type: { key: string } }>;
}

function extractOLWorkId(key: string): string {
  // "/works/OL12345W" → "OL12345W"
  return key.replace('/works/', '');
}

function extractLanguage(languages?: Array<{ key: string }>): string | null {
  if (!languages || languages.length === 0) return null;
  // "/languages/por" → "pt", "/languages/eng" → "en"
  const map: Record<string, string> = {
    por: 'pt', eng: 'en', spa: 'es', fra: 'fr', ita: 'it',
    deu: 'de', jpn: 'ja', zho: 'zh', ara: 'ar', rus: 'ru',
  };
  const code = languages[0].key.replace('/languages/', '');
  return map[code] ?? code.slice(0, 2);
}

function extractOLDescription(desc?: string | { value: string }): string | null {
  if (!desc) return null;
  return typeof desc === 'string' ? desc : desc.value;
}

/**
 * Busca dados de uma edição na Open Library pelo ISBN.
 * Retorna o ol_work_id (ex: "OL12345W") e metadados da edição.
 */
export async function fetchOLByIsbn(isbn: string): Promise<{
  olEditionId: string;
  olWorkId: string | null;
  language: string | null;
  pageCount: number | null;
  coverUrl: string | null;
  publishedDate: string | null;
} | null> {
  try {
    const res = await fetch(
      `https://openlibrary.org/isbn/${encodeURIComponent(isbn)}.json`,
      { headers: { 'User-Agent': 'Estante-App/1.0 (fernanda.gasperin@gmail.com)' } }
    );
    if (res.status === 404) return null;
    if (!res.ok) return null;
    const data: OLIsbnResponse = await res.json();

    const workKey = data.works?.[0]?.key ?? null;
    const olEditionId = data.key.replace('/books/', '');
    const language = extractLanguage(data.languages ?? undefined);
    const coverUrl = data.covers?.[0]
      ? `https://covers.openlibrary.org/b/id/${data.covers[0]}-L.jpg`
      : null;

    return {
      olEditionId,
      olWorkId: workKey ? extractOLWorkId(workKey) : null,
      language,
      pageCount: data.number_of_pages ?? null,
      coverUrl,
      publishedDate: data.publish_date ?? null,
    };
  } catch {
    return null;
  }
}

/**
 * Busca metadados canônicos de uma obra na Open Library pelo Work ID.
 */
export async function fetchOLWork(olWorkId: string): Promise<{
  title: string | null;
  description: string | null;
  firstPublishedYear: number | null;
  coverUrl: string | null;
} | null> {
  try {
    const res = await fetch(
      `https://openlibrary.org/works/${olWorkId}.json`,
      { headers: { 'User-Agent': 'Estante-App/1.0 (fernanda.gasperin@gmail.com)' } }
    );
    if (!res.ok) return null;
    const data: OLWorkResponse = await res.json();
    const coverUrl = data.covers?.[0]
      ? `https://covers.openlibrary.org/b/id/${data.covers[0]}-L.jpg`
      : null;
    return {
      title: data.title ?? null,
      description: extractOLDescription(data.description ?? undefined),
      firstPublishedYear: data.first_publish_year ?? null,
      coverUrl,
    };
  } catch {
    return null;
  }
}

// ---------- Resolução de Work no banco ----------

export interface WorkResolutionInput {
  title: string;
  author: string;
  isbn?: string | null;
  description?: string | null;
  olWorkIdHint?: string | null;   // se o chamador já sabe o OL work id
  googleBooksId?: string | null;
}

export interface WorkResolutionResult {
  workId: string;                  // UUID do work no Supabase
  olWorkId: string | null;         // "OL12345W" ou null
  isNew: boolean;                  // true se acabou de ser criado
  source: 'ol_id' | 'match_key' | 'created';
}

/**
 * Encontra ou cria um Work no banco, usando a hierarquia de resolução.
 * Roda no modo real (Supabase). Mock usa resolveWorkMock().
 */
export async function resolveWork(input: WorkResolutionInput): Promise<WorkResolutionResult> {
  // --- Passo 1: hint de ol_work_id vindo do chamador ---
  let olWorkId = input.olWorkIdHint ?? null;

  // --- Passo 2: se há ISBN, buscar OL para obter work id ---
  if (!olWorkId && input.isbn) {
    const olData = await fetchOLByIsbn(input.isbn);
    olWorkId = olData?.olWorkId ?? null;
  }

  // --- Passo 3: buscar por ol_work_id no banco ---
  if (olWorkId) {
    const { data: existing } = await supabase
      .from('works')
      .select('id, ol_work_id')
      .eq('ol_work_id', olWorkId)
      .maybeSingle();
    if (existing) {
      return { workId: existing.id, olWorkId, isNew: false, source: 'ol_id' };
    }
  }

  // --- Passo 4: buscar por match_key (fuzzy) ---
  const matchKey = makeMatchKey(input.title, input.author);
  const { data: fuzzyMatch } = await supabase
    .from('works')
    .select('id, ol_work_id')
    .eq('match_key', matchKey)
    .maybeSingle();
  if (fuzzyMatch) {
    // Aproveitar para enriquecer o work com ol_work_id se ainda não tinha
    if (olWorkId && !fuzzyMatch.ol_work_id) {
      await supabase.from('works').update({ ol_work_id: olWorkId }).eq('id', fuzzyMatch.id);
    }
    return { workId: fuzzyMatch.id, olWorkId: fuzzyMatch.ol_work_id ?? olWorkId, isNew: false, source: 'match_key' };
  }

  // --- Passo 5: buscar metadados canônicos da OL se temos work id ---
  let olMeta: { title: string | null; description: string | null; firstPublishedYear: number | null; coverUrl: string | null } | null = null;
  if (olWorkId) {
    olMeta = await fetchOLWork(olWorkId);
  }

  // --- Passo 6: criar novo Work ---
  const { data: newWork, error } = await supabase
    .from('works')
    .insert({
      title: olMeta?.title ?? input.title,
      primary_author: input.author,
      description: olMeta?.description ?? input.description ?? null,
      ol_work_id: olWorkId,
      match_key: matchKey,
      ol_description: olMeta?.description ?? null,
      first_published_year: olMeta?.firstPublishedYear ?? null,
      cover_url: olMeta?.coverUrl ?? null,
    })
    .select('id')
    .single();
  if (error) throw error;

  return { workId: newWork.id, olWorkId, isNew: true, source: 'created' };
}

// ---------- Mock ----------

const mockWorks: Map<string, { id: string; olWorkId: string | null; matchKey: string }> = new Map();
let mockWorkCounter = 1;

export async function resolveWorkMock(input: WorkResolutionInput): Promise<WorkResolutionResult> {
  await new Promise((r) => setTimeout(r, 50));

  // Se tem ol_work_id hint, usar como chave primária
  if (input.olWorkIdHint) {
    const existing = [...mockWorks.values()].find((w) => w.olWorkId === input.olWorkIdHint);
    if (existing) return { workId: existing.id, olWorkId: existing.olWorkId, isNew: false, source: 'ol_id' };
  }

  // Fuzzy match
  const matchKey = makeMatchKey(input.title, input.author);
  const fuzzy = mockWorks.get(matchKey);
  if (fuzzy) return { workId: fuzzy.id, olWorkId: fuzzy.olWorkId, isNew: false, source: 'match_key' };

  // Criar novo
  const id = `mock-work-${mockWorkCounter++}`;
  const entry = { id, olWorkId: input.olWorkIdHint ?? null, matchKey };
  mockWorks.set(matchKey, entry);
  return { workId: id, olWorkId: entry.olWorkId, isNew: true, source: 'created' };
}

/**
 * Ponto de entrada unificado — delega para mock ou real conforme MOCK_MODE.
 */
export async function resolveWorkAuto(input: WorkResolutionInput): Promise<WorkResolutionResult> {
  return MOCK_MODE ? resolveWorkMock(input) : resolveWork(input);
}
