import { useState } from 'react';
import { FlatList, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useQuery, useQueryClient, useMutation } from '@tanstack/react-query';
import { Screen } from '@/components/Screen';
import { Text } from '@/components/Text';
import { BookCover } from '@/components/BookCover';
import { ProgressBar } from '@/components/ProgressBar';
import { Button } from '@/components/Button';
import { EmptyState } from '@/components/EmptyState';
import { LogProgressSheet } from '@/components/LogProgressSheet';
import { useAuth } from '@/lib/auth-context';
import { useTheme } from '@/lib/use-theme';
import { radius, shadows, spacing } from '@/lib/theme';
import {
  getCurrentlyReading,
  getRecentActivity,
  getReadingDaysThisWeek,
  logProgress,
  markReadToday,
} from '@/lib/api';
import type { UserBook } from '@/types/database';

const WEEK_DAYS = ['S', 'T', 'Q', 'Q', 'S', 'S', 'D'];

export default function Home() {
  const { session } = useAuth();
  const userId = session!.user.id;
  const queryClient = useQueryClient();
  const theme = useTheme();
  const [sheetBook, setSheetBook] = useState<UserBook | null>(null);

  const { data: reading = [], isLoading } = useQuery({
    queryKey: ['currently-reading', userId],
    queryFn: () => getCurrentlyReading(userId),
  });

  const { data: activity = [] } = useQuery({
    queryKey: ['recent-activity', userId],
    queryFn: () => getRecentActivity(userId, 5),
  });

  const { data: readDays = [] } = useQuery({
    queryKey: ['reading-days', userId],
    queryFn: () => getReadingDaysThisWeek(userId),
  });

  const logMutation = useMutation({
    mutationFn: (newPage: number) => logProgress({ userBookId: sheetBook!.id, newPage }),
    onSuccess: () => {
      setSheetBook(null);
      queryClient.invalidateQueries({ queryKey: ['currently-reading', userId] });
      queryClient.invalidateQueries({ queryKey: ['recent-activity', userId] });
      queryClient.invalidateQueries({ queryKey: ['reading-days', userId] });
      queryClient.invalidateQueries({ queryKey: ['library', userId] });
    },
  });

  const readTodayMutation = useMutation({
    mutationFn: (book: UserBook) => markReadToday({ userBookId: book.id }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['currently-reading', userId] });
      queryClient.invalidateQueries({ queryKey: ['recent-activity', userId] });
      queryClient.invalidateQueries({ queryKey: ['reading-days', userId] });
    },
  });

  const primary = reading[0];
  const others = reading.slice(1);

  if (isLoading) return <Screen />;

  // Build week bar data: Mon–Sun, index 0 = monday
  const today = new Date();
  const dayOfWeek = today.getDay(); // 0=sun
  const mondayOffset = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  const weekDates = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(today);
    d.setDate(today.getDate() + mondayOffset + i);
    return d.toISOString().slice(0, 10);
  });

  return (
    <Screen scrollable>
      {/* Header */}
      <View style={styles.header}>
        <View>
          <Text variant="display" weight="bold" style={{ letterSpacing: -0.5 }}>
            {greeting()}
          </Text>
          <Text variant="small" muted style={{ marginTop: 2 }}>
            {primary ? 'Continue de onde parou.' : 'O que você está lendo?'}
          </Text>
        </View>
      </View>

      {!primary ? (
        <EmptyState
          title="Sua estante está esperando"
          description="Adicione o livro que está lendo agora e comece a acompanhar sua leitura."
          actionLabel="Buscar um livro"
          onAction={() => router.push('/(tabs)/search')}
          icon="📖"
        />
      ) : (
        <>
          {/* Continue reading card */}
          <View style={styles.sectionHeader}>
            <Text variant="label" muted>Continue lendo</Text>
            {primary.edition?.page_count ? (
              <View style={[styles.badge, { backgroundColor: theme.accentBg }]}>
                <Text variant="label" style={{ color: theme.accent }}>
                  {Math.round((primary.current_page / primary.edition.page_count) * 100)}%
                </Text>
              </View>
            ) : null}
          </View>

          <Pressable
            style={[styles.primaryCard, { backgroundColor: theme.surface, borderColor: theme.border }, shadows.sm]}
            onPress={() => router.push({ pathname: '/book/[id]', params: { id: primary.id } })}
          >
            <View style={styles.primaryCardInner}>
              <BookCover
                url={primary.edition?.cover_url}
                title={primary.edition?.title ?? ''}
                width={92}
                height={138}
                borderRadius={radius.md}
              />
              <View style={styles.cardInfo}>
                <Text variant="heading" weight="semibold" numberOfLines={2} style={{ letterSpacing: -0.3 }}>
                  {primary.edition?.title}
                </Text>
                <Text variant="small" muted style={{ marginTop: 4, marginBottom: spacing.md }}>
                  {primary.edition?.author}
                </Text>
                {primary.edition?.page_count ? (
                  <>
                    <ProgressBar progress={primary.current_page / primary.edition.page_count} height={5} />
                    <Text variant="caption" muted style={{ marginTop: spacing.xs }}>
                      Página {primary.current_page} / {primary.edition.page_count}
                    </Text>
                  </>
                ) : (
                  <Text variant="caption" muted>Página {primary.current_page}</Text>
                )}
              </View>
            </View>

            <View style={styles.primaryCardActions}>
              <Pressable
                style={[styles.logBtn, { backgroundColor: theme.text }]}
                onPress={() => setSheetBook(primary)}
              >
                <Text variant="small" weight="semibold" style={{ color: '#FFF' }}>
                  Registrar leitura
                </Text>
              </Pressable>
              <Pressable
                style={[styles.secondaryBtn, { borderColor: theme.border }]}
                onPress={() => readTodayMutation.mutate(primary)}
              >
                <Text variant="small" weight="semibold" style={{ color: theme.textMuted }}>
                  Só li hoje
                </Text>
              </Pressable>
            </View>
          </Pressable>

          {(logMutation.isError || readTodayMutation.isError) && (
            <Text variant="caption" style={{ color: theme.disliked, textAlign: 'center', marginTop: spacing.xs }}>
              Não foi possível registrar agora. Tente de novo.
            </Text>
          )}

          {/* Secondary books */}
          {others.length > 0 && (
            <View style={{ marginTop: spacing.lg }}>
              <Text variant="label" muted style={{ marginBottom: spacing.sm }}>
                Também lendo
              </Text>
              <FlatList
                horizontal
                data={others}
                keyExtractor={(item) => item.id}
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ gap: spacing.sm }}
                renderItem={({ item }) => (
                  <Pressable onPress={() => setSheetBook(item)}>
                    <BookCover
                      url={item.edition?.cover_url}
                      title={item.edition?.title ?? ''}
                      width={64}
                      height={96}
                      borderRadius={radius.sm}
                    />
                  </Pressable>
                )}
              />
            </View>
          )}

          {/* Weekly activity */}
          <View style={[styles.weekCard, { backgroundColor: theme.surface, borderColor: theme.border }, shadows.sm]}>
            <Text variant="label" muted style={{ marginBottom: spacing.md }}>
              Esta semana
            </Text>
            <View style={styles.weekBars}>
              {weekDates.map((date, i) => {
                const read = readDays.includes(date);
                const isToday = date === today.toISOString().slice(0, 10);
                return (
                  <View key={date} style={styles.weekBarCol}>
                    <View style={[styles.weekBarTrack, { backgroundColor: theme.border }]}>
                      {read && (
                        <View style={[styles.weekBarFill, { backgroundColor: theme.accent }]} />
                      )}
                    </View>
                    <Text
                      variant="label"
                      style={{
                        color: isToday ? theme.accent : theme.textMuted,
                        fontSize: 9,
                        marginTop: spacing.xs,
                      }}
                    >
                      {WEEK_DAYS[i]}
                    </Text>
                  </View>
                );
              })}
            </View>
          </View>

          {/* Recent activity */}
          {activity.length > 0 && (
            <>
              <Text variant="label" muted style={{ marginTop: spacing.lg, marginBottom: spacing.sm }}>
                Atividade recente
              </Text>
              <View style={[styles.activityCard, { borderColor: theme.border }]}>
                {activity.map((item, idx) => (
                  <View
                    key={item.id}
                    style={[
                      styles.activityRow,
                      idx < activity.length - 1 && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: theme.border },
                    ]}
                  >
                    <Text variant="small" weight="medium">{formatDay(item.created_at)}</Text>
                    <Text variant="small" muted>
                      {item.pages_read > 0 ? `+${item.pages_read} páginas` : 'Marcou leitura'}
                    </Text>
                  </View>
                ))}
              </View>
            </>
          )}
        </>
      )}
    </Screen>
  );
}

function greeting() {
  const h = new Date().getHours();
  if (h < 12) return 'Bom dia';
  if (h < 18) return 'Boa tarde';
  return 'Boa noite';
}

function formatDay(iso: string) {
  const date = new Date(iso);
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();
  if (sameDay(date, today)) return 'Hoje';
  if (sameDay(date, yesterday)) return 'Ontem';
  return date.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' });
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    marginTop: spacing.lg,
    marginBottom: spacing.lg,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.sm,
  },
  badge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.full,
  },
  primaryCard: {
    borderRadius: radius.xl,
    borderWidth: 1,
    padding: spacing.md,
    marginBottom: spacing.sm,
  },
  primaryCardInner: {
    flexDirection: 'row',
    gap: spacing.md,
    marginBottom: spacing.md,
  },
  cardInfo: {
    flex: 1,
    justifyContent: 'center',
  },
  primaryCardActions: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  logBtn: {
    flex: 1,
    height: 46,
    borderRadius: radius.lg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryBtn: {
    width: 100,
    height: 46,
    borderRadius: radius.lg,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  weekCard: {
    borderRadius: radius.xl,
    borderWidth: 1,
    padding: spacing.md,
    marginTop: spacing.lg,
  },
  weekBars: {
    flexDirection: 'row',
    gap: spacing.xs,
    alignItems: 'flex-end',
  },
  weekBarCol: {
    flex: 1,
    alignItems: 'center',
  },
  weekBarTrack: {
    width: '100%',
    height: 56,
    borderRadius: radius.sm,
    overflow: 'hidden',
    justifyContent: 'flex-end',
  },
  weekBarFill: {
    width: '100%',
    height: '100%',
    borderRadius: radius.sm,
  },
  activityCard: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radius.lg,
    overflow: 'hidden',
  },
  activityRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm + 2,
  },
});
