import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTheme } from '@/lib/use-theme';
import { radius, shadows, spacing } from '@/lib/theme';
import { createReview } from '@/lib/api';
import type { Opinion, Visibility } from '@/types/database';
import { Text } from './Text';
import { Button } from './Button';

const OPTIONS: { value: Opinion; label: string; emoji: string }[] = [
  { value: 'loved', label: 'Adorei', emoji: '❤️' },
  { value: 'liked', label: 'Gostei', emoji: '👍' },
  { value: 'ok', label: 'Foi ok', emoji: '🤔' },
  { value: 'disliked', label: 'Não gostei', emoji: '😔' },
];

const VISIBILITIES: { value: Visibility; label: string }[] = [
  { value: 'private', label: 'Só eu' },
  { value: 'friends', label: 'Amigos' },
  { value: 'public', label: 'Público' },
];

interface Props {
  visible: boolean;
  userBookId: string;
  userId: string;
  onClose: () => void;
}

export function ReviewSheet({ visible, userBookId, userId, onClose }: Props) {
  const theme = useTheme();
  const queryClient = useQueryClient();
  const [opinion, setOpinion] = useState<Opinion | null>(null);
  const [note, setNote] = useState('');
  const [visibility, setVisibility] = useState<Visibility>('private');

  useEffect(() => {
    if (visible) { setOpinion(null); setNote(''); setVisibility('private'); }
  }, [visible, userBookId]);

  const mutation = useMutation({
    mutationFn: () => createReview({ userBookId, userId, opinion: opinion!, note: note.trim() || undefined, visibility }),
    onSuccess: () => { queryClient.invalidateQueries({ queryKey: ['user-book', userBookId] }); onClose(); },
  });

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Pressable style={styles.backdrop} onPress={onClose} />
        <View style={[styles.sheet, { backgroundColor: theme.surface }, shadows.lg]}>
          <View style={[styles.handle, { backgroundColor: theme.border }]} />
          <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>

            <Text variant="title" weight="semibold" style={styles.sheetTitle}>
              O que você achou?
            </Text>

            {/* Opinion options */}
            <View style={styles.options}>
              {OPTIONS.map((opt) => {
                const selected = opinion === opt.value;
                return (
                  <Pressable
                    key={opt.value}
                    onPress={() => setOpinion(opt.value)}
                    style={[
                      styles.option,
                      {
                        borderColor: selected ? theme.accent : theme.border,
                        backgroundColor: selected ? theme.accentBg : theme.surface,
                      },
                    ]}
                  >
                    <Text style={{ fontSize: 20, marginBottom: 4 }}>{opt.emoji}</Text>
                    <Text variant="caption" weight="semibold" style={{ color: selected ? theme.accent : theme.textMuted }}>
                      {opt.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {/* Note */}
            <Text variant="label" muted style={{ marginTop: spacing.lg, marginBottom: spacing.sm }}>
              Nota (opcional)
            </Text>
            <TextInput
              value={note}
              onChangeText={setNote}
              multiline
              placeholder="Uma nota só sua..."
              placeholderTextColor={theme.textMuted}
              style={[styles.note, { borderColor: theme.border, color: theme.text, backgroundColor: theme.background }]}
            />

            {/* Visibility */}
            <Text variant="label" muted style={{ marginTop: spacing.lg, marginBottom: spacing.sm }}>
              Visibilidade
            </Text>
            <View style={styles.visibilityRow}>
              {VISIBILITIES.map((v) => {
                const selected = visibility === v.value;
                return (
                  <Pressable
                    key={v.value}
                    onPress={() => setVisibility(v.value)}
                    style={[
                      styles.visibilityChip,
                      {
                        borderColor: selected ? theme.accent : theme.border,
                        backgroundColor: selected ? theme.accentBg : theme.surface,
                      },
                    ]}
                  >
                    <Text
                      variant="caption"
                      weight="semibold"
                      style={{ color: selected ? theme.accent : theme.textMuted }}
                    >
                      {v.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <View style={{ marginTop: spacing.lg, gap: spacing.sm }}>
              <Button label="Salvar" onPress={() => mutation.mutate()} disabled={!opinion} loading={mutation.isPending} />
              <Button label="Agora não" variant="ghost" onPress={onClose} />
            </View>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.35)' },
  sheet: {
    maxHeight: '85%',
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xl,
    borderTopLeftRadius: radius.xxl,
    borderTopRightRadius: radius.xxl,
  },
  handle: {
    width: 44,
    height: 5,
    borderRadius: radius.full,
    alignSelf: 'center',
    marginBottom: spacing.lg,
  },
  sheetTitle: {
    textAlign: 'center',
    marginBottom: spacing.lg,
  },
  options: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  option: {
    flex: 1,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingVertical: spacing.md,
    alignItems: 'center',
  },
  note: {
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.md,
    minHeight: 80,
    textAlignVertical: 'top',
    fontSize: 15,
    lineHeight: 22,
  },
  visibilityRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  visibilityChip: {
    flex: 1,
    borderWidth: 1,
    borderRadius: radius.full,
    paddingVertical: spacing.sm,
    alignItems: 'center',
  },
});
