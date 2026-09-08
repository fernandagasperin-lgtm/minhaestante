import { supabase } from './supabase';
import type { BookSearchResult } from './books-provider';
import type { Opinion, Shelf, UserBook, Visibility } from '@/types/database';
import { resolveWork, fetchFromAllSources } from './work-resolver';

export async function findOrCreateEdition(result: BookSearchResult): Promise<string> {
  // ── Passo 1: checar se edição já existe pelo ISBN ou google_books_id ──
  if (result.isbn) {
    const { data: existing } = await supabase
      .from('editions')
      .select('id')
      .eq('isbn', result.isbn)
      .maybeSingle();
    if (existing) return existing.id;
  }

  if (result.source === 'google_books' && result.sourceId) {
    const { data: existing } = await supabase
      .from('editions')
      .select('id')
      .eq('google_books_id', result.sourceId)
      .maybeSingle();
    if (existing) return existing.id;
  }

  if (result.source === 'open_library' && result.sourceId) {
    const { data: existing } = await supabase
      .from('editions')
      .select('id')
      .eq('ol_edition_id', result.sourceId)
      .maybeSingle();
    if (existing) return existing.id;
  }

  // ── Passo 2: buscar dados de todas as fontes disponíveis ──
  // fetchFromAllSources tenta OL → Wikidata → Google Books em cascata.
  // Se o resultado já vem da OL Search com olWorkIdHint, passamos direto
  // e evitamos um round-trip extra.
  const sourceData = await fetchFromAllSources({
    isbn: result.isbn,
    title: result.title,
    author: result.author,
  });

  const olWorkIdHint = result.olWorkIdHint ?? sourceData?.olWorkId ?? null;
  const language = sourceData?.language ?? null;

  // ── Passo 3: resolver o Work (cria ou reutiliza pelo ol_work_id / match_key) ──
  const workResult = await resolveWork({
    title: result.title,
    author: result.author,
    isbn: result.isbn,
    description: result.description,
    olWorkIdHint,
    googleBooksId: result.source === 'google_books' ? result.sourceId : (sourceData?.googleBooksId ?? null),
  });

  // ── Passo 4: inserir a edição vinculada ao work ──
  const editionPayload = {
    work_id: workResult.workId,
    isbn: result.isbn ?? null,
    title: result.title,
    author: result.author,
    publisher: result.publisher ?? null,
    published_date: result.publishedDate ?? null,
    cover_url: result.coverUrl ?? sourceData?.coverUrl ?? null,
    page_count: result.pageCount ?? sourceData?.pageCount ?? null,
    source: result.source,
    source_id: result.sourceId ?? null,
    language,
    ol_edition_id: sourceData?.olEditionId ?? (result.source === 'open_library' ? result.sourceId?.replace('/works/', '') : null),
    google_books_id: result.source === 'google_books' ? result.sourceId : (sourceData?.googleBooksId ?? null),
  };

  if (result.isbn) {
    const { data: edition } = await supabase
      .from('editions')
      .upsert(editionPayload, { onConflict: 'isbn', ignoreDuplicates: true })
      .select('id')
      .maybeSingle();
    if (edition) return edition.id;

    // Corrida de upsert: buscar o vencedor
    const { data: winner } = await supabase
      .from('editions')
      .select('id')
      .eq('isbn', result.isbn)
      .single();
    return winner!.id;
  }

  const { data: edition, error } = await supabase
    .from('editions')
    .insert(editionPayload)
    .select('id')
    .single();
  if (error) throw error;
  return edition.id;
}

export async function getEditionByIsbn(isbn: string) {
  const { data, error } = await supabase.from('editions').select('*').eq('isbn', isbn).maybeSingle();
  if (error) throw error;
  return data;
}

export async function addToLibrary(params: {
  editionId: string;
  userId: string;
  status?: 'want_to_read' | 'reading' | 'read';
  ownership?: 'owned' | 'borrowed' | 'loaned' | 'not_owned';
}) {
  const { editionId, userId, status = 'want_to_read', ownership = 'owned' } = params;
  const { data, error } = await supabase
    .from('user_books')
    .upsert(
      {
        user_id: userId,
        edition_id: editionId,
        status,
        ownership,
        started_at: status === 'reading' ? new Date().toISOString() : null,
      },
      { onConflict: 'user_id,edition_id' }
    )
    .select('*, edition:editions(*)')
    .single();
  if (error) throw error;
  return data as UserBook;
}

export async function getLibrary(userId: string, filter?: 'reading' | 'want_to_read' | 'read' | 'loaned', shelfId?: string) {
  let query = supabase
    .from('user_books')
    .select('*, edition:editions(*), shelf:shelves(*)')
    .eq('user_id', userId)
    .order('last_read_at', { ascending: false, nullsFirst: false });

  if (shelfId) query = query.eq('shelf_id', shelfId);
  if (filter === 'loaned') {
    query = query.eq('ownership', 'loaned');
  } else if (filter) {
    query = query.eq('status', filter);
  }

  const { data, error } = await query;
  if (error) throw error;
  return (data ?? []) as UserBook[];
}

export async function getCurrentlyReading(userId: string) {
  const { data, error } = await supabase
    .from('user_books')
    .select('*, edition:editions(*)')
    .eq('user_id', userId)
    .eq('status', 'reading')
    .order('last_read_at', { ascending: false, nullsFirst: false });
  if (error) throw error;
  return (data ?? []) as UserBook[];
}

export async function getUserBookByEdition(userId: string, editionId: string) {
  const { data, error } = await supabase
    .from('user_books')
    .select('*, edition:editions(*)')
    .eq('user_id', userId)
    .eq('edition_id', editionId)
    .maybeSingle();
  if (error) throw error;
  return data as UserBook | null;
}

export async function getUserBook(userBookId: string) {
  const { data, error } = await supabase
    .from('user_books')
    .select('*, edition:editions(*)')
    .eq('id', userBookId)
    .single();
  if (error) throw error;
  return data as UserBook;
}

export async function logProgress(params: { userBookId: string; newPage: number }) {
  const { error } = await supabase.rpc('log_reading_progress', {
    p_user_book_id: params.userBookId,
    p_new_page: params.newPage,
    p_source: 'manual',
  });
  if (error) throw error;
}

export async function markReadToday(params: { userBookId: string }) {
  const { error } = await supabase.rpc('mark_book_read_today', {
    p_user_book_id: params.userBookId,
  });
  if (error) throw error;
}

export async function getRecentActivity(userId: string, limit = 10) {
  const { data, error } = await supabase
    .from('reading_progress_entries')
    .select('*, user_book:user_books(*, edition:editions(*))')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw error;
  return data ?? [];
}

export async function startSession(params: { userBookId: string; userId: string; startPage: number }) {
  const { data, error } = await supabase
    .from('reading_sessions')
    .insert({ user_id: params.userId, user_book_id: params.userBookId, start_page: params.startPage })
    .select('*')
    .single();
  if (error) throw error;
  return data;
}

export async function finishSession(params: {
  sessionId: string;
  endPage: number;
  userBookId: string;
  userId: string;
}) {
  const { error } = await supabase
    .from('reading_sessions')
    .update({ ended_at: new Date().toISOString(), end_page: params.endPage })
    .eq('id', params.sessionId);
  if (error) throw error;
}

export async function finishBook(userBookId: string) {
  const { error } = await supabase
    .from('user_books')
    .update({ status: 'read', finished_at: new Date().toISOString() })
    .eq('id', userBookId);
  if (error) throw error;
}

export async function createReview(params: {
  userBookId: string;
  userId: string;
  opinion: Opinion;
  note?: string;
  visibility?: Visibility;
}) {
  const { error } = await supabase.from('reviews').upsert(
    {
      user_book_id: params.userBookId,
      user_id: params.userId,
      opinion: params.opinion,
      note: params.note ?? null,
      visibility: params.visibility ?? 'private',
    },
    { onConflict: 'user_book_id' }
  );
  if (error) throw error;
}

export async function getReview(userBookId: string) {
  const { data, error } = await supabase.from('reviews').select('*').eq('user_book_id', userBookId).maybeSingle();
  if (error) throw error;
  return data;
}

// ---------- Amigos ----------

export async function searchUsers(query: string) {
  const { data, error } = await supabase
    .from('profiles')
    .select('id, username, display_name, avatar_url')
    .or(`username.ilike.%${query}%,display_name.ilike.%${query}%`)
    .limit(20);
  if (error) throw error;
  return data ?? [];
}

export async function getFriends(userId: string) {
  const { data, error } = await supabase
    .from('friendships')
    .select('id, user_id_a, user_id_b, status, requested_by, profile_a:profiles!user_id_a(id,username,display_name,avatar_url), profile_b:profiles!user_id_b(id,username,display_name,avatar_url)')
    .or(`user_id_a.eq.${userId},user_id_b.eq.${userId}`);
  if (error) throw error;
  return (data ?? []).map((row: any) => {
    const friend = row.user_id_a === userId ? row.profile_b : row.profile_a;
    return {
      id: friend.id,
      username: friend.username,
      display_name: friend.display_name,
      avatar_url: friend.avatar_url,
      friendship_id: row.id,
      status: row.status,
      requested_by: row.requested_by,
    };
  });
}

export async function sendFriendRequest(currentUserId: string, targetUserId: string) {
  const a = currentUserId < targetUserId ? currentUserId : targetUserId;
  const b = currentUserId < targetUserId ? targetUserId : currentUserId;
  const { error } = await supabase
    .from('friendships')
    .insert({ user_id_a: a, user_id_b: b, status: 'pending', requested_by: currentUserId });
  if (error) throw error;
}

export async function acceptFriendRequest(friendshipId: string) {
  const { error } = await supabase
    .from('friendships')
    .update({ status: 'accepted' })
    .eq('id', friendshipId);
  if (error) throw error;
}

export async function removeFriend(friendshipId: string) {
  const { error } = await supabase.from('friendships').delete().eq('id', friendshipId);
  if (error) throw error;
}

export async function getFriendsReading(userId: string) {
  const friends = await getFriends(userId);
  const accepted = friends.filter((f) => f.status === 'accepted');
  if (accepted.length === 0) return [];

  const friendIds = accepted.map((f) => f.id);
  const { data, error } = await supabase
    .from('user_books')
    .select('*, edition:editions(*), profile:profiles!user_id(id,username,display_name,avatar_url)')
    .in('user_id', friendIds)
    .eq('status', 'reading')
    .order('last_read_at', { ascending: false, nullsFirst: false })
    .limit(20);
  if (error) throw error;
  return data ?? [];
}

export async function getFriendsRanking(userId: string, period: 'week' | 'month') {
  const now = new Date();
  const start = new Date(now);
  if (period === 'week') {
    const dow = now.getDay();
    start.setDate(now.getDate() - (dow === 0 ? 6 : dow - 1));
    start.setHours(0, 0, 0, 0);
  } else {
    start.setDate(1);
    start.setHours(0, 0, 0, 0);
  }
  const { data, error } = await supabase.rpc('get_friends_ranking', {
    p_user_id: userId,
    p_start_date: start.toISOString(),
  });
  if (error) throw error;
  return (data ?? []).map((row: any, i: number) => ({ ...row, rank: i + 1 }));
}

// ---------- Estantes ----------

export async function getShelves(userId: string): Promise<Shelf[]> {
  const { data, error } = await supabase.from('shelves').select('*').eq('user_id', userId).order('created_at');
  if (error) throw error;
  return (data ?? []) as Shelf[];
}

export async function createShelf(userId: string, name: string, icon: string): Promise<Shelf> {
  const { data, error } = await supabase.from('shelves').insert({ user_id: userId, name, icon }).select('*').single();
  if (error) throw error;
  return data as Shelf;
}

export async function deleteShelf(shelfId: string) {
  const { error } = await supabase.from('shelves').delete().eq('id', shelfId);
  if (error) throw error;
}

export async function moveToShelf(userBookId: string, shelfId: string | null) {
  const { error } = await supabase.from('user_books').update({ shelf_id: shelfId }).eq('id', userBookId);
  if (error) throw error;
}

// ---------- Lista de desejos ----------

export async function updateWishItem(userBookId: string, params: { wish_priority?: 1 | 2 | 3 | null; buy_url?: string | null }) {
  const { error } = await supabase.from('user_books').update(params).eq('id', userBookId);
  if (error) throw error;
}

// ---------- Empréstimos ----------

export async function addLoan(userBookId: string, params: { loan_to: string; loan_due_date: string | null }) {
  const { error } = await supabase
    .from('user_books')
    .update({ ownership: 'loaned', loan_to: params.loan_to, loan_due_date: params.loan_due_date, loan_returned_at: null })
    .eq('id', userBookId);
  if (error) throw error;
}

export async function returnLoan(userBookId: string) {
  const { error } = await supabase
    .from('user_books')
    .update({ ownership: 'owned', loan_returned_at: new Date().toISOString() })
    .eq('id', userBookId);
  if (error) throw error;
}

// ---------- Grupos ----------

export async function getGroups(userId: string) {
  const { data, error } = await supabase
    .from('reading_groups')
    .select('*, members:group_members(user_id, profile:profiles!user_id(id,username,display_name,avatar_url))')
    .or(`owner_id.eq.${userId},id.in.(select group_id from group_members where user_id='${userId}')`);
  if (error) throw error;
  return data ?? [];
}

export async function createGroup(userId: string, params: { name: string; description?: string; goalDaysPerWeek: number }) {
  const { data: group, error } = await supabase
    .from('reading_groups')
    .insert({ name: params.name, description: params.description, owner_id: userId, goal_days_per_week: params.goalDaysPerWeek })
    .select('*').single();
  if (error) throw error;
  await supabase.from('group_members').insert({ group_id: group.id, user_id: userId });
  return group;
}

export async function joinGroupByCode(userId: string, code: string) {
  const { data: group, error } = await supabase.from('reading_groups').select('*').eq('invite_code', code.toUpperCase()).single();
  if (error) throw new Error('Código inválido');
  await supabase.from('group_members').upsert({ group_id: group.id, user_id: userId }, { onConflict: 'group_id,user_id', ignoreDuplicates: true });
  return group;
}

export async function leaveGroup(userId: string, groupId: string) {
  const { error } = await supabase.from('group_members').delete().eq('group_id', groupId).eq('user_id', userId);
  if (error) throw error;
}

export async function reactToActivity(userId: string, activityId: string, groupId: string, emoji: string) {
  const existing = await supabase.from('group_reactions')
    .select('id').eq('progress_entry_id', activityId).eq('from_user_id', userId).eq('emoji', emoji).maybeSingle();
  if (existing.data) {
    await supabase.from('group_reactions').delete().eq('id', existing.data.id);
  } else {
    await supabase.from('group_reactions').insert({ group_id: groupId, progress_entry_id: activityId, from_user_id: userId, emoji });
  }
}

// ---------- Emblemas ----------

export async function getUserBadges(userId: string) {
  const { data, error } = await supabase.from('user_badges').select('*').eq('user_id', userId);
  if (error) throw error;
  return data ?? [];
}

export async function awardBadge(userId: string, badgeId: string) {
  await supabase.from('user_badges').upsert({ user_id: userId, badge_id: badgeId }, { onConflict: 'user_id,badge_id', ignoreDuplicates: true });
}

// ---------- Ritmo em dupla ----------

export async function getReadingPacts(userId: string) {
  const { data, error } = await supabase
    .from('reading_pacts')
    .select('*, profile_a:profiles!user_id_a(id,username,display_name,avatar_url), profile_b:profiles!user_id_b(id,username,display_name,avatar_url)')
    .or(`user_id_a.eq.${userId},user_id_b.eq.${userId}`)
    .is('ended_at', null);
  if (error) throw error;
  return (data ?? []).map((row: any) => {
    const partner = row.user_id_a === userId ? row.profile_b : row.profile_a;
    return { ...row, partner };
  });
}

export async function createPact(userId: string, partnerId: string, frequencyPerWeek: number) {
  const a = userId < partnerId ? userId : partnerId;
  const b = userId < partnerId ? partnerId : userId;
  const { error } = await supabase.from('reading_pacts').upsert(
    { user_id_a: a, user_id_b: b, frequency_per_week: frequencyPerWeek },
    { onConflict: 'user_id_a,user_id_b' }
  );
  if (error) throw error;
}

export async function endPact(pactId: string) {
  const { error } = await supabase.from('reading_pacts').update({ ended_at: new Date().toISOString() }).eq('id', pactId);
  if (error) throw error;
}

export async function rereadBook(userBookId: string) {
  const { error } = await supabase
    .from('user_books')
    .update({ status: 'reading', current_page: 0, started_at: new Date().toISOString(), finished_at: null })
    .eq('id', userBookId);
  if (error) throw error;
}

export async function getFriendsWithBook(userId: string, editionId: string) {
  const friends = await getFriends(userId);
  const accepted = friends.filter((f) => f.status === 'accepted');
  if (accepted.length === 0) return [];
  const friendIds = accepted.map((f) => f.id);
  const { data, error } = await supabase
    .from('user_books')
    .select('status, profile:profiles!user_id(id,username,display_name,avatar_url)')
    .in('user_id', friendIds)
    .eq('edition_id', editionId);
  if (error) throw error;
  return (data ?? []) as unknown as Array<{ status: string; profile: { id: string; username: string; display_name: string; avatar_url: string | null } }>;
}

export async function updateLibraryOrder(userId: string, orderedIds: string[]) {
  await Promise.all(
    orderedIds.map((id, idx) =>
      supabase.from('user_books').update({ sort_order: idx }).eq('id', id).eq('user_id', userId)
    )
  );
}

// ---------- Biblioteca pública ----------

export async function getPublicLibrary(username: string) {
  const { data: profile, error: profileErr } = await supabase
    .from('profiles')
    .select('id, username, display_name, library_privacy')
    .eq('username', username)
    .single();
  if (profileErr || !profile) throw new Error('Usuário não encontrado');
  if (profile.library_privacy === 'private') throw new Error('Biblioteca privada');

  const { data: books, error: booksErr } = await supabase
    .from('user_books')
    .select('*, edition:editions(*)')
    .eq('user_id', profile.id)
    .in('status', ['reading', 'read'])
    .neq('ownership', 'want_to_read');
  if (booksErr) throw booksErr;

  const reading = (books ?? []).filter((b: any) => b.status === 'reading');
  const read = (books ?? []).filter((b: any) => b.status === 'read');
  return { profile, reading, read };
}

export async function getReadingDaysThisWeek(userId: string) {
  const now = new Date();
  const day = now.getDay();
  const mondayOffset = day === 0 ? -6 : 1 - day;
  const monday = new Date(now);
  monday.setDate(now.getDate() + mondayOffset);
  monday.setHours(0, 0, 0, 0);

  const { data, error } = await supabase
    .from('reading_days')
    .select('day')
    .eq('user_id', userId)
    .gte('day', monday.toISOString().slice(0, 10));
  if (error) throw error;
  return (data ?? []).map((row) => row.day as string);
}
