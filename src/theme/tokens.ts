export type ThemeMode = 'system' | 'dark' | 'light';

export interface ThemeColors {
  bg: string;
  surface: string;
  surfaceSecondary: string;
  border: string;
  divider: string;
  primary: string;
  onPrimary: string;
  primarySoft: string;
  aiYellow: string;
  aiSurface: string;
  aiBorder: string;
  aiText: string;
  coral: string;
  coralSoft: string;
  income: string;
  expense: string;
  accent: string;
  success: string;
  warning: string;
  danger: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  sheetBg: string;
  skeletonBase: string;
  skeletonHighlight: string;
  // Flat compatibility aliases mapped to official tokens (no glass/neon)
  glass: string;
  glassBorder: string;
  glassHighlight: string;
  glassElevated: string;
  gradient: readonly [string, string];
  blurTint: 'dark' | 'light';
}

export const lightColors: ThemeColors = {
  bg: '#F3F6F5',
  surface: '#FFFFFF',
  surfaceSecondary: '#E7EEEC',
  border: '#D5E0DD',
  divider: '#E2EBE8',
  primary: '#0F5C55',
  onPrimary: '#F3F6F5',
  primarySoft: 'rgba(15, 92, 85, 0.10)',
  aiYellow: '#FFD166',
  aiSurface: '#FFF9EA',
  aiBorder: '#ECC972',
  aiText: '#14302E',
  coral: '#B93A34',
  coralSoft: 'rgba(185, 58, 52, 0.10)',
  income: '#0F5C55',
  expense: '#14302E',
  accent: '#0F5C55',
  success: '#0F5C55',
  warning: '#B93A34',
  danger: '#B93A34',
  textPrimary: '#14302E',
  textSecondary: '#5E706D',
  textMuted: '#5E706D',
  sheetBg: '#FFFFFF',
  skeletonBase: '#E5ECEA',
  skeletonHighlight: '#F3F6F5',
  glass: '#FFFFFF',
  glassBorder: '#D5E0DD',
  glassHighlight: '#D5E0DD',
  glassElevated: '#E7EEEC',
  gradient: ['#0F5C55', '#0F5C55'] as const,
  blurTint: 'light',
};

export const darkColors: ThemeColors = {
  bg: '#0F1F1E',
  surface: '#172B29',
  surfaceSecondary: '#1F3734',
  border: '#28423F',
  divider: '#213835',
  primary: '#6FC2B5',
  onPrimary: '#0F1F1E',
  primarySoft: 'rgba(111, 194, 181, 0.14)',
  aiYellow: '#FFD166',
  aiSurface: '#1E2B24',
  aiBorder: 'rgba(255, 209, 102, 0.34)',
  aiText: '#EAF2F0',
  coral: '#B93A34',
  coralSoft: 'rgba(185, 58, 52, 0.18)',
  income: '#6FC2B5',
  expense: '#EAF2F0',
  accent: '#6FC2B5',
  success: '#6FC2B5',
  warning: '#B93A34',
  danger: '#B93A34',
  textPrimary: '#EAF2F0',
  textSecondary: '#9AB2AE',
  textMuted: '#7E9893',
  sheetBg: '#172B29',
  skeletonBase: '#1D3331',
  skeletonHighlight: '#274340',
  glass: '#172B29',
  glassBorder: '#28423F',
  glassHighlight: '#28423F',
  glassElevated: '#1F3734',
  gradient: ['#6FC2B5', '#6FC2B5'] as const,
  blurTint: 'dark',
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
  iconBox: 10,
  button: 12,
  card: 16,
  chip: 999,
} as const;

export const fontFamilies = {
  uiRegular: 'Manrope_400Regular',
  uiMedium: 'Manrope_500Medium',
  uiSemiBold: 'Manrope_600SemiBold',
  uiBold: 'Manrope_700Bold',
  uiExtraBold: 'Manrope_800ExtraBold',
  displayMedium: 'Manrope_500Medium',
  displaySemiBold: 'Manrope_600SemiBold',
  displayBold: 'Manrope_700Bold',
  displayExtraBold: 'Manrope_800ExtraBold',
} as const;

export const fontSize = {
  xs: 12,
  sm: 14,
  md: 16,
  lg: 20,
  xl: 28,
  '2xl': 40,
  hero: 44,
} as const;

export const shadows = {
  subtleCard: {
    shadowColor: '#14302E',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  subtleGlass: {
    shadowColor: '#14302E',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 2,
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
