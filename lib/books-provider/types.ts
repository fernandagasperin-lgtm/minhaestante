export interface BookSearchResult {
  source: 'google_books' | 'open_library';
  sourceId: string;
  isbn: string | null;
  title: string;
  author: string;
  publisher: string | null;
  publishedDate: string | null;
  coverUrl: string | null;
  pageCount: number | null;
  description: string | null;
  // ol_work_id já conhecido (ex: resultado direto da OL Search) — evita um round-trip extra
  olWorkIdHint?: string | null;
}

export interface BooksProvider {
  search(query: string, lang?: string): Promise<BookSearchResult[]>;
  getByIsbn(isbn: string): Promise<BookSearchResult | null>;
}
