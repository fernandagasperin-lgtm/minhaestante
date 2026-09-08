import { useState } from 'react';
import { Alert, Modal, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useQuery, useQueryClient, useMutation } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Text } from '@/components/Text';
import { BookCover } from '@/components/BookCover';
import { Button } from '@/components/Button';
import { ProgressBar } from '@/components/ProgressBar';
import { LogProgressSheet } from '@/components/LogProgressSheet';
import { ReviewSheet } from '@/components/ReviewSheet';
import { useAuth } from '@/lib/auth-context';
import { useTheme } from '@/lib/use-theme';
import { radius, shadows, spacing } from '@/lib/theme';
import { addLoan, finishBook, getFriendsWithBook, getShelves, getUserBook, logProgress, moveToShelf, rereadBook, returnLoan, updateWishItem } from '@/lib/api';

export default function BookDetail() {
  const params = useLocalSearchParams<{ id: string }>();
  const { session } = useAuth();
  const userId = session!.user.id;
  const queryClient = useQueryClient();
  const theme = useTheme();
  const [sheetOpen, setSheetOpen] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [shelfModalOpen, setShelfModalOpen] = useState(false);
  const [loanModalOpen, setLoanModalOpen] = useState(false);
  const [loanTo, setLoanTo] = useState('');
  const [loanDue, setLoanDue] = useState('');
  const [wishPriority, setWishPriority] = useState<1 | 2 | 3 | null>(null);
  const [buyUrl, setBuyUrl] = useState('');

  const userBookQuery = useQuery({
    queryKey: ['user-book', params.id],
    queryFn: () => getUserBook(params.id),
  });

  function invalidateAfterChange() {
    queryClient.invalidateQueries({ queryKey: ['user-book', params.id] });
    queryClient.invalidateQueries({ queryKey: ['currently-reading', userId] });
    queryClient.invalidateQueries({ queryKey: ['recent-activity', userId] });
    queryClient.invalidateQueries({ queryKey: ['reading-days', userId] });
    queryClient.invalidateQueries({ queryKey: ['library', userId] });
  }

  const logMutation = useMutation({
    mutationFn: (newPage: number) => logProgress({ userBookId: userBookQuery.data!.id, newPage }),
    onSuccess: () => { setSheetOpen(false); invalidateAfterChange(); },
  });

  const finishMutation = useMutation({
    mutationFn: () => finishBook(userBookQuery.data!.id),
    onSuccess: () => { invalidateAfterChange(); setReviewOpen(true); },
  });

  const rereadMutation = useMutation({
    mutationFn: () => rereadBook(userBookQuery.data!.id),
    onSuccess: () => invalidateAfterChange(),
  });

  const userBook = userBookQuery.data;

  const { data: friendsWithBook = [] } = useQuery({
    queryKey: ['friends-with-book', userId, userBook?.edition_id],
    queryFn: () => getFriendsWithBook(userId, userBook!.edition_id),
    enabled: !!userBook?.edition_id,
  });

  const { data: shelves = [] } = useQuery({
    queryKey: ['shelves', userId],
    queryFn: () => getShelves(userId),
  });

  const shelfMutation = useMutation({
    mutationFn: (shelfId: string | null) => moveToShelf(userBook!.id, shelfId),
    onSuccess: () => { invalidateAfterChange(); setShelfModalOpen(false); },
  });

  const wishMutation = useMutation({
    mutationFn: (params: { wish_priority?: 1 | 2 | 3 | null; buy_url?: string | null }) => updateWishItem(userBook!.id, params),
    onSuccess: invalidateAfterChange,
  });

  const loanMutation = useMutation({
    mutationFn: () => addLoan(userBook!.id, { loan_to: loanTo, loan_due_date: loanDue || null }),
    onSuccess: () => { invalidateAfterChange(); setLoanModalOpen(false); setLoanTo(''); setLoanDue(''); },
  });

  const returnMutation = useMutation({
    mutationFn: () => returnLoan(userBook!.id),
    onSuccess: invalidateAfterChange,
  });

  if (!userBook) return <SafeAreaView style={{ flex: 1, backgroundColor: theme.background }} />;

  const progress = userBook.edition?.page_count
    ? userBook.current_page / userBook.edition.page_count
    : null;

  const progressPct = progress != null ? Math.round(progress * 100) : null;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.background }} edges={['top', 'bottom']}>
      <Stack.Screen options={{ headerShown: false }} />

      {/* Top nav */}
      <View style={styles.topNav}>
        <Pressable
          onPress={() => router.back()}
          style={[styles.navBtn, { backgroundColor: theme.surface, borderColor: theme.border }, shadows.sm]}
        >
          <Ionicons name="arrow-back" size={20} color={theme.text} />
        </Pressable>
      </View>

      <ScrollView
        contentContainerStyle={{ paddingHorizontal: spacing.lg, paddingBottom: spacing.xxl }}
        showsVerticalScrollIndicator={false}
      >
        {/* Book header card */}
        <View style={[styles.headerCard, { backgroundColor: theme.surface, borderColor: theme.border }, shadows.sm]}>
          <BookCover
            url={userBook.edition?.cover_url}
            title={userBook.edition?.title ?? ''}
            width={80}
            height={120}
            borderRadius={radius.md}
          />
          <View style={{ flex: 1 }}>
            {userBook.status !== 'read' && (
              <View style={[styles.statusBadge, { backgroundColor: theme.accentBg }]}>
                <Text variant="label" style={{ color: theme.accent, fontSize: 9 }}>
                  {statusLabel(userBook.status)}
                </Text>
              </View>
            )}
            {userBook.status === 'read' && (
              <View style={[styles.statusBadge, { backgroundColor: theme.surface, borderWidth: 1, borderColor: theme.border }]}>
                <Text variant="label" style={{ color: theme.textMuted, fontSize: 9 }}>
                  Lido
                </Text>
              </View>
            )}
            <Text variant="heading" weight="semibold" numberOfLines={3} style={{ marginTop: spacing.xs, letterSpacing: -0.2, lineHeight: 22 }}>
              {userBook.edition?.title}
            </Text>
            <Text variant="caption" muted style={{ marginTop: 4 }}>
              {userBook.edition?.author}
            </Text>
          </View>
        </View>

        {/* Progress stats */}
        {userBook.status !== 'read' && (
          <View style={styles.statsRow}>
            <View style={[styles.statCard, { backgroundColor: theme.surface, borderColor: theme.border }, shadows.sm]}>
              <Text variant="label" muted style={{ marginBottom: spacing.xs }}>Progresso</Text>
              <Text variant="title" weight="bold" style={{ letterSpacing: -0.5 }}>
                {progressPct != null ? `${progressPct}%` : '—'}
              </Text>
              <Text variant="caption" muted style={{ marginTop: 2 }}>
                Pág. {userBook.current_page}
                {userBook.edition?.page_count ? ` de ${userBook.edition.page_count}` : ''}
              </Text>
              {progress != null && (
                <View style={{ marginTop: spacing.sm }}>
                  <ProgressBar progress={progress} height={4} />
                </View>
              )}
            </View>

            <View style={[styles.statCard, { backgroundColor: theme.surface, borderColor: theme.border }, shadows.sm]}>
              <Text variant="label" muted style={{ marginBottom: spacing.xs }}>Posse</Text>
              <Text variant="small" weight="semibold" numberOfLines={2} style={{ marginTop: spacing.xs }}>
                {ownershipLabel(userBook.ownership)}
              </Text>
            </View>
          </View>
        )}

        {/* Actions */}
        {userBook.status !== 'read' && (
          <View style={styles.actions}>
            <Button label="Registrar leitura" onPress={() => setSheetOpen(true)} />
            <Button
              label="Terminei o livro"
              variant="secondary"
              onPress={() => finishMutation.mutate()}
              loading={finishMutation.isPending}
            />
          </View>
        )}

        {userBook.status === 'read' && (
          <>
            <View style={[styles.readBadge, { backgroundColor: theme.accentBg }]}>
              <Ionicons name="checkmark-circle" size={20} color={theme.accent} />
              <Text variant="small" weight="semibold" style={{ color: theme.accent, marginLeft: spacing.sm }}>
                Você terminou este livro
              </Text>
            </View>
            <Button
              label="Reler este livro"
              variant="secondary"
              onPress={() => rereadMutation.mutate()}
              loading={rereadMutation.isPending}
              style={{ marginBottom: spacing.md }}
            />
          </>
        )}

        {/* Estante */}
        <Pressable
          onPress={() => setShelfModalOpen(true)}
          style={[styles.rowCard, { backgroundColor: theme.surface, borderColor: theme.border }, shadows.sm]}
        >
          <Text variant="caption" muted>Estante</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.xs }}>
            <Text variant="small" weight="semibold">
              {userBook.shelf ? `${userBook.shelf.icon} ${userBook.shelf.name}` : '📚 Geral'}
            </Text>
            <Ionicons name="chevron-forward" size={14} color={theme.textMuted} />
          </View>
        </Pressable>

        {/* Lista de desejos */}
        {userBook.status === 'want_to_read' && (
          <View style={[styles.card2, { backgroundColor: theme.surface, borderColor: theme.border }, shadows.sm]}>
            <Text variant="label" muted style={{ marginBottom: spacing.sm }}>Lista de desejos</Text>
            <Text variant="caption" muted style={{ marginBottom: 6 }}>Prioridade</Text>
            <View style={{ flexDirection: 'row', gap: spacing.sm, marginBottom: spacing.md }}>
              {([1, 2, 3] as const).map((p) => {
                const label = p === 1 ? 'Alta' : p === 2 ? 'Média' : 'Baixa';
                const current = wishPriority ?? userBook.wish_priority;
                const active = current === p;
                return (
                  <Pressable
                    key={p}
                    onPress={() => { setWishPriority(p); wishMutation.mutate({ wish_priority: p }); }}
                    style={[styles.priorityBtn, active ? { backgroundColor: theme.accent, borderColor: theme.accent } : { backgroundColor: theme.surface, borderColor: theme.border }]}
                  >
                    <Text variant="caption" weight={active ? 'bold' : 'regular'} style={{ color: active ? '#FFF' : theme.textMuted }}>{label}</Text>
                  </Pressable>
                );
              })}
            </View>
            <Text variant="caption" muted style={{ marginBottom: 6 }}>Link de compra</Text>
            <TextInput
              value={buyUrl || userBook.buy_url || ''}
              onChangeText={setBuyUrl}
              onEndEditing={() => { if (buyUrl !== (userBook.buy_url ?? '')) wishMutation.mutate({ buy_url: buyUrl || null }); }}
              placeholder="https://..."
              placeholderTextColor={theme.textMuted}
              style={[styles.input, { color: theme.text, borderColor: theme.border, backgroundColor: theme.background }]}
              keyboardType="url"
              autoCapitalize="none"
            />
          </View>
        )}

        {/* Empréstimos */}
        {userBook.ownership === 'loaned' && !userBook.loan_returned_at && (
          <View style={[styles.card2, { backgroundColor: theme.surface, borderColor: theme.border }, shadows.sm]}>
            <Text variant="label" muted style={{ marginBottom: spacing.sm }}>Empréstimo</Text>
            {userBook.loan_to ? (
              <>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: spacing.xs }}>
                  <Text variant="caption" muted>Para</Text>
                  <Text variant="small" weight="semibold">{userBook.loan_to}</Text>
                </View>
                {userBook.loan_due_date && (
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: spacing.md }}>
                    <Text variant="caption" muted>Prazo</Text>
                    <Text variant="small" weight="semibold">{formatDate(userBook.loan_due_date)}</Text>
                  </View>
                )}
                <Button label="Marcar como devolvido" variant="secondary" onPress={() => returnMutation.mutate()} loading={returnMutation.isPending} />
              </>
            ) : (
              <Button label="Registrar empréstimo" onPress={() => setLoanModalOpen(true)} />
            )}
          </View>
        )}
        {userBook.ownership !== 'loaned' && userBook.status !== 'want_to_read' && (
          <Pressable
            onPress={() => setLoanModalOpen(true)}
            style={[styles.rowCard, { backgroundColor: theme.surface, borderColor: theme.border }, shadows.sm]}
          >
            <Text variant="caption" muted>Emprestar este livro</Text>
            <Ionicons name="arrow-forward" size={14} color={theme.textMuted} />
          </Pressable>
        )}

        {/* Amigos que leram / estão lendo */}
        {friendsWithBook.length > 0 && (
          <View style={[styles.friendsSection, { backgroundColor: theme.surface, borderColor: theme.border }, shadows.sm]}>
            <Text variant="label" muted style={{ marginBottom: spacing.sm }}>
              Amigos com este livro
            </Text>
            {friendsWithBook.map((f, idx) => (
              <View
                key={f.profile.id}
                style={[
                  styles.friendRow,
                  idx < friendsWithBook.length - 1 && { borderBottomWidth: 1, borderBottomColor: theme.border },
                ]}
              >
                <View style={[styles.avatar, { backgroundColor: theme.accentBg }]}>
                  <Text variant="caption" weight="bold" style={{ color: theme.accent }}>
                    {f.profile.display_name.charAt(0).toUpperCase()}
                  </Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text variant="small" weight="semibold">{f.profile.display_name}</Text>
                  <Text variant="caption" muted>@{f.profile.username}</Text>
                </View>
                <View style={[styles.statusPill, { backgroundColor: f.status === 'reading' ? theme.accentBg : theme.border }]}>
                  <Text variant="caption" weight="semibold" style={{ color: f.status === 'reading' ? theme.accent : theme.textMuted }}>
                    {f.status === 'reading' ? 'Lendo' : f.status === 'read' ? 'Leu' : 'Quer ler'}
                  </Text>
                </View>
              </View>
            ))}
          </View>
        )}
        {/* Fotografar página */}
        <Pressable
          onPress={() => router.push('/scan/page' as any)}
          style={[styles.rowCard, { backgroundColor: theme.surface, borderColor: theme.border }, shadows.sm]}
        >
          <Text variant="caption" muted>📷 Fotografar página e extrair texto</Text>
          <Ionicons name="arrow-forward" size={14} color={theme.textMuted} />
        </Pressable>
      </ScrollView>

      {/* Modal: selecionar estante */}
      <Modal visible={shelfModalOpen} transparent animationType="fade" onRequestClose={() => setShelfModalOpen(false)}>
        <Pressable style={modalStyles.overlay} onPress={() => setShelfModalOpen(false)}>
          <Pressable style={[modalStyles.card, { backgroundColor: theme.surface, borderColor: theme.border }, shadows.lg]} onPress={() => {}}>
            <Text variant="heading" weight="bold" style={{ marginBottom: spacing.md }}>Mover para estante</Text>
            <Pressable
              onPress={() => shelfMutation.mutate(null)}
              style={[modalStyles.shelfRow, { borderBottomWidth: 1, borderBottomColor: theme.border }]}
            >
              <Text style={{ fontSize: 20 }}>📚</Text>
              <Text variant="small" weight={!userBook.shelf_id ? 'bold' : 'regular'}>Geral</Text>
              {!userBook.shelf_id && <Ionicons name="checkmark" size={16} color={theme.accent} />}
            </Pressable>
            {shelves.map((s) => (
              <Pressable
                key={s.id}
                onPress={() => shelfMutation.mutate(s.id)}
                style={[modalStyles.shelfRow, { borderBottomWidth: 1, borderBottomColor: theme.border }]}
              >
                <Text style={{ fontSize: 20 }}>{s.icon}</Text>
                <Text variant="small" weight={userBook.shelf_id === s.id ? 'bold' : 'regular'} style={{ flex: 1 }}>{s.name}</Text>
                {userBook.shelf_id === s.id && <Ionicons name="checkmark" size={16} color={theme.accent} />}
              </Pressable>
            ))}
          </Pressable>
        </Pressable>
      </Modal>

      {/* Modal: registrar empréstimo */}
      <Modal visible={loanModalOpen} transparent animationType="fade" onRequestClose={() => setLoanModalOpen(false)}>
        <Pressable style={modalStyles.overlay} onPress={() => setLoanModalOpen(false)}>
          <Pressable style={[modalStyles.card, { backgroundColor: theme.surface, borderColor: theme.border }, shadows.lg]} onPress={() => {}}>
            <Text variant="heading" weight="bold" style={{ marginBottom: spacing.md }}>Registrar empréstimo</Text>
            <Text variant="caption" muted style={{ marginBottom: 6 }}>Para quem</Text>
            <TextInput
              value={loanTo}
              onChangeText={setLoanTo}
              placeholder="Nome da pessoa"
              placeholderTextColor={theme.textMuted}
              style={[styles.input, { color: theme.text, borderColor: theme.border, backgroundColor: theme.background, marginBottom: spacing.md }]}
            />
            <Text variant="caption" muted style={{ marginBottom: 6 }}>Prazo de devolução (opcional)</Text>
            <TextInput
              value={loanDue}
              onChangeText={setLoanDue}
              placeholder="AAAA-MM-DD"
              placeholderTextColor={theme.textMuted}
              style={[styles.input, { color: theme.text, borderColor: theme.border, backgroundColor: theme.background, marginBottom: spacing.md }]}
            />
            <View style={{ flexDirection: 'row', gap: spacing.sm }}>
              <Button label="Cancelar" variant="secondary" onPress={() => setLoanModalOpen(false)} style={{ flex: 1 }} />
              <Button label="Salvar" onPress={() => loanMutation.mutate()} loading={loanMutation.isPending} style={{ flex: 1 }} />
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      <LogProgressSheet
        visible={sheetOpen}
        currentPage={userBook.current_page}
        totalPages={userBook.edition?.page_count ?? null}
        onClose={() => setSheetOpen(false)}
        onSubmit={(page) => logMutation.mutate(page)}
        submitting={logMutation.isPending}
      />

      <ReviewSheet
        visible={reviewOpen}
        userBookId={userBook.id}
        userId={userId}
        onClose={() => setReviewOpen(false)}
      />
    </SafeAreaView>
  );
}

function formatDate(date: string) {
  try {
    return new Date(date).toLocaleDateString('pt-BR');
  } catch {
    return date;
  }
}

const modalStyles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.4)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.xl,
  },
  card: {
    width: '100%',
    borderRadius: radius.xl,
    borderWidth: 1,
    padding: spacing.lg,
  },
  shelfRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.sm + 2,
  },
});

function statusLabel(status: string) {
  switch (status) {
    case 'reading': return 'Lendo';
    case 'want_to_read': return 'Quero ler';
    default: return status;
  }
}

function ownershipLabel(ownership: string) {
  switch (ownership) {
    case 'owned': return 'Meu exemplar';
    case 'borrowed': return 'Peguei emprestado';
    case 'loaned': return 'Emprestado';
    default: return 'Sem exemplar';
  }
}

const styles = StyleSheet.create({
  topNav: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  navBtn: {
    width: 44,
    height: 44,
    borderRadius: radius.full,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerCard: {
    flexDirection: 'row',
    gap: spacing.md,
    padding: spacing.md,
    borderRadius: radius.xl,
    borderWidth: 1,
    marginBottom: spacing.md,
  },
  statusBadge: {
    alignSelf: 'flex-start',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radius.xs,
    marginBottom: spacing.xs,
  },
  statsRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  statCard: {
    flex: 1,
    padding: spacing.md,
    borderRadius: radius.xl,
    borderWidth: 1,
  },
  actions: {
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  readBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: spacing.md,
    borderRadius: radius.lg,
    marginBottom: spacing.md,
  },
  friendsSection: {
    borderRadius: radius.xl,
    borderWidth: 1,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  friendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.sm,
  },
  avatar: {
    width: 32,
    height: 32,
    borderRadius: radius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.full,
  },
  rowCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderRadius: radius.xl,
    borderWidth: 1,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 4,
    marginBottom: spacing.sm,
  },
  card2: {
    borderRadius: radius.xl,
    borderWidth: 1,
    padding: spacing.md,
    marginBottom: spacing.sm,
  },
  priorityBtn: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 8,
    borderRadius: radius.lg,
    borderWidth: 1,
  },
  input: {
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: spacing.sm + 4,
    fontSize: 14,
  },
});
