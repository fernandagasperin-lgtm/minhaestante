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
}

export interface BooksProvider {
  search(query: string): Promise<BookSearchResult[]>;
  getByIsbn(isbn: string): Promise<BookSearchResult | null>;
}
