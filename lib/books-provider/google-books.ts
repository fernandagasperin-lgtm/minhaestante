import { normalizeIsbn } from './isbn';
import type { BookSearchResult, BooksProvider } from './types';

const BASE_URL = 'https://www.googleapis.com/books/v1/volumes';

interface GoogleVolume {
  id: string;
  volumeInfo: {
    title?: string;
    authors?: string[];
    publisher?: string;
    publishedDate?: string;
    description?: string;
    pageCount?: number;
    imageLinks?: { thumbnail?: string; smallThumbnail?: string };
    industryIdentifiers?: { type: string; identifier: string }[];
  };
}

function toResult(volume: GoogleVolume): BookSearchResult {
  const info = volume.volumeInfo;
  const isbn13 = info.industryIdentifiers?.find((i) => i.type === 'ISBN_13')?.identifier;
  const isbn10 = info.industryIdentifiers?.find((i) => i.type === 'ISBN_10')?.identifier;

  return {
    source: 'google_books',
    sourceId: volume.id,
    isbn: normalizeIsbn(isbn13 ?? isbn10 ?? null),
    title: info.title ?? 'Sem título',
    author: info.authors?.join(', ') ?? 'Autor desconhecido',
    publisher: info.publisher ?? null,
    publishedDate: info.publishedDate ?? null,
    coverUrl: info.imageLinks?.thumbnail?.replace('http://', 'https://') ?? null,
    pageCount: info.pageCount ?? null,
    description: info.description ?? null,
  };
}

export const googleBooksProvider: BooksProvider = {
  async search(query, lang) {
    // langRestrict filtra por idioma na API do Google Books
    const params = new URLSearchParams({ q: query, maxResults: '20' });
    if (lang) params.set('langRestrict', lang);
    const url = `${BASE_URL}?${params}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Google Books search failed: ${res.status}`);
    const json = await res.json();
    const items: GoogleVolume[] = json.items ?? [];
    return items.map(toResult);
  },

  async getByIsbn(isbn) {
    const url = `${BASE_URL}?q=isbn:${encodeURIComponent(isbn)}`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Google Books lookup failed: ${res.status}`);
    const json = await res.json();
    const items: GoogleVolume[] = json.items ?? [];
    return items.length > 0 ? toResult(items[0]) : null;
  },
};
