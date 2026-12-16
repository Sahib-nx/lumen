import { create } from 'zustand';

import { appStorage } from '../lib/storage';
import type { ThemeMode } from './tokens';

const THEME_MODE_KEY = 'lumen.theme.mode';

function isValidThemeMode(value: string | undefined): value is ThemeMode {
  return value === 'system' || value === 'dark' || value === 'light';
}

function loadSavedThemeMode(): ThemeMode {
  const saved = appStorage.getString(THEME_MODE_KEY);
  return isValidThemeMode(saved) ? saved : 'dark';
}

interface ThemeStoreState {
  mode: ThemeMode;
  setMode: (mode: ThemeMode) => void;
}

export const useThemeStore = create<ThemeStoreState>((set) => ({
  mode: loadSavedThemeMode(),
  setMode: (mode) => {
    appStorage.setString(THEME_MODE_KEY, mode);
    set({ mode });
  },
}));
