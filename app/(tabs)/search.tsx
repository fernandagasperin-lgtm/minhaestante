import { useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { router } from 'expo-router';
import { useMutation } from '@tanstack/react-query';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Text } from '@/components/Text';
import { BookCover } from '@/components/BookCover';
import { useTheme } from '@/lib/use-theme';
import { radius, shadows, spacing } from '@/lib/theme';
import { searchBooks, type BookSearchResult } from '@/lib/books-provider';
import { usePreferredLang } from '@/lib/use-preferred-lang';

const TAB_BAR_HEIGHT = 96;

export default function Search() {
  const theme = useTheme();
  const { lang, option } = usePreferredLang();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<BookSearchResult[]>([]);
  const inputRef = useRef<TextInput>(null);

  const searchMutation = useMutation({
    mutationFn: (q: string) => searchBooks(q, lang),
    onSuccess: setResults,
  });

  function handleSubmit() {
    if (query.trim()) searchMutation.mutate(query.trim());
  }

  function openPreview(result: BookSearchResult) {
    router.push({ pathname: '/book/preview', params: { payload: JSON.stringify(result) } });
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.background }} edges={['top']}>
      <View style={{ paddingHorizontal: spacing.lg }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: spacing.lg, marginBottom: spacing.md, gap: spacing.sm }}>
          <Text variant="display" weight="bold" style={{ letterSpacing: -0.5, flex: 1 }}>
            Buscar
          </Text>
          <Pressable
            onPress={() => router.push('/(tabs)/profile')}
            style={[styles.langBadge, { backgroundColor: theme.accentBg, borderColor: theme.border }]}
          >
            <Text style={{ fontSize: 13 }}>{option.flag}</Text>
            <Text variant="caption" muted>{option.label}</Text>
          </Pressable>
        </View>

        {/* Search input */}
        <View style={[styles.inputWrap, { backgroundColor: theme.surface, borderColor: theme.border }, shadows.sm]}>
          <Ionicons name="search-outline" size={18} color={theme.textMuted} style={styles.inputIcon} />
          <TextInput
            ref={inputRef}
            placeholder="Livro, autor ou ISBN..."
            placeholderTextColor={theme.textMuted}
            value={query}
            onChangeText={setQuery}
            onSubmitEditing={handleSubmit}
            returnKeyType="search"
            style={[styles.input, { color: theme.text }]}
          />
          {query.length > 0 && (
            <Pressable onPress={() => { setQuery(''); setResults([]); }} style={styles.clearBtn}>
              <Ionicons name="close-circle" size={18} color={theme.textMuted} />
            </Pressable>
          )}
        </View>
      </View>

      {searchMutation.isPending && (
        <View style={{ alignItems: 'center', marginTop: spacing.xl }}>
          <ActivityIndicator color={theme.accent} />
        </View>
      )}

      {searchMutation.isError && (
        <Text variant="body" muted style={{ marginTop: spacing.xl, textAlign: 'center', paddingHorizontal: spacing.lg }}>
          Não foi possível buscar agora. Verifique sua conexão.
        </Text>
      )}

      {!searchMutation.isPending && searchMutation.isSuccess && results.length === 0 && (
        <Text variant="body" muted style={{ marginTop: spacing.xl, textAlign: 'center', paddingHorizontal: spacing.lg }}>
          Nenhum resultado para "{query}".
        </Text>
      )}

      {!searchMutation.isSuccess && !searchMutation.isPending && (
        <View style={{ alignItems: 'center', marginTop: spacing.xxl, paddingHorizontal: spacing.lg }}>
          <Text style={{ fontSize: 40 }}>🔍</Text>
          <Text variant="body" muted style={{ marginTop: spacing.md, textAlign: 'center' }}>
            Pesquise por título, autor ou ISBN para encontrar seu próximo livro.
          </Text>
        </View>
      )}

      <FlatList
        style={{ flex: 1 }}
        data={results}
        keyExtractor={(item) => `${item.source}-${item.sourceId}`}
        contentContainerStyle={{
          paddingTop: spacing.md,
          paddingBottom: TAB_BAR_HEIGHT,
          paddingHorizontal: spacing.lg,
          gap: spacing.sm,
        }}
        keyboardShouldPersistTaps="handled"
        renderItem={({ item }) => (
          <Pressable
            style={({ pressed }) => [
              styles.row,
              { backgroundColor: theme.surface, borderColor: theme.border },
              pressed && { opacity: 0.8 },
            ]}
            onPress={() => openPreview(item)}
          >
            <BookCover url={item.coverUrl} title={item.title} width={48} height={72} borderRadius={radius.sm} />
            <View style={styles.rowInfo}>
              <Text variant="small" weight="semibold" numberOfLines={2} style={{ lineHeight: 18 }}>
                {item.title}
              </Text>
              <Text variant="caption" muted numberOfLines={1} style={{ marginTop: 2 }}>
                {item.author}
              </Text>
              {item.pageCount && (
                <Text variant="caption" muted style={{ marginTop: 2 }}>
                  {item.pageCount} páginas
                </Text>
              )}
            </View>
            <Ionicons name="chevron-forward" size={16} color={theme.border} />
          </Pressable>
        )}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  inputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: radius.lg,
    marginBottom: spacing.sm,
    paddingHorizontal: spacing.md,
    minHeight: 52,
  },
  inputIcon: { marginRight: spacing.sm },
  input: {
    flex: 1,
    fontSize: 16,
    paddingVertical: spacing.md,
  },
  clearBtn: { padding: 4 },
  langBadge: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 4,
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: radius.full,
    borderWidth: 1,
  },
  row: {
    flexDirection: 'row',
    gap: spacing.md,
    alignItems: 'center',
    padding: spacing.sm + 2,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  rowInfo: { flex: 1 },
});
