import { useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { router, Stack } from 'expo-router';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Text } from '@/components/Text';
import { BookCover } from '@/components/BookCover';
import { useAuth } from '@/lib/auth-context';
import { useTheme } from '@/lib/use-theme';
import { radius, shadows, spacing } from '@/lib/theme';
import {
  createPact,
  endPact,
  getFriends,
  getFriendsRanking,
  getFriendsReading,
  getReadingPacts,
  searchUsers,
  sendFriendRequest,
  acceptFriendRequest,
  removeFriend,
} from '@/lib/api';
import { MOCK_USER_ID } from '@/lib/mock-data';
import type { FriendProfile, RankingEntry } from '@/types/database';

type Period = 'week' | 'month';

export default function FriendsScreen() {
  const { session } = useAuth();
  const userId = session!.user.id;
  const theme = useTheme();
  const qc = useQueryClient();
  const [period, setPeriod] = useState<Period>('week');
  const [searchQuery, setSearchQuery] = useState('');

  const { data: friends = [] } = useQuery({
    queryKey: ['friends', userId],
    queryFn: () => getFriends(userId),
  });

  const { data: ranking = [], isLoading: rankingLoading } = useQuery({
    queryKey: ['ranking', userId, period],
    queryFn: () => getFriendsRanking(userId, period),
  });

  const { data: friendsReading = [] } = useQuery({
    queryKey: ['friends-reading', userId],
    queryFn: () => getFriendsReading(userId),
  });

  const { data: pacts = [] } = useQuery({
    queryKey: ['pacts', userId],
    queryFn: () => getReadingPacts(userId),
  });

  const { data: searchResults = [], isFetching: searching } = useQuery({
    queryKey: ['user-search', searchQuery],
    queryFn: () => searchUsers(searchQuery),
    enabled: searchQuery.length >= 2,
  });

  const acceptMutation = useMutation({
    mutationFn: (friendshipId: string) => acceptFriendRequest(friendshipId),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['friends', userId] }),
  });

  const removeMutation = useMutation({
    mutationFn: (friendshipId: string) => removeFriend(friendshipId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['friends', userId] });
      qc.invalidateQueries({ queryKey: ['ranking', userId, period] });
    },
  });

  const addMutation = useMutation({
    mutationFn: (targetId: string) => sendFriendRequest(userId, targetId),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['friends', userId] }),
  });

  const endPactMutation = useMutation({
    mutationFn: (pactId: string) => endPact(pactId),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['pacts', userId] }),
  });

  const createPactMutation = useMutation({
    mutationFn: ({ partnerId, freq }: { partnerId: string; freq: number }) => createPact(userId, partnerId, freq),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['pacts', userId] }),
  });

  const accepted = friends.filter((f) => f.status === 'accepted');
  const pending = friends.filter((f) => f.status === 'pending');
  const existingIds = new Set(friends.map((f) => f.id));

  const medalColors = ['#F59E0B', '#94A3B8', '#D97706'];

  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />
      <ScrollView
        style={[styles.root, { backgroundColor: theme.background }]}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        {/* Header */}
        <View style={[styles.header, { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' }]}>
          <View>
            <Text variant="display" weight="bold" style={{ letterSpacing: -0.5 }}>
              Amigos
            </Text>
            <Text variant="small" muted style={{ marginTop: 2 }}>
              {accepted.length} {accepted.length === 1 ? 'amigo' : 'amigos'}
            </Text>
          </View>
          <Pressable
            onPress={() => router.push('/groups/index' as any)}
            style={[styles.groupsBtn, { backgroundColor: theme.surface, borderColor: theme.border }, shadows.sm]}
          >
            <Text variant="caption" weight="semibold">Grupos 📖</Text>
          </Pressable>
        </View>

        {/* Ritmo em dupla */}
        {pacts.length > 0 && (
          <>
            <Text variant="label" muted style={{ marginBottom: spacing.sm }}>Ritmo em dupla</Text>
            {pacts.map((pact: any) => {
              const myDays = pact.my_days_this_week ?? 0;
              const partnerDays = pact.partner_days_this_week ?? 0;
              const goal = pact.frequency_per_week ?? 3;
              const weeks = pact.weeks_maintained ?? 0;
              return (
                <View key={pact.id} style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border, marginBottom: spacing.md }, shadows.sm]}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: spacing.sm }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
                      <View style={[styles.avatar, { backgroundColor: theme.accentBg }]}>
                        <Text variant="caption" weight="bold" style={{ color: theme.accent }}>
                          {pact.partner?.display_name?.charAt(0)?.toUpperCase()}
                        </Text>
                      </View>
                      <View>
                        <Text variant="small" weight="semibold">{pact.partner?.display_name}</Text>
                        <Text variant="caption" muted>{goal}x por semana · {weeks} semanas</Text>
                      </View>
                    </View>
                    <View style={[styles.streakBadge, { backgroundColor: weeks >= 4 ? theme.accentBg : theme.border }]}>
                      <Text variant="caption" weight="bold" style={{ color: weeks >= 4 ? theme.accent : theme.textMuted }}>🔥 {weeks}sem</Text>
                    </View>
                  </View>
                  <View style={{ flexDirection: 'row', gap: spacing.sm }}>
                    <View style={[styles.pactProgress, { backgroundColor: theme.background, flex: 1 }]}>
                      <Text variant="caption" muted style={{ marginBottom: 4 }}>Você</Text>
                      <View style={{ flexDirection: 'row', gap: 4 }}>
                        {Array.from({ length: goal }).map((_, i) => (
                          <View key={i} style={[styles.pactDot, { backgroundColor: i < myDays ? theme.accent : theme.border }]} />
                        ))}
                      </View>
                    </View>
                    <View style={[styles.pactProgress, { backgroundColor: theme.background, flex: 1 }]}>
                      <Text variant="caption" muted style={{ marginBottom: 4 }}>{pact.partner?.display_name?.split(' ')[0]}</Text>
                      <View style={{ flexDirection: 'row', gap: 4 }}>
                        {Array.from({ length: goal }).map((_, i) => (
                          <View key={i} style={[styles.pactDot, { backgroundColor: i < partnerDays ? '#10B981' : theme.border }]} />
                        ))}
                      </View>
                    </View>
                  </View>
                </View>
              );
            })}
          </>
        )}

        {/* Criar pacto com amigo aceito que ainda não tem pact */}
        {accepted.filter((f) => !pacts.some((p: any) => p.partner?.id === f.id)).length > 0 && (
          <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border, marginBottom: spacing.md }, shadows.sm]}>
            <Text variant="label" muted style={{ marginBottom: spacing.sm }}>Propor ritmo em dupla</Text>
            {accepted.filter((f) => !pacts.some((p: any) => p.partner?.id === f.id)).map((f) => (
              <View key={f.friendship_id} style={[styles.friendRow, { paddingHorizontal: 0 }]}>
                <View style={[styles.avatar, { backgroundColor: theme.accentBg }]}>
                  <Text variant="caption" weight="bold" style={{ color: theme.accent }}>{f.display_name.charAt(0)}</Text>
                </View>
                <Text variant="small" style={{ flex: 1 }}>{f.display_name}</Text>
                {([2, 3, 5] as const).map((freq) => (
                  <Pressable
                    key={freq}
                    onPress={() => createPactMutation.mutate({ partnerId: f.id, freq })}
                    style={[styles.actionBtn, { backgroundColor: theme.border }]}
                  >
                    <Text variant="caption" weight="semibold" style={{ color: theme.text }}>{freq}x</Text>
                  </Pressable>
                ))}
              </View>
            ))}
          </View>
        )}

        {/* Ranking */}
        <View style={styles.sectionHeader}>
          <Text variant="label" muted>Ranking</Text>
          <View style={[styles.periodToggle, { backgroundColor: theme.border }]}>
            {(['week', 'month'] as Period[]).map((p) => (
              <Pressable
                key={p}
                onPress={() => setPeriod(p)}
                style={[
                  styles.periodBtn,
                  period === p && { backgroundColor: theme.surface, ...shadows.sm },
                ]}
              >
                <Text
                  variant="caption"
                  weight={period === p ? 'semibold' : 'regular'}
                  style={{ color: period === p ? theme.text : theme.textMuted }}
                >
                  {p === 'week' ? 'Semana' : 'Mês'}
                </Text>
              </Pressable>
            ))}
          </View>
        </View>

        <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }, shadows.sm]}>
          {rankingLoading ? (
            <ActivityIndicator color={theme.accent} style={{ padding: spacing.lg }} />
          ) : ranking.length === 0 ? (
            <Text variant="small" muted style={{ padding: spacing.md, textAlign: 'center' }}>
              Adicione amigos para ver o ranking.
            </Text>
          ) : (
            ranking.map((entry: RankingEntry & { rank: number }, idx: number) => {
              const isMe = entry.user_id === userId || entry.user_id === MOCK_USER_ID;
              const medal = idx < 3 ? medalColors[idx] : null;
              return (
                <View
                  key={entry.user_id}
                  style={[
                    styles.rankRow,
                    idx < ranking.length - 1 && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.border },
                    isMe && { backgroundColor: theme.accentBg },
                  ]}
                >
                  <View style={styles.rankLeft}>
                    <View style={[styles.rankBadge, { backgroundColor: medal ?? theme.border }]}>
                      <Text variant="caption" weight="bold" style={{ color: medal ? '#FFF' : theme.textMuted }}>
                        {idx + 1}
                      </Text>
                    </View>
                    <View style={[styles.avatar, { backgroundColor: theme.accentBg }]}>
                      <Text variant="caption" weight="bold" style={{ color: theme.accent }}>
                        {entry.display_name.charAt(0).toUpperCase()}
                      </Text>
                    </View>
                    <View>
                      <Text variant="small" weight={isMe ? 'bold' : 'medium'}>
                        {isMe ? 'Você' : entry.display_name}
                      </Text>
                      <Text variant="caption" muted>{entry.days_read}d lidos</Text>
                    </View>
                  </View>
                  <View style={styles.rankRight}>
                    <Text variant="heading" weight="bold" style={{ color: theme.accent }}>
                      {entry.pages_read}
                    </Text>
                    <Text variant="caption" muted>págs</Text>
                  </View>
                </View>
              );
            })
          )}
        </View>

        {/* Amigos lendo agora */}
        {friendsReading.length > 0 && (
          <>
            <Text variant="label" muted style={{ marginTop: spacing.lg, marginBottom: spacing.sm }}>
              Lendo agora
            </Text>
            <FlatList
              horizontal
              scrollEnabled
              showsHorizontalScrollIndicator={false}
              data={friendsReading}
              keyExtractor={(item) => item.id}
              contentContainerStyle={{ gap: spacing.sm, paddingRight: spacing.md }}
              renderItem={({ item }) => (
                <View style={[styles.readingCard, { backgroundColor: theme.surface, borderColor: theme.border }, shadows.sm]}>
                  <BookCover
                    url={item.edition?.cover_url}
                    title={item.edition?.title ?? ''}
                    width={64}
                    height={96}
                    borderRadius={radius.sm}
                  />
                  <View style={{ marginTop: spacing.sm }}>
                    <Text variant="caption" weight="semibold" numberOfLines={2} style={{ maxWidth: 80 }}>
                      {item.edition?.title}
                    </Text>
                    <Text variant="caption" muted numberOfLines={1} style={{ maxWidth: 80 }}>
                      {(item as any).profile?.display_name}
                    </Text>
                  </View>
                </View>
              )}
            />
          </>
        )}

        {/* Pedidos pendentes */}
        {pending.length > 0 && (
          <>
            <Text variant="label" muted style={{ marginTop: spacing.lg, marginBottom: spacing.sm }}>
              Pedidos recebidos
            </Text>
            <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
              {pending.map((f, idx) => (
                <View
                  key={f.friendship_id}
                  style={[
                    styles.friendRow,
                    idx < pending.length - 1 && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.border },
                  ]}
                >
                  <View style={[styles.avatar, { backgroundColor: theme.accentBg }]}>
                    <Text variant="caption" weight="bold" style={{ color: theme.accent }}>
                      {f.display_name.charAt(0).toUpperCase()}
                    </Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text variant="small" weight="semibold">{f.display_name}</Text>
                    <Text variant="caption" muted>@{f.username}</Text>
                  </View>
                  <View style={{ flexDirection: 'row', gap: spacing.sm }}>
                    <Pressable
                      onPress={() => acceptMutation.mutate(f.friendship_id)}
                      style={[styles.actionBtn, { backgroundColor: theme.accent }]}
                    >
                      <Text variant="caption" weight="bold" style={{ color: '#FFF' }}>Aceitar</Text>
                    </Pressable>
                    <Pressable
                      onPress={() => removeMutation.mutate(f.friendship_id)}
                      style={[styles.actionBtn, { backgroundColor: theme.border }]}
                    >
                      <Text variant="caption" weight="bold" style={{ color: theme.textMuted }}>Recusar</Text>
                    </Pressable>
                  </View>
                </View>
              ))}
            </View>
          </>
        )}

        {/* Lista de amigos */}
        {accepted.length > 0 && (
          <>
            <Text variant="label" muted style={{ marginTop: spacing.lg, marginBottom: spacing.sm }}>
              Meus amigos
            </Text>
            <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
              {accepted.map((f, idx) => (
                <View
                  key={f.friendship_id}
                  style={[
                    styles.friendRow,
                    idx < accepted.length - 1 && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.border },
                  ]}
                >
                  <View style={[styles.avatar, { backgroundColor: theme.accentBg }]}>
                    <Text variant="caption" weight="bold" style={{ color: theme.accent }}>
                      {f.display_name.charAt(0).toUpperCase()}
                    </Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text variant="small" weight="semibold">{f.display_name}</Text>
                    <Text variant="caption" muted>@{f.username}</Text>
                  </View>
                  <Pressable
                    onPress={() => removeMutation.mutate(f.friendship_id)}
                    style={[styles.actionBtn, { backgroundColor: theme.border }]}
                  >
                    <Text variant="caption" style={{ color: theme.textMuted }}>Remover</Text>
                  </Pressable>
                </View>
              ))}
            </View>
          </>
        )}

        {/* Buscar usuários */}
        <Text variant="label" muted style={{ marginTop: spacing.lg, marginBottom: spacing.sm }}>
          Buscar pessoas
        </Text>
        <View style={[styles.searchWrap, { backgroundColor: theme.surface, borderColor: theme.border }]}>
          <TextInput
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder="Nome ou @usuário..."
            placeholderTextColor={theme.textMuted}
            style={[styles.searchInput, { color: theme.text }]}
            autoCapitalize="none"
          />
        </View>

        {searchQuery.length >= 2 && (
          <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border, marginTop: spacing.sm }]}>
            {searching ? (
              <ActivityIndicator color={theme.accent} style={{ padding: spacing.md }} />
            ) : searchResults.length === 0 ? (
              <Text variant="small" muted style={{ padding: spacing.md, textAlign: 'center' }}>
                Nenhum resultado para "{searchQuery}"
              </Text>
            ) : (
              searchResults.map((user, idx) => {
                const alreadyFriend = existingIds.has(user.id);
                const isMe = user.id === userId || user.id === MOCK_USER_ID;
                return (
                  <View
                    key={user.id}
                    style={[
                      styles.friendRow,
                      idx < searchResults.length - 1 && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.border },
                    ]}
                  >
                    <View style={[styles.avatar, { backgroundColor: theme.accentBg }]}>
                      <Text variant="caption" weight="bold" style={{ color: theme.accent }}>
                        {user.display_name.charAt(0).toUpperCase()}
                      </Text>
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text variant="small" weight="semibold">{user.display_name}</Text>
                      <Text variant="caption" muted>@{user.username}</Text>
                    </View>
                    {!isMe && !alreadyFriend && (
                      <Pressable
                        onPress={() => addMutation.mutate(user.id)}
                        style={[styles.actionBtn, { backgroundColor: theme.accent }]}
                      >
                        <Text variant="caption" weight="bold" style={{ color: '#FFF' }}>Adicionar</Text>
                      </Pressable>
                    )}
                    {alreadyFriend && (
                      <Text variant="caption" muted>Amigo</Text>
                    )}
                  </View>
                );
              })
            )}
          </View>
        )}

        <View style={{ height: 100 }} />
      </ScrollView>
    </>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  content: { paddingHorizontal: spacing.lg, paddingTop: 56 },
  header: { marginBottom: spacing.lg },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.sm,
  },
  periodToggle: {
    flexDirection: 'row',
    borderRadius: radius.full,
    padding: 3,
  },
  periodBtn: {
    paddingHorizontal: spacing.md,
    paddingVertical: 5,
    borderRadius: radius.full,
  },
  card: {
    borderRadius: radius.xl,
    borderWidth: 1,
    overflow: 'hidden',
  },
  rankRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    paddingVertical: 14,
  },
  rankLeft: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  rankRight: { alignItems: 'flex-end' },
  rankBadge: {
    width: 24,
    height: 24,
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatar: {
    width: 36,
    height: 36,
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  friendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
  },
  actionBtn: {
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: 6,
    borderRadius: radius.lg,
  },
  readingCard: {
    borderRadius: radius.lg,
    borderWidth: 1,
    padding: spacing.sm,
    alignItems: 'flex-start',
  },
  searchWrap: {
    borderRadius: radius.xl,
    borderWidth: 1,
    paddingHorizontal: spacing.md,
    paddingVertical: 14,
  },
  searchInput: {
    fontSize: 15,
    fontWeight: '500',
  },
  streakBadge: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.full,
  },
  pactProgress: {
    padding: spacing.sm,
    borderRadius: radius.lg,
  },
  pactDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  groupsBtn: {
    paddingHorizontal: spacing.md,
    paddingVertical: 8,
    borderRadius: radius.full,
    borderWidth: 1,
  },
});
