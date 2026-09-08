import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { router, Stack } from 'expo-router';
import * as DocumentPicker from 'expo-document-picker';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Text } from '@/components/Text';
import { Button } from '@/components/Button';
import { useAuth } from '@/lib/auth-context';
import { useTheme } from '@/lib/use-theme';
import { radius, shadows, spacing } from '@/lib/theme';
import { parseCsv, type CsvRow } from '@/lib/import-csv';
import { findOrCreateEdition, addToLibrary } from '@/lib/api';

type ImportStatus = 'idle' | 'parsing' | 'preview' | 'importing' | 'done' | 'error';

export default function ImportScreen() {
  const { session } = useAuth();
  const userId = session!.user.id;
  const theme = useTheme();

  const [status, setStatus] = useState<ImportStatus>('idle');
  const [rows, setRows] = useState<CsvRow[]>([]);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [progress, setProgress] = useState(0);
  const [errorMsg, setErrorMsg] = useState('');

  async function pickFile() {
    try {
      const result = await DocumentPicker.getDocumentAsync({ type: ['text/csv', 'text/comma-separated-values', '*/*'] });
      if (result.canceled) return;
      const uri = result.assets[0].uri;
      setStatus('parsing');
      const response = await fetch(uri);
      const text = await response.text();
      const parsed = parseCsv(text);
      if (parsed.length === 0) { setErrorMsg('Nenhum livro encontrado no arquivo. Verifique se é um CSV do Goodreads.'); setStatus('error'); return; }
      setRows(parsed);
      setSelected(new Set(parsed.map((_, i) => i)));
      setStatus('preview');
    } catch (e: any) {
      setErrorMsg(e.message ?? 'Erro ao ler o arquivo');
      setStatus('error');
    }
  }

  async function importSelected() {
    setStatus('importing');
    setProgress(0);
    const toImport = rows.filter((_, i) => selected.has(i));
    let done = 0;
    for (const row of toImport) {
      try {
        const editionId = await findOrCreateEdition({
          title: row.title,
          author: row.author,
          isbn: row.isbn ?? null,
          pageCount: row.pageCount ?? null,
          publisher: row.publisher ?? null,
          publishedDate: row.publishedYear ?? null,
          coverUrl: null,
          source: 'google_books',
          sourceId: null,
          description: null,
        } as any);
        await addToLibrary({ editionId, userId, status: row.status });
      } catch {
        // silently skip failed rows
      }
      done++;
      setProgress(Math.round((done / toImport.length) * 100));
    }
    setStatus('done');
  }

  function toggleAll() {
    if (selected.size === rows.length) setSelected(new Set());
    else setSelected(new Set(rows.map((_, i) => i)));
  }

  function toggle(idx: number) {
    const next = new Set(selected);
    if (next.has(idx)) next.delete(idx);
    else next.add(idx);
    setSelected(next);
  }

  const statusLabel = (s: CsvRow['status']) =>
    s === 'read' ? 'Lido' : s === 'reading' ? 'Lendo' : 'Quero ler';

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.background }} edges={['top', 'bottom']}>
      <Stack.Screen options={{ headerShown: false }} />

      {/* Nav */}
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing.lg, paddingVertical: spacing.sm }}>
        <Pressable
          onPress={() => router.back()}
          style={[styles.navBtn, { backgroundColor: theme.surface, borderColor: theme.border }, shadows.sm]}
        >
          <Ionicons name="arrow-back" size={20} color={theme.text} />
        </Pressable>
        <Text variant="heading" weight="bold" style={{ marginLeft: spacing.md }}>Importar do Goodreads</Text>
      </View>

      <ScrollView contentContainerStyle={{ padding: spacing.lg, paddingBottom: 100 }}>
        {status === 'idle' && (
          <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <Text style={{ fontSize: 40, textAlign: 'center', marginBottom: spacing.md }}>📂</Text>
            <Text variant="heading" weight="semibold" style={{ textAlign: 'center', marginBottom: spacing.sm }}>
              Selecione o arquivo CSV
            </Text>
            <Text variant="small" muted style={{ textAlign: 'center', marginBottom: spacing.xl }}>
              No Goodreads: Meu perfil → Importar/Exportar → Exportar biblioteca → salvar o arquivo .csv
            </Text>
            <Button label="Escolher arquivo" onPress={pickFile} />
          </View>
        )}

        {status === 'parsing' && (
          <Text variant="small" muted style={{ textAlign: 'center', marginTop: spacing.xxl }}>Lendo arquivo…</Text>
        )}

        {status === 'error' && (
          <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border }]}>
            <Text style={{ fontSize: 32, textAlign: 'center', marginBottom: spacing.sm }}>⚠️</Text>
            <Text variant="small" style={{ textAlign: 'center', color: '#EF4444', marginBottom: spacing.md }}>{errorMsg}</Text>
            <Button label="Tentar de novo" variant="secondary" onPress={() => setStatus('idle')} />
          </View>
        )}

        {status === 'preview' && (
          <>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: spacing.md }}>
              <Text variant="heading" weight="bold">{rows.length} livros encontrados</Text>
              <Pressable onPress={toggleAll}>
                <Text variant="small" style={{ color: theme.accent }}>{selected.size === rows.length ? 'Desmarcar todos' : 'Selecionar todos'}</Text>
              </Pressable>
            </View>
            {rows.map((row, idx) => (
              <Pressable
                key={idx}
                onPress={() => toggle(idx)}
                style={[styles.rowItem, { backgroundColor: theme.surface, borderColor: theme.border, opacity: selected.has(idx) ? 1 : 0.5 }]}
              >
                <View style={[styles.checkbox, { borderColor: selected.has(idx) ? theme.accent : theme.border, backgroundColor: selected.has(idx) ? theme.accent : 'transparent' }]}>
                  {selected.has(idx) && <Ionicons name="checkmark" size={12} color="#FFF" />}
                </View>
                <View style={{ flex: 1 }}>
                  <Text variant="small" weight="semibold" numberOfLines={1}>{row.title}</Text>
                  <Text variant="caption" muted numberOfLines={1}>{row.author}</Text>
                </View>
                <View style={[styles.statusPill, { backgroundColor: theme.accentBg }]}>
                  <Text variant="label" style={{ color: theme.accent }}>{statusLabel(row.status)}</Text>
                </View>
              </Pressable>
            ))}
            <View style={{ marginTop: spacing.lg }}>
              <Button
                label={`Importar ${selected.size} livros`}
                onPress={importSelected}
              />
            </View>
          </>
        )}

        {status === 'importing' && (
          <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border, alignItems: 'center' }]}>
            <Text style={{ fontSize: 40, marginBottom: spacing.md }}>📚</Text>
            <Text variant="heading" weight="semibold" style={{ marginBottom: spacing.sm }}>Importando…</Text>
            <Text variant="display" weight="bold" style={{ color: theme.accent }}>{progress}%</Text>
          </View>
        )}

        {status === 'done' && (
          <View style={[styles.card, { backgroundColor: theme.surface, borderColor: theme.border, alignItems: 'center' }]}>
            <Text style={{ fontSize: 48, marginBottom: spacing.sm }}>✅</Text>
            <Text variant="heading" weight="bold" style={{ marginBottom: spacing.xs }}>Importação concluída!</Text>
            <Text variant="small" muted style={{ marginBottom: spacing.xl }}>{selected.size} livros adicionados à sua biblioteca.</Text>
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
  rowItem: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, borderRadius: radius.lg, borderWidth: 1, padding: spacing.sm, marginBottom: spacing.sm },
  checkbox: { width: 20, height: 20, borderRadius: 4, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  statusPill: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: radius.full },
});
