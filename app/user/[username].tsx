import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Text } from '@/components/Text';
import { BookCover } from '@/components/BookCover';
import { useTheme } from '@/lib/use-theme';
import { radius, shadows, spacing } from '@/lib/theme';
import { getPublicLibrary } from '@/lib/api';

export default function UserLibraryScreen() {
  const { username } = useLocalSearchParams<{ username: string }>();
  const theme = useTheme();

  type PublicLibrary = { profile: { id: string; username: string; display_name: string }; reading: any[]; read: any[] };
  const { data, isLoading, error } = useQuery<PublicLibrary>({
    queryKey: ['public-library', username],
    queryFn: () => getPublicLibrary(username) as Promise<PublicLibrary>,
    enabled: !!username,
  });

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.background }} edges={['top', 'bottom']}>
      <Stack.Screen options={{ headerShown: false }} />

      <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing.lg, paddingVertical: spacing.sm }}>
        <Pressable
          onPress={() => router.back()}
          style={[styles.navBtn, { backgroundColor: theme.surface, borderColor: theme.border }, shadows.sm]}
        >
          <Ionicons name="arrow-back" size={20} color={theme.text} />
        </Pressable>
        <Text variant="heading" weight="bold" style={{ marginLeft: spacing.md }}>
          {data?.profile?.display_name ?? `@${username}`}
        </Text>
      </View>

      <ScrollView contentContainerStyle={{ padding: spacing.lg, paddingBottom: 100 }}>
        {isLoading && <Text variant="small" muted style={{ textAlign: 'center', marginTop: spacing.xxl }}>Carregando…</Text>}

        {error && (
          <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border, alignItems: 'center' }]}>
            <Text style={{ fontSize: 32 }}>🔒</Text>
            <Text variant="heading" weight="semibold" style={{ marginTop: spacing.sm }}>Biblioteca privada</Text>
            <Text variant="small" muted style={{ marginTop: spacing.xs }}>Este usuário não compartilhou sua biblioteca.</Text>
          </View>
        )}

        {data && (
          <>
            {/* Profile header */}
            <View style={[styles.profileCard, { backgroundColor: theme.surface, borderColor: theme.border }, shadows.sm]}>
              <View style={[styles.avatar, { backgroundColor: theme.accentBg }]}>
                <Text variant="title" weight="bold" style={{ color: theme.accent }}>
                  {data.profile.display_name?.charAt(0)?.toUpperCase()}
                </Text>
              </View>
              <View>
                <Text variant="heading" weight="bold">{data.profile.display_name}</Text>
                <Text variant="caption" muted>@{data.profile.username}</Text>
              </View>
            </View>

            {data.reading.length > 0 && (
              <>
                <Text variant="label" muted style={{ marginTop: spacing.lg, marginBottom: spacing.sm }}>Lendo agora</Text>
                {data.reading.map((book: any) => (
                  <View key={book.id} style={[styles.bookRow, { backgroundColor: theme.surface, borderColor: theme.border }, shadows.sm]}>
                    <BookCover url={book.edition?.cover_url} title={book.edition?.title ?? ''} width={48} height={72} borderRadius={radius.sm} />
                    <View style={{ flex: 1 }}>
                      <Text variant="small" weight="semibold" numberOfLines={2}>{book.edition?.title}</Text>
                      <Text variant="caption" muted numberOfLines={1}>{book.edition?.author}</Text>
                      {book.edition?.page_count && (
                        <Text variant="caption" muted>Pág. {book.current_page} de {book.edition.page_count}</Text>
                      )}
                    </View>
                  </View>
                ))}
              </>
            )}

            {data.read.length > 0 && (
              <>
                <Text variant="label" muted style={{ marginTop: spacing.lg, marginBottom: spacing.sm }}>Já lidos ({data.read.length})</Text>
                <View style={styles.grid}>
                  {data.read.map((book: any) => (
                    <View key={book.id} style={{ width: '30%' }}>
                      <BookCover url={book.edition?.cover_url} title={book.edition?.title ?? ''} width={100} height={150} borderRadius={radius.md} />
                      <Text variant="caption" weight="semibold" numberOfLines={2} style={{ marginTop: 4 }}>{book.edition?.title}</Text>
                    </View>
                  ))}
                </View>
              </>
            )}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  navBtn: { width: 40, height: 40, borderRadius: radius.full, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  card: { borderRadius: radius.xl, borderWidth: 1, padding: spacing.xl },
  profileCard: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, borderRadius: radius.xl, borderWidth: 1, padding: spacing.md },
  avatar: { width: 56, height: 56, borderRadius: radius.full, alignItems: 'center', justifyContent: 'center' },
  bookRow: { flexDirection: 'row', gap: spacing.md, borderRadius: radius.xl, borderWidth: 1, padding: spacing.sm, marginBottom: spacing.sm },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
});
