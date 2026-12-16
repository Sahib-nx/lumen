export type ThemeMode = 'system' | 'dark' | 'light';

export interface ThemeColors {
  bg: string;
  orbViolet: string;
  orbAqua: string;
  glass: string;
  glassBorder: string;
  glassHighlight: string;
  glassElevated: string;
  sheetBg: string;
  primary: string;
  accent: string;
  success: string;
  warning: string;
  danger: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  gradient: readonly [string, string];
  blurTint: 'dark' | 'light';
  skeletonBase: string;
  skeletonHighlight: string;
}

export const darkColors: ThemeColors = {
  bg: '#0B0820',
  orbViolet: 'rgba(124, 92, 255, 0.25)',
  orbAqua: 'rgba(34, 211, 238, 0.18)',
  glass: 'rgba(255, 255, 255, 0.06)',
  glassBorder: 'rgba(255, 255, 255, 0.10)',
  glassHighlight: 'rgba(255, 255, 255, 0.18)',
  glassElevated: 'rgba(255, 255, 255, 0.10)',
  sheetBg: 'rgba(17, 13, 44, 0.92)',
  primary: '#7C5CFF',
  accent: '#22D3EE',
  success: '#34D399',
  warning: '#FBBF24',
  danger: '#F87171',
  textPrimary: '#F5F7FF',
  textSecondary: '#A7AEDB',
  textMuted: '#5E6596',
  gradient: ['#7C5CFF', '#22D3EE'] as const,
  blurTint: 'dark',
  skeletonBase: 'rgba(255, 255, 255, 0.06)',
  skeletonHighlight: 'rgba(255, 255, 255, 0.14)',
};

export const lightColors: ThemeColors = {
  bg: '#F4F3FF',
  orbViolet: 'rgba(124, 92, 255, 0.16)',
  orbAqua: 'rgba(34, 211, 238, 0.14)',
  glass: 'rgba(255, 255, 255, 0.65)',
  glassBorder: 'rgba(124, 92, 255, 0.12)',
  glassHighlight: 'rgba(255, 255, 255, 0.85)',
  glassElevated: 'rgba(255, 255, 255, 0.85)',
  sheetBg: 'rgba(244, 243, 255, 0.95)',
  primary: '#7C5CFF',
  accent: '#22D3EE',
  success: '#34D399',
  warning: '#FBBF24',
  danger: '#F87171',
  textPrimary: '#120F2E',
  textSecondary: '#4B4870',
  textMuted: '#7E7BA3',
  gradient: ['#7C5CFF', '#22D3EE'] as const,
  blurTint: 'light',
  skeletonBase: 'rgba(124, 92, 255, 0.08)',
  skeletonHighlight: 'rgba(124, 92, 255, 0.18)',
};

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  '2xl': 32,
} as const;

export const radius = {
  iconBox: 12,
  button: 16,
  card: 24,
  chip: 999,
} as const;

export const fontFamilies = {
  uiRegular: 'Inter_400Regular',
  uiMedium: 'Inter_500Medium',
  uiSemiBold: 'Inter_600SemiBold',
  uiBold: 'Inter_700Bold',
  displayMedium: 'SpaceGrotesk_500Medium',
  displaySemiBold: 'SpaceGrotesk_600SemiBold',
  displayBold: 'SpaceGrotesk_700Bold',
} as const;

export const fontSize = {
  xs: 12,
  sm: 14,
  md: 16,
  lg: 20,
  xl: 28,
  '2xl': 40,
  hero: 56,
} as const;

export const shadows = {
  primaryGlow: {
    shadowColor: '#7C5CFF',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.38,
    shadowRadius: 18,
    elevation: 10,
  },
  aquaGlow: {
    shadowColor: '#22D3EE',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.25,
    shadowRadius: 14,
    elevation: 6,
  },
  subtleGlass: {
    shadowColor: '#7C5CFF',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.12,
    shadowRadius: 12,
    elevation: 4,
  },
} as const;

export interface LumenTheme {
  isDark: boolean;
  mode: ThemeMode;
  colors: ThemeColors;
  spacing: typeof spacing;
  radius: typeof radius;
  fontFamilies: typeof fontFamilies;
  fontSize: typeof fontSize;
  shadows: typeof shadows;
}
