import { useEffect, useState } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, TextInput, View } from 'react-native';
import { useTheme } from '@/lib/use-theme';
import { radius, shadows, spacing, typography } from '@/lib/theme';
import { Text } from './Text';
import { Button } from './Button';

interface Props {
  visible: boolean;
  currentPage: number;
  totalPages: number | null;
  onClose: () => void;
  onSubmit: (newPage: number) => void;
  submitting?: boolean;
}

export function LogProgressSheet({ visible, currentPage, totalPages, onClose, onSubmit, submitting }: Props) {
  const theme = useTheme();
  const [value, setValue] = useState(String(currentPage));

  useEffect(() => {
    if (visible) setValue(String(currentPage));
  }, [visible, currentPage]);

  function handleSubmit() {
    const page = parseInt(value, 10);
    if (Number.isNaN(page) || page < 0) return;
    onSubmit(page);
  }

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <Pressable style={styles.backdrop} onPress={onClose} />
        <View style={[styles.sheet, { backgroundColor: theme.surface }, shadows.lg]}>
          <View style={[styles.handle, { backgroundColor: theme.border }]} />

          <Text
            variant="title"
            weight="semibold"
            style={[styles.sheetTitle, { color: theme.text }]}
          >
            Onde você parou?
          </Text>

          <View style={styles.inputArea}>
            <Text variant="label" muted style={styles.inputLabel}>
              Nova página
            </Text>
            <TextInput
              value={value}
              onChangeText={setValue}
              keyboardType="number-pad"
              autoFocus
              style={[styles.input, { borderBottomColor: theme.accent, color: theme.text }]}
              selectionColor={theme.accent}
            />
            {totalPages ? (
              <Text variant="small" muted style={styles.hint}>
                Última página registrada:{' '}
                <Text variant="small" weight="semibold" style={{ color: theme.text }}>
                  {currentPage}
                </Text>
              </Text>
            ) : (
              <Text variant="small" muted style={styles.hint}>
                Última página registrada:{' '}
                <Text variant="small" weight="semibold" style={{ color: theme.text }}>
                  {currentPage}
                </Text>
              </Text>
            )}
          </View>

          <View style={styles.actions}>
            <Button label="Salvar progresso" onPress={handleSubmit} loading={submitting} />
            <Button label="Agora não" variant="ghost" onPress={onClose} />
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.35)' },
  sheet: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    paddingBottom: spacing.xl,
    borderTopLeftRadius: radius.xxl,
    borderTopRightRadius: radius.xxl,
    alignItems: 'center',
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
    marginBottom: spacing.xl,
  },
  inputArea: {
    width: '100%',
    alignItems: 'center',
    marginBottom: spacing.xl,
  },
  inputLabel: {
    marginBottom: spacing.md,
  },
  input: {
    fontSize: 64,
    fontWeight: '700',
    letterSpacing: -2,
    textAlign: 'center',
    width: 180,
    borderBottomWidth: 3,
    paddingBottom: spacing.xs,
    paddingHorizontal: spacing.sm,
  },
  hint: {
    marginTop: spacing.md,
    textAlign: 'center',
  },
  actions: {
    width: '100%',
    gap: spacing.sm,
  },
});
