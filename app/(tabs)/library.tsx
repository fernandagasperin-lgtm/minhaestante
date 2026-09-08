import { useEffect, useState } from 'react';
import { FlatList, Modal, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Text } from '@/components/Text';
import { Button } from '@/components/Button';
import { BookCover } from '@/components/BookCover';
import { EmptyState } from '@/components/EmptyState';
import { useAuth } from '@/lib/auth-context';
import { useTheme } from '@/lib/use-theme';
import { radius, shadows, spacing } from '@/lib/theme';
import { createShelf, getLibrary, getShelves, updateLibraryOrder } from '@/lib/api';
import { Dimensions } from 'react-native';
import type { UserBook } from '@/types/database';

// 2-col grid: full width minus horizontal padding (2×24) and gap between columns (16), divided by 2
const COVER_WIDTH = Math.floor((Dimensions.get('window').width - 48 - 16 - 48) / 2);

type FilterKey = 'all' | 'reading' | 'want_to_read' | 'read' | 'loaned';

const FILTERS: { key: FilterKey; label: string }[] = [
  { key: 'all', label: 'Todos' },
  { key: 'reading', label: 'Lendo' },
  { key: 'want_to_read', label: 'Quero ler' },
  { key: 'read', label: 'Lidos' },
  { key: 'loaned', label: 'Emprestados' },
];

const STATUS_LABELS: Partial<Record<string, string>> = {
  reading: 'Lendo',
  want_to_read: 'Quero ler',
  read: 'Lido',
};

const TAB_BAR_HEIGHT = 96;

export default function Library() {
  const { session } = useAuth();
  const userId = session!.user.id;
  const theme = useTheme();
  const qc = useQueryClient();
  const [filter, setFilter] = useState<FilterKey>('all');
  const [selectedShelfId, setSelectedShelfId] = useState<string | null>(null);
  const [orderedWantToRead, setOrderedWantToRead] = useState<UserBook[]>([]);
  const [newShelfModal, setNewShelfModal] = useState(false);
  const [newShelfName, setNewShelfName] = useState('');
  const [newShelfIcon, setNewShelfIcon] = useState('📚');

  const { data: shelves = [] } = useQuery({
    queryKey: ['shelves', userId],
    queryFn: () => getShelves(userId),
  });

  const { data: books = [], isLoading } = useQuery({
    queryKey: ['library', userId, filter, selectedShelfId],
    queryFn: () => getLibrary(userId, filter === 'all' ? undefined : filter, selectedShelfId ?? undefined),
  });

  const shelfMutation = useMutation({
    mutationFn: () => createShelf(userId, newShelfName.trim(), newShelfIcon),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['shelves', userId] }); setNewShelfModal(false); setNewShelfName(''); },
  });

  useEffect(() => {
    if (filter === 'want_to_read') setOrderedWantToRead(books as UserBook[]);
  }, [books, filter]);

  const orderMutation = useMutation({
    mutationFn: (ids: string[]) => updateLibraryOrder(userId, ids),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['library', userId] }),
  });

  function moveItem(index: number, direction: -1 | 1) {
    const next = [...orderedWantToRead];
    const swapIdx = index + direction;
    if (swapIdx < 0 || swapIdx >= next.length) return;
    [next[index], next[swapIdx]] = [next[swapIdx], next[index]];
    setOrderedWantToRead(next);
    orderMutation.mutate(next.map((b) => b.id));
  }

  const displayBooks = filter === 'want_to_read' ? orderedWantToRead : (books as UserBook[]);

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.background }} edges={['top']}>
      <View style={{ paddingHorizontal: spacing.lg }}>
        <Text variant="display" weight="bold" style={{ marginTop: spacing.lg, marginBottom: spacing.sm, letterSpacing: -0.5 }}>
          Biblioteca
        </Text>

        {/* Seletor de estantes */}
        {shelves.length > 0 && (
          <FlatList
            horizontal
            data={[{ id: null as string | null, name: 'Todas', icon: '🗂' }, ...shelves.map((s) => ({ id: s.id as string | null, name: s.name, icon: s.icon }))]}
            keyExtractor={(item) => item.id ?? '__all__'}
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: spacing.xs, paddingBottom: spacing.xs }}
            renderItem={({ item }) => {
              const active = selectedShelfId === item.id;
              return (
                <Pressable
                  onPress={() => setSelectedShelfId(item.id)}
                  style={[styles.chip, active ? { backgroundColor: theme.accent, borderColor: theme.accent } : { backgroundColor: theme.surface, borderColor: theme.border }]}
                >
                  <Text variant="caption" style={{ marginRight: 4 }}>{item.icon}</Text>
                  <Text variant="caption" weight={active ? 'bold' : 'regular'} style={{ color: active ? '#FFF' : theme.text }}>
                    {item.name}
                  </Text>
                </Pressable>
              );
            }}
            ListFooterComponent={
              <Pressable onPress={() => setNewShelfModal(true)} style={[styles.chip, { backgroundColor: theme.surface, borderColor: theme.border, borderStyle: 'dashed' }]}>
                <Ionicons name="add" size={14} color={theme.textMuted} />
                <Text variant="caption" muted style={{ marginLeft: 2 }}>Nova estante</Text>
              </Pressable>
            }
          />
        )}

        {/* Filtros de status */}
        <FlatList
          horizontal
          data={FILTERS}
          keyExtractor={(item) => item.key}
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: spacing.sm, paddingBottom: spacing.md, paddingTop: spacing.xs }}
          renderItem={({ item }) => {
            const active = filter === item.key;
            return (
              <Pressable
                onPress={() => setFilter(item.key)}
                style={[
                  styles.chip,
                  active
                    ? { backgroundColor: theme.text, borderColor: theme.text }
                    : { backgroundColor: theme.surface, borderColor: theme.border },
                ]}
              >
                <Text
                  variant="caption"
                  weight="bold"
                  style={{ color: active ? '#FFF' : theme.textMuted }}
                >
                  {item.label}
                </Text>
              </Pressable>
            );
          }}
        />
      </View>

      {/* Modal nova estante */}
      <Modal visible={newShelfModal} transparent animationType="fade" onRequestClose={() => setNewShelfModal(false)}>
        <Pressable style={styles.modalOverlay} onPress={() => setNewShelfModal(false)}>
          <Pressable style={[styles.modalCard, { backgroundColor: theme.surface, borderColor: theme.border }, shadows.lg]} onPress={() => {}}>
            <Text variant="heading" weight="bold" style={{ marginBottom: spacing.md }}>Nova estante</Text>
            <View style={{ flexDirection: 'row', gap: spacing.sm, marginBottom: spacing.md }}>
              {['📚', '📱', '🎧', '🌍', '❤️', '⭐'].map((em) => (
                <Pressable key={em} onPress={() => setNewShelfIcon(em)} style={[styles.emojiBtn, newShelfIcon === em && { borderColor: theme.accent, backgroundColor: theme.accentBg }]}>
                  <Text style={{ fontSize: 20 }}>{em}</Text>
                </Pressable>
              ))}
            </View>
            <TextInput
              value={newShelfName}
              onChangeText={setNewShelfName}
              placeholder="Nome da estante"
              placeholderTextColor={theme.textMuted}
              style={[styles.input, { color: theme.text, borderColor: theme.border, backgroundColor: theme.background }]}
              autoFocus
            />
            <View style={{ flexDirection: 'row', gap: spacing.sm, marginTop: spacing.md }}>
              <Button label="Cancelar" variant="secondary" onPress={() => setNewShelfModal(false)} style={{ flex: 1 }} />
              <Button
                label="Criar"
                onPress={() => shelfMutation.mutate()}
                loading={shelfMutation.isPending}
                style={{ flex: 1 }}
              />
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      {!isLoading && displayBooks.length === 0 ? (
        <View style={{ flex: 1, paddingHorizontal: spacing.lg }}>
          <EmptyState
            title="Estante vazia"
            description="Busque um livro e adicione à sua biblioteca para começar."
            actionLabel="Buscar livro"
            onAction={() => router.push('/(tabs)/search')}
            icon="📚"
          />
        </View>
      ) : filter === 'want_to_read' ? (
        // Lista reordenável para "quero ler"
        <FlatList
          style={{ flex: 1 }}
          data={orderedWantToRead}
          keyExtractor={(item) => item.id}
          contentContainerStyle={{ paddingHorizontal: spacing.lg, paddingTop: spacing.sm, paddingBottom: TAB_BAR_HEIGHT, gap: spacing.sm }}
          renderItem={({ item, index }) => (
            <Pressable
              style={[styles.listRow, { backgroundColor: theme.surface, borderColor: theme.border }]}
              onPress={() => router.push({ pathname: '/book/[id]', params: { id: item.id } })}
            >
              <BookCover
                url={item.edition?.cover_url}
                title={item.edition?.title ?? ''}
                width={48}
                height={72}
                borderRadius={radius.sm}
              />
              <View style={{ flex: 1 }}>
                <Text variant="small" weight="semibold" numberOfLines={2} style={{ lineHeight: 18 }}>
                  {item.edition?.title}
                </Text>
                <Text variant="caption" muted numberOfLines={1} style={{ marginTop: 2 }}>
                  {item.edition?.author}
                </Text>
              </View>
              <View style={styles.orderBtns}>
                <Pressable
                  onPress={() => moveItem(index, -1)}
                  disabled={index === 0}
                  style={[styles.orderBtn, { opacity: index === 0 ? 0.3 : 1 }]}
                >
                  <Ionicons name="chevron-up" size={16} color={theme.textMuted} />
                </Pressable>
                <Pressable
                  onPress={() => moveItem(index, 1)}
                  disabled={index === orderedWantToRead.length - 1}
                  style={[styles.orderBtn, { opacity: index === orderedWantToRead.length - 1 ? 0.3 : 1 }]}
                >
                  <Ionicons name="chevron-down" size={16} color={theme.textMuted} />
                </Pressable>
              </View>
            </Pressable>
          )}
        />
      ) : (
        <FlatList
          key={`grid-${filter}`}
          style={{ flex: 1 }}
          data={displayBooks}
          keyExtractor={(item) => item.id}
          numColumns={2}
          columnWrapperStyle={{ gap: spacing.md, paddingHorizontal: spacing.lg }}
          contentContainerStyle={{ gap: spacing.lg, paddingTop: spacing.sm, paddingBottom: TAB_BAR_HEIGHT }}
          renderItem={({ item }) => {
            const statusLabel = STATUS_LABELS[item.status];
            const isReading = item.status === 'reading';
            return (
              <Pressable
                style={[styles.gridItem, { flex: 1 }]}
                onPress={() => router.push({ pathname: '/book/[id]', params: { id: item.id } })}
              >
                <View style={{ position: 'relative' }}>
                  <BookCover
                    url={item.edition?.cover_url}
                    title={item.edition?.title ?? ''}
                    width={COVER_WIDTH}
                    height={Math.round(COVER_WIDTH * 1.5)}
                    borderRadius={radius.md}
                  />
                  {statusLabel && (
                    <View style={[styles.statusBadge, { backgroundColor: 'rgba(255,255,255,0.88)' }]}>
                      {isReading && (
                        <View style={[styles.dot, { backgroundColor: theme.accent }]} />
                      )}
                      <Text variant="label" style={{ color: theme.text, fontSize: 9 }}>
                        {statusLabel}
                      </Text>
                    </View>
                  )}
                </View>
                <Text variant="small" weight="semibold" numberOfLines={2} style={{ marginTop: spacing.sm, lineHeight: 18 }}>
                  {item.edition?.title}
                </Text>
                <Text variant="caption" muted numberOfLines={1} style={{ marginTop: 2 }}>
                  {item.edition?.author}
                </Text>
              </Pressable>
            );
          }}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  chip: {
    paddingVertical: 8,
    paddingHorizontal: 16,
    borderRadius: radius.full,
    borderWidth: 1,
  },
  gridItem: {
    flexDirection: 'column',
  },
  statusBadge: {
    position: 'absolute',
    bottom: 8,
    left: 8,
    right: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 5,
    borderRadius: radius.sm,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  listRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.sm,
    borderRadius: radius.xl,
    borderWidth: 1,
  },
  orderBtns: {
    gap: 2,
  },
  orderBtn: {
    padding: 6,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.4)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.xl,
  },
  modalCard: {
    width: '100%',
    borderRadius: radius.xl,
    borderWidth: 1,
    padding: spacing.lg,
  },
  emojiBtn: {
    width: 40,
    height: 40,
    borderRadius: radius.md,
    borderWidth: 2,
    borderColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
  },
  input: {
    borderWidth: 1,
    borderRadius: radius.lg,
    padding: spacing.md,
    fontSize: 15,
  },
});
