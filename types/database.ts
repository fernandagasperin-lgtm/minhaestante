export type LibraryStatus = 'want_to_read' | 'reading' | 'read';
export type Ownership = 'owned' | 'borrowed' | 'loaned' | 'not_owned';
export type Opinion = 'loved' | 'liked' | 'ok' | 'disliked';
export type Visibility = 'private' | 'friends' | 'public';

export interface Profile {
  id: string;
  username: string;
  display_name: string;
  avatar_url: string | null;
  library_privacy: Visibility;
  history_privacy: Visibility;
  loan_availability_privacy: Visibility;
  created_at: string;
}

export interface Work {
  id: string;
  title: string;
  primary_author: string;
  description: string | null;
  ol_work_id: string | null;       // "OL12345W" — âncora canônica Open Library
  wikidata_id: string | null;      // "Q480" — segunda âncora (Wikidata)
  match_key: string | null;        // "titulo_normalizado::sobrenome" — fallback fuzzy
  ol_description: string | null;
  first_published_year: number | null;
  cover_url: string | null;
  created_at: string;
}

export interface Edition {
  id: string;
  work_id: string;
  isbn: string | null;
  title: string;
  author: string;
  publisher: string | null;
  published_date: string | null;
  cover_url: string | null;
  page_count: number | null;
  language: string | null;         // "pt", "en", "it", "fr", …
  source: 'google_books' | 'open_library' | 'manual';
  source_id: string | null;
  ol_edition_id: string | null;    // "OL123M"
  google_books_id: string | null;  // "zyTCAlFPjgYC"
  created_at: string;
}

export interface Shelf {
  id: string;
  user_id: string;
  name: string;
  icon: string;
  created_at: string;
}

export interface UserBook {
  id: string;
  user_id: string;
  edition_id: string;
  status: LibraryStatus;
  ownership: Ownership;
  current_page: number;
  started_at: string | null;
  finished_at: string | null;
  last_read_at: string | null;
  created_at: string;
  // estante
  shelf_id: string | null;
  shelf?: Shelf;
  // lista de desejos
  wish_priority: 1 | 2 | 3 | null;
  buy_url: string | null;
  // empréstimos
  loan_to: string | null;
  loan_due_date: string | null;
  loan_returned_at: string | null;
  edition?: Edition;
}

export interface ReadingProgressEntry {
  id: string;
  user_id: string;
  user_book_id: string;
  previous_page: number;
  new_page: number;
  pages_read: number;
  source: 'manual' | 'session' | 'log_only';
  created_at: string;
}

export interface ReadingSession {
  id: string;
  user_id: string;
  user_book_id: string;
  started_at: string;
  ended_at: string | null;
  start_page: number | null;
  end_page: number | null;
  created_at: string;
}

export interface Friendship {
  id: string;
  user_id_a: string;
  user_id_b: string;
  status: 'pending' | 'accepted';
  requested_by: string;
  created_at: string;
}

export interface FriendProfile {
  id: string;
  username: string;
  display_name: string;
  avatar_url: string | null;
  friendship_id: string;
  status: 'pending' | 'accepted';
  requested_by: string;
}

export interface RankingEntry {
  user_id: string;
  username: string;
  display_name: string;
  avatar_url: string | null;
  pages_read: number;
  days_read: number;
}

export interface Review {
  id: string;
  user_id: string;
  user_book_id: string;
  opinion: Opinion;
  note: string | null;
  visibility: Visibility;
  created_at: string;
}
