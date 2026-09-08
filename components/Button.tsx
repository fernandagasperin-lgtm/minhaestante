import { ActivityIndicator, Pressable, StyleSheet, ViewStyle } from 'react-native';
import { useTheme } from '@/lib/use-theme';
import { radius, shadows, spacing, typography } from '@/lib/theme';
import { Text } from './Text';

interface Props {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'ghost';
  loading?: boolean;
  disabled?: boolean;
  style?: ViewStyle;
}

export function Button({ label, onPress, variant = 'primary', loading, disabled, style }: Props) {
  const theme = useTheme();
  const isPrimary = variant === 'primary';
  const isSecondary = variant === 'secondary';

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || loading}
      style={({ pressed }) => [
        styles.base,
        isPrimary && {
          backgroundColor: theme.accent,
          ...shadows.sm,
        },
        isSecondary && {
          backgroundColor: theme.surface,
          borderWidth: 1,
          borderColor: theme.border,
        },
        variant === 'ghost' && { backgroundColor: 'transparent' },
        (disabled || loading) && { opacity: 0.45 },
        pressed && { opacity: 0.75, transform: [{ scale: 0.98 }] },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={isPrimary ? '#FFF' : theme.textMuted} />
      ) : (
        <Text
          weight="semibold"
          style={{
            color: isPrimary ? '#FFF' : isSecondary ? theme.text : theme.textMuted,
            fontSize: typography.sizes.body,
          }}
        >
          {label}
        </Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    minHeight: 54,
    borderRadius: radius.lg,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.lg,
  },
});
