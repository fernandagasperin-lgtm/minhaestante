import { useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useQuery, useQueryClient, useMutation } from '@tanstack/react-query';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Text } from '@/components/Text';
import { BookCover } from '@/components/BookCover';
import { Button } from '@/components/Button';
import { useAuth } from '@/lib/auth-context';
import { useTheme } from '@/lib/use-theme';
import { radius, shadows, spacing } from '@/lib/theme';
import { addToLibrary, findOrCreateEdition, getEditionByIsbn, getUserBookByEdition } from '@/lib/api';
import type { BookSearchResult } from '@/lib/books-provider';

// Esta tela NUNCA cria work/edition só por ser aberta — mostra o resultado bruto
// da API. O registro só nasce quando o usuário toca "Estou lendo" ou "Quero ler".
export default function BookPreview() {
  const params = useLocalSearchParams<{ payload: string }>();
  const result = useMemo<BookSearchResult>(() => JSON.parse(params.payload), [params.payload]);
  const { session } = useAuth();
  const userId = session!.user.id;
  const theme = useTheme();
  const queryClient = useQueryClient();

  const existingEditionQuery = useQuery({
    queryKey: ['edition-by-isbn', result.isbn],
    queryFn: () => getEditionByIsbn(result.isbn!),
    enabled: !!result.isbn,
  });

  const existingEdition = existingEditionQuery.data;

  const existingUserBookQuery = useQuery({
    queryKey: ['user-book-by-edition', userId, existingEdition?.id],
    queryFn: () => getUserBookByEdition(userId, existingEdition!.id),
    enabled: !!existingEdition,
  });

  const addMutation = useMutation({
    mutationFn: async (status: 'want_to_read' | 'reading') => {
      const editionId = existingEdition?.id ?? (await findOrCreateEdition(result));
      return addToLibrary({ editionId, userId, status });
    },
    onSuccess: (userBook) => {
      queryClient.invalidateQueries({ queryKey: ['currently-reading', userId] });
      queryClient.invalidateQueries({ queryKey: ['library', userId] });
      router.replace({ pathname: '/book/[id]', params: { id: userBook.id } });
    },
  });

  const alreadyInLibrary = existingUserBookQuery.data;

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.background }} edges={['top', 'bottom']}>
      <Stack.Screen options={{ headerShown: false }} />

      {/* Back button */}
      <View style={styles.topNav}>
        <Pressable
          onPress={() => router.back()}
          style={[styles.backBtn, { backgroundColor: theme.surface, borderColor: theme.border }, shadows.sm]}
        >
          <Ionicons name="arrow-back" size={20} color={theme.text} />
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {/* Cover */}
        <View style={styles.coverWrap}>
          <BookCover
            url={result.coverUrl}
            title={result.title}
            width={160}
            height={240}
            borderRadius={radius.lg}
          />
        </View>

        {/* Title & author */}
        <Text variant="title" weight="semibold" style={styles.title}>
          {result.title}
        </Text>
        <Text variant="body" muted style={styles.author}>
          {result.author}
        </Text>

        {/* Metadata chips */}
        {(result.pageCount || result.publishedDate) && (
          <View style={styles.chips}>
            {result.pageCount && (
              <View style={[styles.chip, { backgroundColor: theme.surface, borderColor: theme.border }]}>
                <Text variant="caption" weight="bold" muted>{result.pageCount} páginas</Text>
              </View>
            )}
            {result.publishedDate && (
              <View style={[styles.chip, { backgroundColor: theme.surface, borderColor: theme.border }]}>
                <Text variant="caption" weight="bold" muted>{result.publishedDate.slice(0, 4)}</Text>
              </View>
            )}
          </View>
        )}

        {/* Description */}
        {result.description && (
          <Text variant="body" muted style={styles.description} numberOfLines={6}>
            {result.description}
          </Text>
        )}

        {/* Actions */}
        {alreadyInLibrary ? (
          <View style={[styles.inLibraryBadge, { backgroundColor: theme.accentBg }]}>
            <Ionicons name="checkmark-circle" size={18} color={theme.accent} />
            <Text variant="small" weight="semibold" style={{ color: theme.accent, marginLeft: 6 }}>
              Já está na sua biblioteca
            </Text>
          </View>
        ) : (
          <View style={styles.actions}>
            <Button
              label="Estou lendo"
              onPress={() => addMutation.mutate('reading')}
              loading={addMutation.isPending}
            />
            <Button
              label="Quero ler"
              variant="secondary"
              onPress={() => addMutation.mutate('want_to_read')}
              loading={addMutation.isPending}
            />
          </View>
        )}

        {addMutation.isError && (
          <Text variant="caption" style={{ color: theme.disliked, marginTop: spacing.md, textAlign: 'center' }}>
            Não foi possível adicionar. Tente de novo.
          </Text>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  topNav: {
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  backBtn: {
    width: 44,
    height: 44,
    borderRadius: radius.full,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  content: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.xxl,
    alignItems: 'center',
  },
  coverWrap: {
    marginBottom: spacing.xl,
    ...shadows.md,
  },
  title: {
    textAlign: 'center',
    letterSpacing: -0.3,
    marginBottom: spacing.xs,
    paddingHorizontal: spacing.md,
  },
  author: {
    textAlign: 'center',
    marginBottom: spacing.md,
  },
  chips: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginBottom: spacing.lg,
  },
  chip: {
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  description: {
    textAlign: 'center',
    lineHeight: 22,
    marginBottom: spacing.xl,
    paddingHorizontal: spacing.sm,
  },
  inLibraryBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderRadius: radius.lg,
    marginTop: spacing.md,
  },
  actions: {
    width: '100%',
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
});
