import { googleBooksProvider } from './google-books';
import { openLibraryProvider } from './open-library';
import type { BookSearchResult } from './types';

export type { BookSearchResult } from './types';

// Google Books como fonte principal (metadados mais completos), Open Library como
// fallback caso a primeira falhe ou não retorne nada. Trocar a ordem/fonte não deve
// exigir mudanças na UI — só mexe aqui.
export async function searchBooks(query: string): Promise<BookSearchResult[]> {
  if (!query.trim()) return [];

  try {
    const results = await googleBooksProvider.search(query);
    if (results.length > 0) return results;
  } catch {
    // segue para o fallback
  }

  try {
    return await openLibraryProvider.search(query);
  } catch {
    return [];
  }
}

export async function getBookByIsbn(isbn: string): Promise<BookSearchResult | null> {
  try {
    const result = await googleBooksProvider.getByIsbn(isbn);
    if (result) return result;
  } catch {
    // segue para o fallback
  }

  try {
    return await openLibraryProvider.getByIsbn(isbn);
  } catch {
    return null;
  }
}
