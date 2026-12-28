import { createClient } from '@supabase/supabase-js';

export const supabase = createClient(
  import.meta.env.VITE_SUPABASE_URL,
  import.meta.env.VITE_SUPABASE_ANON_KEY,
);

export type Status = 'read' | 'reading' | 'want';
export type Visibility = 'public' | 'friends' | 'private';

export type Person = {
  id: string; username: string; display_name: string; avatar_url: string | null;
  i_follow?: 'pending' | 'accepted' | null; follows_me?: 'pending' | 'accepted' | null;
};
export type Me = Person & {
  bio: string | null; visibility: Visibility; requests_from: 'followers' | 'mutual' | 'nobody'; language: string;
  is_admin: boolean; pending_requests: number; unread_messages: number; share_reading: boolean;
};
export type Profile = Person & {
  bio: string | null; visibility: Visibility; is_me: boolean; can_view: boolean; can_ask: boolean;
  following: number; followers: number;
  counts: { read: number; reading: number; want: number; owned: number } | null;
};
export type WorkCard = { id: string; title: string; authors: string; year: number | null; cover_url: string | null };
export type Edition = {
  id: string; title: string | null; isbn13: string | null; publisher: string | null;
  language: string | null; year: number | null; cover_url: string | null;
};
export type Entry = {
  work: WorkCard; status: Status | null; owned: boolean; finished_on: string | null;
  private: boolean; edition: Edition | null; updated_at: string; my_status?: Status | null;
  page_now: number; pages_total: number | null; unit: 'page' | 'percent'; started_on: string | null; favorite: boolean;
};
export type ReadingLog = { id: string; work: WorkCard | null; logged_on: string; page: number; pages: number; note: string | null };
export type Overview = {
  year: number; reading: Entry[]; days: { d: string; pages: number }[]; finished: Entry[]; logs: ReadingLog[] | null;
};
export type GoalKind = 'books' | 'pages' | 'days_week' | 'pages_day' | 'work';
export type Goal = {
  id: string; name: string; kind: GoalKind; target: number; value: number; work: WorkCard | null;
  starts_on: string; ends_on: string | null; visibility: Visibility;
};
export type CustomShelf = { id: string; name: string; visibility: Visibility; works: WorkCard[] };
export type ChallengeKind = 'books' | 'pages' | 'days' | 'work';
export type Challenge = {
  id: string; name: string; rules: string | null; kind: ChallengeKind; target: number; work: WorkCard | null;
  starts_on: string; ends_on: string; ranking: boolean; collective: boolean; is_owner: boolean; owner: Person; member: boolean; count: number; mine: number; total: number;
  code?: string; members?: (Person & { value: number })[];
};
export type ClubRow = { id: string; name: string; description: string | null; count: number; current: WorkCard | null };
export type Club = {
  id: string; name: string; description: string | null; code: string; visibility: 'private' | 'public'; role: 'admin' | 'member';
  members: (Person & { role: 'admin' | 'member'; progress: number | null })[];
  current: { read_id: string; work: WorkCard; started_on: string | null; mine: Entry | null;
    milestones: { id: string; label: string; until_page: number | null; due_on: string | null }[] } | null;
  candidates: { read_id: string; work: WorkCard; by: Person | null; votes: number; voted: boolean }[];
  history: { work: WorkCard; finished_on: string | null }[];
  posts: { id: string; person: Person; mine: boolean; body: string | null; spoiler_page: number | null; at: string; work: WorkCard | null; hidden: boolean }[];
  meetings: { id: string; title: string; starts_at: string; place: string | null }[];
};
export type Reaction = 'clap' | 'heart' | 'fire';
export type MuralItem = {
  id: string; person: Person; mine: boolean; at: string; counts: Partial<Record<Reaction, number>>; reacted: Reaction | null;
  comments: { id: string; person: Person; body: string; at: string; mine: boolean }[];
} & (
  | { type: 'log'; work: WorkCard | null; logged_on: string; pages: number; page: number; unit: 'page' | 'percent'; finished: boolean }
  | { type: 'post'; body: string }
);
export type GoalHistory = { goal: Goal; days: { d: string; pages: number }[]; books: { work: WorkCard; finished_on: string }[] };
export type ProfileExtras = {
  share_reading: boolean; read_year: number; favorites: WorkCard[];
  challenges: { id: string; name: string; member: boolean }[]; clubs: { id: string; name: string; member: boolean }[];
};
export type Friend = Person & { status: Status | null; owned: boolean; finished_on: string | null; can_ask: boolean };
export type WorkPage = {
  work: WorkCard & { ol_work_key: string | null; original_title: string; editable: boolean | null };
  editions: Edition[]; mine: Entry | null; friends: Friend[];
};
export type CatalogHit = WorkCard & { friends: number; my_status: Status | null };
export type FeedItem = {
  person: Person; work: WorkCard; status: Status | null; owned: boolean;
  finished_on: string | null; at: string; my_status: Status | null;
};
export type ConversationRow = {
  id: string; work: WorkCard; person: Person; i_asked: boolean; last_at: string; last_body: string | null; unread: number;
};
export type Thread = {
  id: string; work: WorkCard; person: Person;
  messages: { id: string; mine: boolean; body: string; at: string }[];
};
export type Patch = {
  status?: Status | null; owned?: boolean; finished_on?: string | null; private?: boolean; edition_id?: string | null;
};

// Livro vindo de fora do catálogo (busca externa, CSV, digitação) ou já catalogado (work_id).
export type BookInput = {
  work_id?: string;
  title: string; authors: string; year?: number | null; cover_url?: string | null;
  ol_work_key?: string | null; isbn13?: string | null; ol_edition_key?: string | null;
  google_volume_id?: string | null; edition_title?: string | null; publisher?: string | null;
  language?: string | null; edition_year?: number | null; edition_cover_url?: string | null;
  source?: 'Open Library' | 'Google Books' | 'BrasilAPI' | 'manual';
  source_url?: string;
};

const MESSAGES: Record<string, string> = {
  not_authenticated: 'Sua sessão expirou. Entre de novo.',
  username_taken: 'Esse nome de usuário já está em uso.',
  invalid_profile: 'Confira os dados: o nome de usuário aceita de 3 a 24 letras minúsculas, números, ponto e sublinhado.',
  user_not_found: 'Pessoa não encontrada.',
  work_not_found: 'Livro não encontrado.',
  title_required: 'O livro precisa de um título.',
  finished_in_future: 'A data de conclusão não pode estar no futuro.',
  not_allowed: 'Essa pessoa não está recebendo pedidos no momento.',
  not_yours: 'Você não pode fazer isso aqui.',
  admin_only: 'Apenas administradores.',
  not_in_library: 'Adicione o livro à sua biblioteca primeiro.',
  invalid_page: 'Confira a página informada.',
  invalid_goal: 'Confira a quantidade e as datas.',
  name_required: 'Escreva um nome.',
  too_many: 'Limite atingido.',
  not_found: 'Não encontramos. O link pode ter expirado ou você não participa.',
};

export async function rpc<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) {
    const key = Object.keys(MESSAGES).find((k) => error.message.includes(k));
    throw new Error(key ? MESSAGES[key] : 'Não foi possível concluir. Tente de novo.');
  }
  return data as T;
}

export const STATUS_LABEL: Record<Status, string> = { read: 'Já li', reading: 'Estou lendo', want: 'Quero ler' };
export const STATUS_VERB: Record<Status, string> = { read: 'leu', reading: 'está lendo', want: 'quer ler' };

export function bookForApi(b: BookInput) {
  const { source, source_url, ...rest } = b;
  return rest;
}
