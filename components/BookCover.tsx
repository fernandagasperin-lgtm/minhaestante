import { Image, StyleSheet, View } from 'react-native';
import { useTheme } from '@/lib/use-theme';
import { radius, typography } from '@/lib/theme';
import { Text } from './Text';

interface Props {
  url?: string | null;
  title: string;
  width?: number;
  height?: number;
  borderRadius?: number;
}

export function BookCover({ url, title, width = 96, height = 144, borderRadius = radius.md }: Props) {
  const theme = useTheme();

  if (url) {
    return (
      <Image
        source={{ uri: url }}
        style={[
          styles.cover,
          { width, height, borderRadius, borderColor: theme.border },
        ]}
        resizeMode="cover"
      />
    );
  }

  return (
    <View
      style={[
        styles.cover,
        styles.placeholder,
        { width, height, borderRadius, backgroundColor: theme.accentBg, borderColor: theme.border },
      ]}
    >
      <Text
        variant="caption"
        numberOfLines={4}
        style={{ textAlign: 'center', color: theme.accent, fontSize: typography.sizes.caption, lineHeight: 16 }}
      >
        {title}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  cover: {
    borderWidth: StyleSheet.hairlineWidth,
  },
  placeholder: {
    alignItems: 'center',
    justifyContent: 'center',
    padding: 8,
  },
});
