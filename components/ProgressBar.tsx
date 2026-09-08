import { View, StyleSheet } from 'react-native';
import { useTheme } from '@/lib/use-theme';
import { radius } from '@/lib/theme';

interface Props {
  progress: number;   // 0–1
  height?: number;
}

export function ProgressBar({ progress, height = 6 }: Props) {
  const theme = useTheme();
  const pct = Math.max(0, Math.min(1, progress));

  return (
    <View style={[styles.track, { backgroundColor: theme.border, height, borderRadius: radius.full }]}>
      <View
        style={[
          styles.fill,
          { width: `${pct * 100}%`, height, borderRadius: radius.full, backgroundColor: theme.accent },
        ]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  track: { overflow: 'hidden' },
  fill: {},
});
