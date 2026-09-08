import { useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { router, Stack } from 'expo-router';
import * as ImagePicker from 'expo-image-picker';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Text } from '@/components/Text';
import { Button } from '@/components/Button';
import { useAuth } from '@/lib/auth-context';
import { useTheme } from '@/lib/use-theme';
import { radius, shadows, spacing } from '@/lib/theme';
import { findOrCreateEdition, addToLibrary } from '@/lib/api';
import { recognizeBooksInShelfPhoto } from '@/lib/vision-api';

interface RecognizedBook {
  title: string;
  author: string;
  selected: boolean;
  importing?: boolean;
  done?: boolean;
  error?: boolean;
}

type ScreenState = 'idle' | 'picking' | 'analyzing' | 'review' | 'importing' | 'done';

export default function ScanShelfScreen() {
  const { session } = useAuth();
  const userId = session!.user.id;
  const theme = useTheme();

  const [state, setState] = useState<ScreenState>('idle');
  const [books, setBooks] = useState<RecognizedBook[]>([]);
  const [errorMsg, setErrorMsg] = useState('');
  const [imageUri, setImageUri] = useState<string | null>(null);
  const [doneCount, setDoneCount] = useState(0);

  async function takePhoto() {
    setState('picking');
    try {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) {
        setErrorMsg('Permissão de câmera negada.');
        setState('idle');
        return;
      }
      const result = await ImagePicker.launchCameraAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        quality: 0.85,
        base64: true,
      });
      if (result.canceled) { setState('idle'); return; }

      const asset = result.assets[0];
      setImageUri(asset.uri);
      setState('analyzing');

      const recognized = await recognizeBooksInShelfPhoto(asset.base64 ?? '');
      if (recognized.length === 0) {
        setErrorMsg('Nenhum livro reconhecido na foto. Tente uma foto mais próxima e com boa iluminação.');
        setState('idle');
        return;
      }
      setBooks(recognized.map((b) => ({ ...b, selected: true })));
      setState('review');
    } catch (e: any) {
      setErrorMsg(e.message ?? 'Erro ao analisar a foto');
      setState('idle');
    }
  }

  async function pickFromGallery() {
    setState('picking');
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        quality: 0.85,
        base64: true,
      });
      if (result.canceled) { setState('idle'); return; }

      const asset = result.assets[0];
      setImageUri(asset.uri);
      setState('analyzing');

      const recognized = await recognizeBooksInShelfPhoto(asset.base64 ?? '');
      if (recognized.length === 0) {
        setErrorMsg('Nenhum livro reconhecido na foto. Tente uma foto mais próxima e com boa iluminação.');
        setState('idle');
        return;
      }
      setBooks(recognized.map((b) => ({ ...b, selected: true })));
      setState('review');
    } catch (e: any) {
      setErrorMsg(e.message ?? 'Erro ao analisar a foto');
      setState('idle');
    }
  }

  async function importSelected() {
    setState('importing');
    const toImport = books.filter((b) => b.selected);
    let done = 0;
    for (let i = 0; i < books.length; i++) {
      if (!books[i].selected) continue;
      setBooks((prev) => prev.map((b, idx) => idx === i ? { ...b, importing: true } : b));
      try {
        const editionId = await findOrCreateEdition({
          title: books[i].title,
          author: books[i].author,
          isbn: null,
          pageCount: null,
          publisher: null,
          publishedDate: null,
          coverUrl: null,
          source: 'google_books',
          sourceId: null,
          description: null,
        } as any);
        await addToLibrary({ editionId, userId, status: 'read' });
        setBooks((prev) => prev.map((b, idx) => idx === i ? { ...b, importing: false, done: true } : b));
      } catch {
        setBooks((prev) => prev.map((b, idx) => idx === i ? { ...b, importing: false, error: true } : b));
      }
      done++;
      setDoneCount(done);
    }
    setState('done');
  }

  function toggle(idx: number) {
    setBooks((prev) => prev.map((b, i) => i === idx ? { ...b, selected: !b.selected } : b));
  }

  const selectedCount = books.filter((b) => b.selected).length;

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
        <Text variant="heading" weight="bold" style={{ marginLeft: spacing.md }}>Escanear estante</Text>
      </View>

      <ScrollView contentContainerStyle={{ padding: spacing.lg, paddingBottom: 100 }}>

        {(state === 'idle' || state === 'picking') && (
          <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <Text style={{ fontSize: 48, textAlign: 'center', marginBottom: spacing.md }}>📸</Text>
            <Text variant="heading" weight="semibold" style={{ textAlign: 'center', marginBottom: spacing.sm }}>
              Fotografe sua estante
            </Text>
            <Text variant="small" muted style={{ textAlign: 'center', marginBottom: spacing.xl }}>
              A IA vai reconhecer os títulos dos livros na foto e sugerir quais adicionar à sua biblioteca.
            </Text>
            {errorMsg ? (
              <Text variant="small" style={{ color: '#EF4444', textAlign: 'center', marginBottom: spacing.md }}>{errorMsg}</Text>
            ) : null}
            <Button label="Tirar foto" onPress={takePhoto} style={{ marginBottom: spacing.sm }} />
            <Button label="Escolher da galeria" variant="secondary" onPress={pickFromGallery} />
          </View>
        )}

        {state === 'analyzing' && (
          <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border, alignItems: 'center' }]}>
            <Text style={{ fontSize: 40, marginBottom: spacing.md }}>🔍</Text>
            <ActivityIndicator size="large" color={theme.accent} style={{ marginBottom: spacing.md }} />
            <Text variant="heading" weight="semibold" style={{ marginBottom: spacing.xs }}>Analisando foto…</Text>
            <Text variant="small" muted>Identificando livros na imagem</Text>
          </View>
        )}

        {state === 'review' && (
          <>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: spacing.md }}>
              <Text variant="heading" weight="bold">{books.length} livros encontrados</Text>
              <Pressable onPress={() => {
                const allSelected = books.every((b) => b.selected);
                setBooks((prev) => prev.map((b) => ({ ...b, selected: !allSelected })));
              }}>
                <Text variant="small" style={{ color: theme.accent }}>
                  {books.every((b) => b.selected) ? 'Desmarcar todos' : 'Selecionar todos'}
                </Text>
              </Pressable>
            </View>
            {books.map((book, idx) => (
              <Pressable
                key={idx}
                onPress={() => toggle(idx)}
                style={[styles.bookRow, { backgroundColor: theme.surface, borderColor: theme.border, opacity: book.selected ? 1 : 0.5 }]}
              >
                <View style={[styles.checkbox, { borderColor: book.selected ? theme.accent : theme.border, backgroundColor: book.selected ? theme.accent : 'transparent' }]}>
                  {book.selected && <Ionicons name="checkmark" size={12} color="#FFF" />}
                </View>
                <View style={{ flex: 1 }}>
                  <Text variant="small" weight="semibold" numberOfLines={1}>{book.title}</Text>
                  <Text variant="caption" muted numberOfLines={1}>{book.author || 'Autor desconhecido'}</Text>
                </View>
              </Pressable>
            ))}
            <View style={{ marginTop: spacing.lg, gap: spacing.sm }}>
              <Button label={`Adicionar ${selectedCount} livros como lidos`} onPress={importSelected} />
              <Button label="Tentar outra foto" variant="secondary" onPress={() => { setState('idle'); setErrorMsg(''); }} />
            </View>
          </>
        )}

        {state === 'importing' && (
          <>
            <Text variant="heading" weight="bold" style={{ marginBottom: spacing.md }}>Adicionando livros…</Text>
            {books.filter((b) => b.selected).map((book, idx) => (
              <View key={idx} style={[styles.bookRow, { backgroundColor: theme.surface, borderColor: theme.border }]}>
                <View style={{ width: 24 }}>
                  {book.importing && <ActivityIndicator size="small" color={theme.accent} />}
                  {book.done && <Ionicons name="checkmark-circle" size={20} color="#22C55E" />}
                  {book.error && <Ionicons name="close-circle" size={20} color="#EF4444" />}
                </View>
                <View style={{ flex: 1 }}>
                  <Text variant="small" weight="semibold" numberOfLines={1}>{book.title}</Text>
                </View>
              </View>
            ))}
          </>
        )}

        {state === 'done' && (
          <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border, alignItems: 'center' }]}>
            <Text style={{ fontSize: 48, marginBottom: spacing.sm }}>✅</Text>
            <Text variant="heading" weight="bold" style={{ marginBottom: spacing.xs }}>Pronto!</Text>
            <Text variant="small" muted style={{ marginBottom: spacing.xl }}>{doneCount} livros adicionados à sua biblioteca.</Text>
            <Button label="Ver biblioteca" onPress={() => router.replace('/(tabs)/library')} />
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  navBtn: { width: 40, height: 40, borderRadius: radius.full, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  card: { borderRadius: radius.xl, borderWidth: 1, padding: spacing.xl },
  bookRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, borderRadius: radius.lg, borderWidth: 1, padding: spacing.sm, marginBottom: spacing.sm },
  checkbox: { width: 20, height: 20, borderRadius: 4, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
});
