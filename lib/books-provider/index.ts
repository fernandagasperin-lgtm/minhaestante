import { googleBooksProvider } from './google-books';
import { openLibraryProvider } from './open-library';
import type { BookSearchResult } from './types';

export type { BookSearchResult } from './types';

/**
 * Retorna o código ISO 639-1 do idioma do dispositivo ("pt", "en", "es"…).
 * Usa Intl nativo — sem dependências externas.
 */
function getDeviceLang(): string {
  try {
    // React Native expõe navigator.language; no browser e no Node também funciona
    const raw =
      (typeof navigator !== 'undefined' && navigator.language) ||
      Intl.DateTimeFormat().resolvedOptions().locale;
    return raw.split(/[-_]/)[0].toLowerCase(); // "pt-BR" → "pt"
  } catch {
    return 'pt'; // fallback seguro para o contexto do app
  }
}

/**
 * Busca livros priorizando o idioma do dispositivo.
 *
 * Estratégia:
 *   Google Books: langRestrict=<lang> para resultados nativos no idioma
 *   Open Library (fallback): busca com 40 resultados e reordena por idioma
 *
 * Idiomas diferentes do preferido NÃO são suprimidos — apenas aparecem depois.
 * O usuário ainda pode encontrar a edição italiana de Elena Ferrante,
 * mas a edição em PT vem primeiro.
 */
export async function searchBooks(query: string, lang?: string): Promise<BookSearchResult[]> {
  if (!query.trim()) return [];
  const preferredLang = lang ?? getDeviceLang();

  try {
    const results = await googleBooksProvider.search(query, preferredLang);
    if (results.length > 0) return results;
  } catch {
    // segue para o fallback
  }

  try {
    return await openLibraryProvider.search(query, preferredLang);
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
