// Design system — paleta Lumina: fundo cinza-azulado frio, acento azul moderno.

const palette = {
  // Fundos
  bg: '#F1F5F9',           // cool gray-blue — base
  bgDark: '#0F172A',
  // Texto
  ink: '#0F172A',          // navy slate
  inkDark: '#F1F5F9',
  inkMuted: '#64748B',     // slate muted
  inkMutedDark: '#94A3B8',
  // Superfícies
  card: '#FFFFFF',
  cardDark: '#1E293B',
  // Bordas
  line: '#E2E8F0',
  lineDark: '#334155',
  // Acento
  accent: '#2563EB',       // modern blue
  accentDark: '#3B82F6',
  accentBg: 'rgba(37,99,235,0.08)',   // accent/10
  accentBgDark: 'rgba(59,130,246,0.15)',
  // Semânticas
  loved: '#DC2626',
  liked: '#16A34A',
  ok: '#64748B',
  disliked: '#475569',
};

export const lightTheme = {
  mode: 'light' as const,
  background: palette.bg,
  surface: palette.card,
  text: palette.ink,
  textMuted: palette.inkMuted,
  border: palette.line,
  accent: palette.accent,
  accentBg: palette.accentBg,
  loved: palette.loved,
  liked: palette.liked,
  ok: palette.ok,
  disliked: palette.disliked,
};

export const darkTheme = {
  mode: 'dark' as const,
  background: palette.bgDark,
  surface: palette.cardDark,
  text: palette.inkDark,
  textMuted: palette.inkMutedDark,
  border: palette.lineDark,
  accent: palette.accentDark,
  accentBg: palette.accentBgDark,
  loved: palette.loved,
  liked: palette.liked,
  ok: palette.ok,
  disliked: palette.disliked,
};

export type Theme = typeof lightTheme;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 16,
  lg: 24,
  xl: 32,
  xxl: 48,
  xxxl: 64,
};

export const radius = {
  xs: 6,
  sm: 10,
  md: 14,
  lg: 20,
  xl: 24,
  xxl: 32,
  full: 999,
};

export const typography = {
  sizes: {
    display: 30,
    title: 22,
    heading: 18,
    body: 16,
    small: 14,
    caption: 12,
    label: 11,
  },
  weights: {
    regular: '400' as const,
    medium: '500' as const,
    semibold: '600' as const,
    bold: '700' as const,
  },
  letterSpacing: {
    tight: -0.5,
    normal: 0,
    wide: 0.5,
    widest: 1.2,
  },
};

export const shadows = {
  sm: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.06,
    shadowRadius: 4,
    elevation: 2,
  },
  md: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 12,
    elevation: 4,
  },
  lg: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.10,
    shadowRadius: 24,
    elevation: 8,
  },
};
