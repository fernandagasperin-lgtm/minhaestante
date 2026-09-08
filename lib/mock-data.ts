import type { Shelf, UserBook } from '@/types/database';

export const MOCK_USER_ID = 'mock-user-00000000';

export const MOCK_SHELVES: Shelf[] = [
  { id: 'shelf-001', user_id: MOCK_USER_ID, name: 'Minha biblioteca', icon: '📚', created_at: '2024-01-01T00:00:00.000Z' },
  { id: 'shelf-002', user_id: MOCK_USER_ID, name: 'Digital', icon: '📱', created_at: '2024-01-02T00:00:00.000Z' },
];

export const MOCK_SESSION = {
  access_token: 'mock-token',
  refresh_token: 'mock-refresh',
  expires_in: 3600,
  expires_at: Date.now() / 1000 + 3600,
  token_type: 'bearer',
  user: {
    id: MOCK_USER_ID,
    email: 'leitora@estante.app',
    created_at: '2024-01-01T00:00:00.000Z',
    app_metadata: {},
    user_metadata: { name: 'Fernanda' },
    aud: 'authenticated',
    role: 'authenticated',
  },
} as any;

export const MOCK_EDITIONS = {
  rose: {
    id: 'ed-001',
    work_id: 'wk-001',
    isbn: '9788535914849',
    title: 'O Nome da Rosa',
    author: 'Umberto Eco',
    publisher: 'Record',
    published_date: '1980',
    cover_url: 'https://books.google.com/books/content?id=_DmIMkNKkCMC&printsec=frontcover&img=1&zoom=1',
    page_count: 574,
    source: 'open_library' as const,
    source_id: 'OL82174W',
    language: 'pt',
    ol_edition_id: 'OL82174W',
    google_books_id: null,
    created_at: '2024-01-01T00:00:00.000Z',
  },
  klara: {
    id: 'ed-002',
    work_id: 'wk-002',
    isbn: '9788535935370',
    title: 'Klara e o Sol',
    author: 'Kazuo Ishiguro',
    publisher: 'Companhia das Letras',
    published_date: '2021',
    cover_url: 'https://books.google.com/books/content?id=vPv0DwAAQBAJ&printsec=frontcover&img=1&zoom=1',
    page_count: 320,
    source: 'open_library' as const,
    source_id: 'OL21259649W',
    language: 'pt',
    ol_edition_id: 'OL21259649W',
    google_books_id: null,
    created_at: '2024-01-01T00:00:00.000Z',
  },
  secret: {
    id: 'ed-003',
    work_id: 'wk-003',
    isbn: '9788535919448',
    title: 'A História Secreta',
    author: 'Donna Tartt',
    publisher: 'Record',
    published_date: '1992',
    cover_url: 'https://books.google.com/books/content?id=OaGSAAAAMAAJ&printsec=frontcover&img=1&zoom=1',
    page_count: 608,
    source: 'open_library' as const,
    source_id: 'OL40258W',
    language: 'pt',
    ol_edition_id: 'OL40258W',
    google_books_id: null,
    created_at: '2024-01-01T00:00:00.000Z',
  },
  tomorrow: {
    id: 'ed-004',
    work_id: 'wk-004',
    isbn: null,
    title: 'Tomorrow, and Tomorrow, and Tomorrow',
    author: 'Gabrielle Zevin',
    publisher: 'Knopf',
    published_date: '2022',
    cover_url: 'https://books.google.com/books/content?id=3dL-EAAAQBAJ&printsec=frontcover&img=1&zoom=1',
    page_count: 401,
    source: 'open_library' as const,
    source_id: 'OL37069497W',
    language: 'en',
    ol_edition_id: 'OL37069497W',
    google_books_id: null,
    created_at: '2024-01-01T00:00:00.000Z',
  },
};

const now = new Date();
const yesterday = new Date(now);
yesterday.setDate(now.getDate() - 1);
const twoDaysAgo = new Date(now);
twoDaysAgo.setDate(now.getDate() - 2);

export const MOCK_USER_BOOKS: UserBook[] = [
  {
    id: 'ub-001',
    user_id: MOCK_USER_ID,
    edition_id: 'ed-001',
    status: 'reading',
    ownership: 'owned',
    current_page: 214,
    started_at: '2024-06-01T00:00:00.000Z',
    finished_at: null,
    last_read_at: now.toISOString(),
    created_at: '2024-06-01T00:00:00.000Z',
    shelf_id: 'shelf-001',
    shelf: { id: 'shelf-001', user_id: MOCK_USER_ID, name: 'Minha biblioteca', icon: '📚', created_at: '2024-01-01T00:00:00.000Z' },
    wish_priority: null,
    buy_url: null,
    loan_to: null,
    loan_due_date: null,
    loan_returned_at: null,
    edition: MOCK_EDITIONS.rose,
  },
  {
    id: 'ub-002',
    user_id: MOCK_USER_ID,
    edition_id: 'ed-002',
    status: 'reading',
    ownership: 'owned',
    current_page: 87,
    started_at: '2024-05-15T00:00:00.000Z',
    finished_at: null,
    last_read_at: yesterday.toISOString(),
    created_at: '2024-05-15T00:00:00.000Z',
    shelf_id: 'shelf-002',
    shelf: { id: 'shelf-002', user_id: MOCK_USER_ID, name: 'Digital', icon: '📱', created_at: '2024-01-02T00:00:00.000Z' },
    wish_priority: null,
    buy_url: null,
    loan_to: null,
    loan_due_date: null,
    loan_returned_at: null,
    edition: MOCK_EDITIONS.klara,
  },
  {
    id: 'ub-003',
    user_id: MOCK_USER_ID,
    edition_id: 'ed-003',
    status: 'want_to_read',
    ownership: 'owned',
    current_page: 0,
    started_at: null,
    finished_at: null,
    last_read_at: null,
    created_at: '2024-07-01T00:00:00.000Z',
    shelf_id: 'shelf-001',
    shelf: { id: 'shelf-001', user_id: MOCK_USER_ID, name: 'Minha biblioteca', icon: '📚', created_at: '2024-01-01T00:00:00.000Z' },
    wish_priority: 1,
    buy_url: 'https://www.livrariacultura.com.br',
    loan_to: null,
    loan_due_date: null,
    loan_returned_at: null,
    edition: MOCK_EDITIONS.secret,
  },
  {
    id: 'ub-004',
    user_id: MOCK_USER_ID,
    edition_id: 'ed-004',
    status: 'read',
    ownership: 'loaned',
    current_page: 401,
    started_at: '2024-03-01T00:00:00.000Z',
    finished_at: '2024-04-10T00:00:00.000Z',
    last_read_at: '2024-04-10T00:00:00.000Z',
    created_at: '2024-03-01T00:00:00.000Z',
    shelf_id: 'shelf-001',
    shelf: { id: 'shelf-001', user_id: MOCK_USER_ID, name: 'Minha biblioteca', icon: '📚', created_at: '2024-01-01T00:00:00.000Z' },
    wish_priority: null,
    buy_url: null,
    loan_to: 'Carla Mendes',
    loan_due_date: '2026-10-01',
    loan_returned_at: null,
    edition: MOCK_EDITIONS.tomorrow,
  },
];

const todayStr = now.toISOString().slice(0, 10);
const yStr = yesterday.toISOString().slice(0, 10);
const td2Str = twoDaysAgo.toISOString().slice(0, 10);

// Mon–today filled
const week = new Date(now);
const dow = week.getDay();
const mondayOff = dow === 0 ? -6 : 1 - dow;
const readDays: string[] = [];
for (let i = 0; i <= Math.abs(mondayOff) + (dow === 0 ? 0 : dow - 1) - 1; i++) {
  const d = new Date(now);
  d.setDate(now.getDate() + mondayOff + i);
  readDays.push(d.toISOString().slice(0, 10));
}
// Always make sure today and yesterday are in
if (!readDays.includes(todayStr)) readDays.push(todayStr);
if (!readDays.includes(yStr)) readDays.push(yStr);
if (!readDays.includes(td2Str)) readDays.push(td2Str);

export const MOCK_READING_DAYS: string[] = readDays;

export const MOCK_FRIENDS = [
  {
    id: 'user-friend-01',
    username: 'carla_livros',
    display_name: 'Carla Mendes',
    avatar_url: null,
    friendship_id: 'fs-001',
    status: 'accepted' as const,
    requested_by: 'user-friend-01',
  },
  {
    id: 'user-friend-02',
    username: 'pedro_leitor',
    display_name: 'Pedro Alves',
    avatar_url: null,
    friendship_id: 'fs-002',
    status: 'accepted' as const,
    requested_by: MOCK_USER_ID,
  },
  {
    id: 'user-friend-03',
    username: 'julia_reads',
    display_name: 'Julia Costa',
    avatar_url: null,
    friendship_id: 'fs-003',
    status: 'pending' as const,
    requested_by: 'user-friend-03',
  },
];

export const MOCK_FRIENDS_READING = [
  {
    id: 'ub-friend-01',
    user_id: 'user-friend-01',
    edition_id: 'ed-003',
    status: 'reading' as const,
    ownership: 'owned' as const,
    current_page: 120,
    started_at: '2024-08-01T00:00:00.000Z',
    finished_at: null,
    last_read_at: new Date().toISOString(),
    created_at: '2024-08-01T00:00:00.000Z',
    edition: {
      ...MOCK_EDITIONS.secret,
    },
    profile: {
      id: 'user-friend-01',
      username: 'carla_livros',
      display_name: 'Carla Mendes',
      avatar_url: null,
    },
  },
  {
    id: 'ub-friend-02',
    user_id: 'user-friend-02',
    edition_id: 'ed-002',
    status: 'reading' as const,
    ownership: 'owned' as const,
    current_page: 200,
    started_at: '2024-08-05T00:00:00.000Z',
    finished_at: null,
    last_read_at: yesterday.toISOString(),
    created_at: '2024-08-05T00:00:00.000Z',
    edition: {
      ...MOCK_EDITIONS.klara,
    },
    profile: {
      id: 'user-friend-02',
      username: 'pedro_leitor',
      display_name: 'Pedro Alves',
      avatar_url: null,
    },
  },
];

export const MOCK_RANKING_WEEK = [
  { user_id: MOCK_USER_ID,       username: 'fernanda_g', display_name: 'Fernanda',      avatar_url: null, pages_read: 54, days_read: 3, rank: 1 },
  { user_id: 'user-friend-01',   username: 'carla_livros', display_name: 'Carla Mendes', avatar_url: null, pages_read: 41, days_read: 2, rank: 2 },
  { user_id: 'user-friend-02',   username: 'pedro_leitor', display_name: 'Pedro Alves',  avatar_url: null, pages_read: 18, days_read: 1, rank: 3 },
];

export const MOCK_RANKING_MONTH = [
  { user_id: 'user-friend-01',   username: 'carla_livros', display_name: 'Carla Mendes', avatar_url: null, pages_read: 312, days_read: 18, rank: 1 },
  { user_id: MOCK_USER_ID,       username: 'fernanda_g', display_name: 'Fernanda',        avatar_url: null, pages_read: 287, days_read: 15, rank: 2 },
  { user_id: 'user-friend-02',   username: 'pedro_leitor', display_name: 'Pedro Alves',   avatar_url: null, pages_read: 104, days_read: 8, rank: 3 },
];

export const MOCK_USER_BADGES = [
  { id: 'ub-badge-01', user_id: MOCK_USER_ID, badge_id: 'first_book', earned_at: '2024-04-10T00:00:00.000Z' },
  { id: 'ub-badge-02', user_id: MOCK_USER_ID, badge_id: 'four_week_streak', earned_at: '2024-05-01T00:00:00.000Z' },
  { id: 'ub-badge-03', user_id: MOCK_USER_ID, badge_id: 'social_reader', earned_at: '2024-08-01T00:00:00.000Z' },
];

export const MOCK_GROUPS = [
  {
    id: 'group-001',
    name: 'Clube das Leitoras',
    description: 'Lendo juntas todo mês',
    owner_id: MOCK_USER_ID,
    goal_days_per_week: 3,
    invite_code: 'CLUBE01',
    created_at: '2026-08-01T00:00:00.000Z',
    member_count: 3,
    members: [
      { user_id: MOCK_USER_ID, display_name: 'Fernanda', avatar_url: null, days_read_this_week: 3, read_today: true },
      { user_id: 'user-friend-01', display_name: 'Carla Mendes', avatar_url: null, days_read_this_week: 2, read_today: false },
      { user_id: 'user-friend-02', display_name: 'Pedro Alves', avatar_url: null, days_read_this_week: 1, read_today: false },
    ],
    // últimas atividades com reações
    recent_activity: [
      {
        id: 'act-g-001',
        user_id: 'user-friend-01',
        display_name: 'Carla Mendes',
        book_title: 'A História Secreta',
        pages_read: 30,
        created_at: new Date(Date.now() - 3600000).toISOString(),
        reactions: [{ emoji: '👏', count: 1, reacted: false }, { emoji: '❤️', count: 0, reacted: false }, { emoji: '📚', count: 1, reacted: true }],
      },
      {
        id: 'act-g-002',
        user_id: MOCK_USER_ID,
        display_name: 'Fernanda',
        book_title: 'O Nome da Rosa',
        pages_read: 28,
        created_at: new Date(Date.now() - 7200000).toISOString(),
        reactions: [{ emoji: '👏', count: 2, reacted: false }, { emoji: '❤️', count: 1, reacted: false }, { emoji: '📚', count: 0, reacted: false }],
      },
    ],
  },
];

export const MOCK_PACTS = [
  {
    id: 'pact-001',
    user_id_a: MOCK_USER_ID < 'user-friend-01' ? MOCK_USER_ID : 'user-friend-01',
    user_id_b: MOCK_USER_ID < 'user-friend-01' ? 'user-friend-01' : MOCK_USER_ID,
    frequency_per_week: 3,
    started_at: '2026-08-11T00:00:00.000Z',
    ended_at: null,
    partner: { id: 'user-friend-01', username: 'carla_livros', display_name: 'Carla Mendes', avatar_url: null },
    weeks_maintained: 4,
    my_days_this_week: 3,
    partner_days_this_week: 2,
  },
];

export const MOCK_ACTIVITY = [
  {
    id: 'act-001',
    user_id: MOCK_USER_ID,
    user_book_id: 'ub-001',
    previous_page: 186,
    new_page: 214,
    pages_read: 28,
    source: 'manual',
    created_at: now.toISOString(),
    user_book: MOCK_USER_BOOKS[0],
  },
  {
    id: 'act-002',
    user_id: MOCK_USER_ID,
    user_book_id: 'ub-001',
    previous_page: 160,
    new_page: 186,
    pages_read: 26,
    source: 'manual',
    created_at: yesterday.toISOString(),
    user_book: MOCK_USER_BOOKS[0],
  },
  {
    id: 'act-003',
    user_id: MOCK_USER_ID,
    user_book_id: 'ub-002',
    previous_page: 60,
    new_page: 87,
    pages_read: 27,
    source: 'manual',
    created_at: twoDaysAgo.toISOString(),
    user_book: MOCK_USER_BOOKS[1],
  },
];
