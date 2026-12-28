// Leitura de CSV e mapeamento de colunas para importação de bibliotecas.
// Reconhece sozinho a exportação do Goodreads; para qualquer outro arquivo
// (inclusive planilhas montadas a partir do Skoob, que não tem exportação oficial),
// adivinha as colunas pelos nomes e deixa a pessoa corrigir.

import type { Status } from './api';
import { cleanIsbn } from './books';

export function parseCsv(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, '');
  const firstLine = src.slice(0, src.indexOf('\n') === -1 ? src.length : src.indexOf('\n'));
  const sep = [',', ';', '\t'].sort((a, b) => firstLine.split(b).length - firstLine.split(a).length)[0];
  const rows: string[][] = [];
  let row: string[] = [], cell = '', quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === sep) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some((x) => x.trim() !== '')) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x.trim() !== '')) rows.push(row);
  return rows;
}

export type Field = 'title' | 'authors' | 'isbn' | 'status' | 'finished_on' | 'owned';
export const FIELD_LABEL: Record<Field, string> = {
  title: 'Título', authors: 'Autor', isbn: 'ISBN', status: 'Situação de leitura',
  finished_on: 'Data de conclusão', owned: 'Tenho o livro',
};
export type Mapping = Record<Field, number>; // índice da coluna, ou -1

const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

const HINTS: Record<Field, string[]> = {
  title: ['title', 'titulo', 'livro', 'nome', 'obra'],
  authors: ['author', 'autor', 'autores', 'autoria'],
  isbn: ['isbn13', 'isbn 13', 'isbn', 'ean'],
  status: ['exclusive shelf', 'status', 'situacao', 'estante', 'shelf', 'bookshelves', 'tipo'],
  finished_on: ['date read', 'data de leitura', 'data leitura', 'lido em', 'data de conclusao', 'termino', 'data'],
  owned: ['owned copies', 'owned', 'tenho', 'possuo', 'posse'],
};

export function guessMapping(header: string[]): Mapping {
  const h = header.map(norm);
  const find = (field: Field) => {
    for (const hint of HINTS[field]) {
      const exact = h.indexOf(hint);
      if (exact !== -1) return exact;
    }
    for (const hint of HINTS[field]) {
      const partial = h.findIndex((x) => x.includes(hint));
      if (partial !== -1) return partial;
    }
    return -1;
  };
  return { title: find('title'), authors: find('authors'), isbn: find('isbn'), status: find('status'), finished_on: find('finished_on'), owned: find('owned') };
}

export const isGoodreads = (header: string[]) =>
  header.includes('Exclusive Shelf') && header.includes('Book Id');

export function parseStatus(raw: string): Status | null {
  const s = norm(raw);
  if (!s) return null;
  if (/(currently|lendo|reading|em andamento)/.test(s)) return 'reading';
  if (/(to-read|to read|quero|want|desejo|vou ler|pretendo)/.test(s)) return 'want';
  if (/(read|lido|lidos|li$|ja li|concluido|terminei)/.test(s)) return 'read';
  return null;
}

export function parseDate(raw: string): string | null {
  const s = raw.trim();
  let m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
  if (!m) {
    const br = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/);
    if (br) m = [br[0], br[3], br[2], br[1]] as RegExpMatchArray;
  }
  if (!m) return null;
  const iso = `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  const d = new Date(iso + 'T00:00:00Z');
  return isNaN(d.getTime()) || d.getTime() > Date.now() ? null : iso;
}

const parseOwned = (raw: string) => /^(1|[2-9]\d*|sim|s|yes|y|true|x)$/.test(norm(raw));

export type ImportRow = {
  title: string; authors: string; isbn: string | null;
  status: Status | null; finished_on: string | null; owned: boolean;
};

export function toRows(data: string[][], map: Mapping, header: string[] = []): ImportRow[] {
  const get = (r: string[], i: number) => (i >= 0 ? (r[i] ?? '').trim() : '');
  // Outras colunas de ISBN (o Goodreads traz ISBN e ISBN13, e às vezes só uma está preenchida).
  const isbnCols = [map.isbn, ...header.map((h, i) => (/isbn|ean/i.test(h) ? i : -1))].filter((i) => i >= 0);
  return data
    .map((r) => {
      // O Goodreads escreve ISBN como ="9788535914849" para o Excel não estragar.
      const isbn = isbnCols.map((i) => cleanIsbn(get(r, i).replace(/^="?|"$/g, ''))).find(Boolean) ?? null;
      const status = parseStatus(get(r, map.status));
      return {
        title: get(r, map.title), authors: get(r, map.authors), isbn, status,
        finished_on: status === 'read' ? parseDate(get(r, map.finished_on)) : null,
        owned: parseOwned(get(r, map.owned)),
      };
    })
    .filter((r) => r.title || r.isbn);
}
