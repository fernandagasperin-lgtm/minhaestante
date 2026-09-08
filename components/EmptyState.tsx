import { View, StyleSheet } from 'react-native';
import { useTheme } from '@/lib/use-theme';
import { radius, spacing } from '@/lib/theme';
import { Text } from './Text';
import { Button } from './Button';

interface Props {
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
  icon?: string;  // emoji
}

export function EmptyState({ title, description, actionLabel, onAction, icon = '📚' }: Props) {
  const theme = useTheme();
  return (
    <View style={styles.wrap}>
      <View style={[styles.iconBox, { backgroundColor: theme.surface, borderColor: theme.border }]}>
        <Text style={{ fontSize: 36 }}>{icon}</Text>
      </View>
      <Text variant="title" weight="semibold" style={styles.title}>
        {title}
      </Text>
      <Text variant="body" muted style={styles.description}>
        {description}
      </Text>
      {actionLabel && onAction && (
        <View style={styles.action}>
          <Button label={actionLabel} onPress={onAction} />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { paddingVertical: spacing.xxl, alignItems: 'center' },
  iconBox: {
    width: 80,
    height: 80,
    borderRadius: radius.xl,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.lg,
  },
  title: { textAlign: 'center', marginBottom: spacing.sm },
  description: { textAlign: 'center', maxWidth: 260, lineHeight: 22 },
  action: { marginTop: spacing.lg, alignSelf: 'stretch' },
});
