import { normalizeIsbn } from './isbn';
import type { BookSearchResult, BooksProvider } from './types';

const SEARCH_URL = 'https://openlibrary.org/search.json';
const ISBN_URL = 'https://openlibrary.org/isbn';
const COVER_URL = 'https://covers.openlibrary.org/b/id';

interface OpenLibraryDoc {
  key: string;          // "/works/OL12345W" nos resultados de busca
  title?: string;
  author_name?: string[];
  first_publish_year?: number;
  publisher?: string[];
  isbn?: string[];
  cover_i?: number;
  number_of_pages_median?: number;
}

function pickIsbn(candidates: string[] | undefined): string | null {
  if (!candidates || candidates.length === 0) return null;
  const isbn13 = candidates.find((i) => i.replace(/[^0-9Xx]/g, '').length === 13);
  return isbn13 ?? candidates[0];
}

function toResult(doc: OpenLibraryDoc): BookSearchResult {
  // doc.key nos resultados de busca é sempre "/works/OL12345W"
  const olWorkId = doc.key?.startsWith('/works/') ? doc.key.replace('/works/', '') : null;
  return {
    source: 'open_library',
    sourceId: doc.key,
    isbn: normalizeIsbn(pickIsbn(doc.isbn)),
    title: doc.title ?? 'Sem título',
    author: doc.author_name?.join(', ') ?? 'Autor desconhecido',
    publisher: doc.publisher?.[0] ?? null,
    publishedDate: doc.first_publish_year ? String(doc.first_publish_year) : null,
    coverUrl: doc.cover_i ? `${COVER_URL}/${doc.cover_i}-M.jpg` : null,
    pageCount: doc.number_of_pages_median ?? null,
    description: null,
    olWorkIdHint: olWorkId,
  };
}

export const openLibraryProvider: BooksProvider = {
  async search(query) {
    const url = `${SEARCH_URL}?q=${encodeURIComponent(query)}&limit=20`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Open Library search failed: ${res.status}`);
    const json = await res.json();
    const docs: OpenLibraryDoc[] = json.docs ?? [];
    return docs.map(toResult);
  },

  async getByIsbn(isbn) {
    const res = await fetch(`${ISBN_URL}/${encodeURIComponent(isbn)}.json`);
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`Open Library lookup failed: ${res.status}`);
    const json = await res.json();
    return {
      source: 'open_library',
      sourceId: json.key,
      isbn: normalizeIsbn(isbn),
      title: json.title ?? 'Sem título',
      author: 'Autor desconhecido',
      publisher: json.publishers?.[0] ?? null,
      publishedDate: json.publish_date ?? null,
      coverUrl: json.covers?.[0] ? `${COVER_URL}/${json.covers[0]}-M.jpg` : null,
      pageCount: json.number_of_pages ?? null,
      description: null,
    };
  },
};
