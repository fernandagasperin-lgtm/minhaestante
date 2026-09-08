/**
 * Implementações fake de lib/api.ts usadas quando EXPO_PUBLIC_MOCK_MODE=true.
 * Tudo opera em memória — mutações atualizam arrays locais, queries retornam os mesmos dados.
 */

import type { BookSearchResult } from './books-provider';
import type { Opinion, UserBook, Visibility } from '@/types/database';
import { resolveWorkMock, makeMatchKey } from './work-resolver';
import {
  MOCK_USER_BOOKS,
  MOCK_ACTIVITY,
  MOCK_READING_DAYS,
  MOCK_EDITIONS,
  MOCK_USER_ID,
  MOCK_SHELVES,
  MOCK_USER_BADGES,
  MOCK_PACTS,
  MOCK_GROUPS,
} from './mock-data';
import type { Shelf } from '@/types/database';

// Estado mutável em memória
let library: UserBook[] = [...MOCK_USER_BOOKS];
let activity = [...MOCK_ACTIVITY];
let readDays = [...MOCK_READING_DAYS];
const reviews: Record<string, { opinion: Opinion; note?: string; visibility: Visibility }> = {};

function delay(ms = 300) {
  return new Promise((r) => setTimeout(r, ms));
}

// Mapa em memória: chave de edição → id mock
const mockEditions = new Map<string, string>();

export async function findOrCreateEdition(result: BookSearchResult): Promise<string> {
  await delay(200);

  // Chave de dedup: isbn ou match_key
  const editionKey = result.isbn ?? makeMatchKey(result.title, result.author);
  const existing = mockEditions.get(editionKey);
  if (existing) return existing;

  // Resolver o work (agrupa edições do mesmo livro)
  await resolveWorkMock({
    title: result.title,
    author: result.author,
    isbn: result.isbn,
    description: result.description,
    olWorkIdHint: result.olWorkIdHint ?? null,
  });

  const id = `mock-edition-${Date.now()}`;
  mockEditions.set(editionKey, id);
  return id;
}

export async function getEditionByIsbn(isbn: string) {
  await delay(100);
  return Object.values(MOCK_EDITIONS).find((e) => e.isbn === isbn) ?? null;
}

export async function addToLibrary(params: {
  editionId: string;
  userId: string;
  status?: 'want_to_read' | 'reading' | 'read';
  ownership?: 'owned' | 'borrowed' | 'loaned' | 'not_owned';
}): Promise<UserBook> {
  await delay(300);
  const existing = library.find((b) => b.edition_id === params.editionId);
  if (existing) return existing;

  const edition = Object.values(MOCK_EDITIONS).find((e) => e.id === params.editionId);
  const newBook: UserBook = {
    id: `ub-${Date.now()}`,
    user_id: params.userId,
    edition_id: params.editionId,
    status: params.status ?? 'want_to_read',
    ownership: params.ownership ?? 'owned',
    current_page: 0,
    started_at: params.status === 'reading' ? new Date().toISOString() : null,
    finished_at: null,
    last_read_at: null,
    created_at: new Date().toISOString(),
    shelf_id: null,
    wish_priority: null,
    buy_url: null,
    loan_to: null,
    loan_due_date: null,
    loan_returned_at: null,
    edition: edition ?? undefined,
  };
  library.push(newBook);
  return newBook;
}

export async function getLibrary(
  userId: string,
  filter?: 'reading' | 'want_to_read' | 'read' | 'loaned',
  shelfId?: string
): Promise<UserBook[]> {
  await delay(200);
  let result = [...library];
  if (shelfId) result = result.filter((b) => b.shelf_id === shelfId);
  if (filter === 'loaned') return result.filter((b) => b.ownership === 'loaned');
  if (filter) return result.filter((b) => b.status === filter);
  return result;
}

export async function getCurrentlyReading(userId: string): Promise<UserBook[]> {
  await delay(200);
  return library.filter((b) => b.status === 'reading');
}

export async function getUserBookByEdition(userId: string, editionId: string) {
  await delay(100);
  return library.find((b) => b.edition_id === editionId) ?? null;
}

export async function getUserBook(userBookId: string): Promise<UserBook> {
  await delay(100);
  const found = library.find((b) => b.id === userBookId);
  if (!found) throw new Error('Not found');
  return found;
}

export async function logProgress(params: { userBookId: string; newPage: number }) {
  await delay(400);
  const book = library.find((b) => b.id === params.userBookId);
  if (!book) return;

  const prev = book.current_page;
  book.current_page = params.newPage;
  book.last_read_at = new Date().toISOString();

  const todayStr = new Date().toISOString().slice(0, 10);
  if (!readDays.includes(todayStr)) readDays.push(todayStr);

  activity.unshift({
    id: `act-${Date.now()}`,
    user_id: MOCK_USER_ID,
    user_book_id: params.userBookId,
    previous_page: prev,
    new_page: params.newPage,
    pages_read: Math.max(0, params.newPage - prev),
    source: 'manual',
    created_at: new Date().toISOString(),
    user_book: book,
  });
}

export async function markReadToday(params: { userBookId: string }) {
  await delay(300);
  const book = library.find((b) => b.id === params.userBookId);
  if (book) book.last_read_at = new Date().toISOString();

  const todayStr = new Date().toISOString().slice(0, 10);
  if (!readDays.includes(todayStr)) readDays.push(todayStr);

  activity.unshift({
    id: `act-${Date.now()}`,
    user_id: MOCK_USER_ID,
    user_book_id: params.userBookId,
    previous_page: book?.current_page ?? 0,
    new_page: book?.current_page ?? 0,
    pages_read: 0,
    source: 'manual',
    created_at: new Date().toISOString(),
    user_book: (book ?? undefined) as any,
  });
}

export async function getRecentActivity(userId: string, limit = 10) {
  await delay(150);
  return activity.slice(0, limit);
}

export async function startSession(params: { userBookId: string; userId: string; startPage: number }) {
  await delay(200);
  return {
    id: `sess-${Date.now()}`,
    user_id: params.userId,
    user_book_id: params.userBookId,
    start_page: params.startPage,
    ended_at: null,
    end_page: null,
  };
}

export async function finishSession(params: {
  sessionId: string;
  endPage: number;
  userBookId: string;
  userId: string;
}) {
  await delay(200);
}

export async function finishBook(userBookId: string) {
  await delay(300);
  const book = library.find((b) => b.id === userBookId);
  if (book) {
    book.status = 'read';
    book.finished_at = new Date().toISOString();
  }
}

export async function createReview(params: {
  userBookId: string;
  userId: string;
  opinion: Opinion;
  note?: string;
  visibility?: Visibility;
}) {
  await delay(300);
  reviews[params.userBookId] = {
    opinion: params.opinion,
    note: params.note,
    visibility: params.visibility ?? 'private',
  };
}

export async function getReview(userBookId: string) {
  await delay(150);
  return reviews[userBookId] ?? null;
}

// ---------- Amigos ----------

import {
  MOCK_FRIENDS,
  MOCK_FRIENDS_READING,
  MOCK_RANKING_WEEK,
  MOCK_RANKING_MONTH,
} from './mock-data';

let friends = [...MOCK_FRIENDS];

export async function searchUsers(query: string) {
  await delay(200);
  const q = query.toLowerCase();
  const results = [
    { id: 'user-search-01', username: 'ana_books', display_name: 'Ana Rodrigues', avatar_url: null },
    { id: 'user-search-02', username: 'marcos_lit', display_name: 'Marcos Lima', avatar_url: null },
    { id: 'user-friend-01', username: 'carla_livros', display_name: 'Carla Mendes', avatar_url: null },
  ];
  return results.filter(
    (u) => u.username.includes(q) || u.display_name.toLowerCase().includes(q)
  );
}

export async function getFriends(userId: string) {
  await delay(200);
  return [...friends];
}

export async function sendFriendRequest(currentUserId: string, targetUserId: string) {
  await delay(300);
  friends.push({
    id: targetUserId,
    username: 'novo_amigo',
    display_name: 'Novo Amigo',
    avatar_url: null,
    friendship_id: `fs-${Date.now()}`,
    status: 'pending',
    requested_by: currentUserId,
  });
}

export async function acceptFriendRequest(friendshipId: string) {
  await delay(300);
  const f = friends.find((fr) => fr.friendship_id === friendshipId);
  if (f) f.status = 'accepted';
}

export async function removeFriend(friendshipId: string) {
  await delay(300);
  friends = friends.filter((f) => f.friendship_id !== friendshipId);
}

export async function getFriendsReading(userId: string) {
  await delay(250);
  return [...MOCK_FRIENDS_READING];
}

export async function getFriendsRanking(userId: string, period: 'week' | 'month') {
  await delay(250);
  return period === 'week' ? [...MOCK_RANKING_WEEK] : [...MOCK_RANKING_MONTH];
}

export async function rereadBook(userBookId: string) {
  await delay(300);
  const book = library.find((b) => b.id === userBookId);
  if (book) {
    book.status = 'reading';
    book.current_page = 0;
    book.started_at = new Date().toISOString();
    book.finished_at = null;
  }
}

export async function getFriendsWithBook(userId: string, editionId: string) {
  await delay(200);
  return MOCK_FRIENDS_READING
    .filter((f) => f.edition_id === editionId)
    .map((f) => ({ status: f.status, profile: f.profile }));
}

export async function updateLibraryOrder(userId: string, orderedIds: string[]) {
  await delay(200);
  const byId = new Map(library.map((b) => [b.id, b]));
  const ordered = orderedIds.map((id) => byId.get(id)).filter(Boolean) as typeof library;
  const others = library.filter((b) => !orderedIds.includes(b.id));
  library = [...others, ...ordered];
}

// ---------- Estantes ----------

let shelves: Shelf[] = [...MOCK_SHELVES];

export async function getShelves(userId: string) {
  await delay(150);
  return [...shelves];
}

export async function createShelf(userId: string, name: string, icon: string) {
  await delay(300);
  const newShelf: Shelf = { id: `shelf-${Date.now()}`, user_id: userId, name, icon, created_at: new Date().toISOString() };
  shelves.push(newShelf);
  return newShelf;
}

export async function deleteShelf(shelfId: string) {
  await delay(300);
  shelves = shelves.filter((s) => s.id !== shelfId);
  library.forEach((b) => { if (b.shelf_id === shelfId) b.shelf_id = null; });
}

export async function moveToShelf(userBookId: string, shelfId: string | null) {
  await delay(200);
  const book = library.find((b) => b.id === userBookId);
  if (book) {
    book.shelf_id = shelfId;
    book.shelf = shelfId ? shelves.find((s) => s.id === shelfId) : undefined;
  }
}

// ---------- Lista de desejos ----------

export async function updateWishItem(userBookId: string, params: { wish_priority?: 1 | 2 | 3 | null; buy_url?: string | null }) {
  await delay(200);
  const book = library.find((b) => b.id === userBookId);
  if (book) Object.assign(book, params);
}

// ---------- Empréstimos ----------

export async function addLoan(userBookId: string, params: { loan_to: string; loan_due_date: string | null }) {
  await delay(300);
  const book = library.find((b) => b.id === userBookId);
  if (book) {
    book.ownership = 'loaned';
    book.loan_to = params.loan_to;
    book.loan_due_date = params.loan_due_date;
    book.loan_returned_at = null;
  }
}

export async function returnLoan(userBookId: string) {
  await delay(300);
  const book = library.find((b) => b.id === userBookId);
  if (book) {
    book.ownership = 'owned';
    book.loan_returned_at = new Date().toISOString();
  }
}

// ---------- Emblemas ----------

let userBadges = [...MOCK_USER_BADGES];

export async function getUserBadges(userId: string) {
  await delay(150);
  return [...userBadges];
}

export async function awardBadge(userId: string, badgeId: string) {
  await delay(200);
  if (!userBadges.find((b) => b.badge_id === badgeId)) {
    userBadges.push({ id: `badge-${Date.now()}`, user_id: userId, badge_id: badgeId, earned_at: new Date().toISOString() });
  }
}

// ---------- Ritmo em dupla ----------

let pacts = MOCK_PACTS.map((p) => ({ ...p }));

export async function getReadingPacts(userId: string) {
  await delay(200);
  return [...pacts];
}

export async function createPact(userId: string, partnerId: string, frequencyPerWeek: number) {
  await delay(300);
  const a = userId < partnerId ? userId : partnerId;
  const b = userId < partnerId ? partnerId : userId;
  pacts.push({
    id: `pact-${Date.now()}`,
    user_id_a: a,
    user_id_b: b,
    frequency_per_week: frequencyPerWeek,
    started_at: new Date().toISOString(),
    ended_at: null,
    partner: { id: partnerId, username: 'novo_parceiro', display_name: 'Novo parceiro', avatar_url: null },
    weeks_maintained: 0,
    my_days_this_week: 0,
    partner_days_this_week: 0,
  });
}

export async function endPact(pactId: string) {
  await delay(300);
  pacts = pacts.filter((p) => p.id !== pactId);
}

// ---------- Grupos ----------

let groups = MOCK_GROUPS.map((g) => ({ ...g, recent_activity: g.recent_activity.map((a) => ({ ...a, reactions: a.reactions.map((r) => ({ ...r })) })) }));

export async function getGroups(userId: string) {
  await delay(200);
  return groups.map((g) => ({ ...g }));
}

export async function createGroup(userId: string, params: { name: string; description?: string; goalDaysPerWeek: number }) {
  await delay(400);
  const newGroup: any = {
    id: `group-${Date.now()}`,
    name: params.name,
    description: params.description ?? null,
    owner_id: userId,
    goal_days_per_week: params.goalDaysPerWeek,
    invite_code: Math.random().toString(36).slice(2, 10).toUpperCase(),
    created_at: new Date().toISOString(),
    member_count: 1,
    members: [{ user_id: userId, display_name: 'Você', avatar_url: null, days_read_this_week: 0, read_today: false }],
    recent_activity: [],
  };
  groups.push(newGroup);
  return newGroup;
}

export async function joinGroupByCode(userId: string, code: string) {
  await delay(300);
  const group = groups.find((g) => g.invite_code === code.toUpperCase());
  if (!group) throw new Error('Código inválido');
  if (!group.members.find((m: any) => m.user_id === userId)) {
    group.members.push({ user_id: userId, display_name: 'Você', avatar_url: null, days_read_this_week: 0, read_today: false });
    group.member_count++;
  }
  return group;
}

export async function leaveGroup(userId: string, groupId: string) {
  await delay(300);
  const group = groups.find((g) => g.id === groupId);
  if (group) {
    group.members = group.members.filter((m: any) => m.user_id !== userId);
    group.member_count = group.members.length;
    if (group.owner_id === userId) {
      groups = groups.filter((g) => g.id !== groupId);
    }
  }
}

export async function reactToActivity(userId: string, activityId: string, groupId: string, emoji: string) {
  await delay(200);
  const group = groups.find((g) => g.id === groupId);
  if (!group) return;
  const activity = group.recent_activity.find((a: any) => a.id === activityId);
  if (!activity) return;
  const reaction = activity.reactions.find((r: any) => r.emoji === emoji);
  if (!reaction) return;
  if (reaction.reacted) {
    reaction.count--;
    reaction.reacted = false;
  } else {
    reaction.count++;
    reaction.reacted = true;
  }
}

// ---------- Biblioteca pública ----------

export async function getPublicLibrary(username: string) {
  await delay(300);
  // Em mock, retorna a biblioteca do usuário atual como se fosse pública
  const allBooks = [...library];
  const reading = allBooks.filter((b) => b.status === 'reading');
  const read = allBooks.filter((b) => b.status === 'read');
  return {
    profile: { id: MOCK_USER_ID, username: username || 'fernanda', display_name: 'Fernanda G.' },
    reading,
    read,
  };
}

export async function getReadingDaysThisWeek(userId: string) {
  await delay(150);
  const now = new Date();
  const dow = now.getDay();
  const mondayOff = dow === 0 ? -6 : 1 - dow;
  const monday = new Date(now);
  monday.setDate(now.getDate() + mondayOff);
  monday.setHours(0, 0, 0, 0);
  const mondayStr = monday.toISOString().slice(0, 10);
  return readDays.filter((d) => d >= mondayStr);
}
