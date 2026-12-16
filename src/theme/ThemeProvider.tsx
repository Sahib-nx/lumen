import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { useColorScheme } from 'react-native';

import { useThemeStore } from './themeStore';
import {
  darkColors,
  fontFamilies,
  fontSize,
  lightColors,
  radius,
  shadows,
  spacing,
  type LumenTheme,
  type ThemeMode,
} from './tokens';

interface ThemeContextValue {
  theme: LumenTheme;
  mode: ThemeMode;
  setMode: (mode: ThemeMode) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const systemScheme = useColorScheme();
  const mode = useThemeStore((state) => state.mode);
  const setMode = useThemeStore((state) => state.setMode);

  const value = useMemo<ThemeContextValue>(() => {
    const isDark = mode === 'dark' || (mode === 'system' && systemScheme !== 'light');
    return {
      mode,
      setMode,
      theme: {
        isDark,
        mode,
        colors: isDark ? darkColors : lightColors,
        spacing,
        radius,
        fontFamilies,
        fontSize,
        shadows,
      },
    };
  }, [mode, setMode, systemScheme]);

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error('useTheme must be used within a ThemeProvider.');
  }
  return context;
}
