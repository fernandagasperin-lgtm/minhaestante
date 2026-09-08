import { Text as RNText, TextProps } from 'react-native';
import { useTheme } from '@/lib/use-theme';
import { typography } from '@/lib/theme';

type Variant = 'display' | 'title' | 'heading' | 'body' | 'small' | 'caption' | 'label';

interface Props extends TextProps {
  variant?: Variant;
  muted?: boolean;
  weight?: keyof typeof typography.weights;
  color?: string;
}

const defaultWeights: Record<Variant, keyof typeof typography.weights> = {
  display: 'bold',
  title: 'semibold',
  heading: 'semibold',
  body: 'regular',
  small: 'regular',
  caption: 'regular',
  label: 'bold',
};

export function Text({ variant = 'body', muted, weight, color, style, ...rest }: Props) {
  const theme = useTheme();
  const isLabel = variant === 'label';
  return (
    <RNText
      style={[
        {
          fontSize: typography.sizes[variant],
          color: color ?? (muted ? theme.textMuted : theme.text),
          fontWeight: typography.weights[weight ?? defaultWeights[variant]],
          ...(isLabel && {
            textTransform: 'uppercase',
            letterSpacing: typography.letterSpacing.widest,
          }),
        },
        style,
      ]}
      {...rest}
    />
  );
}
