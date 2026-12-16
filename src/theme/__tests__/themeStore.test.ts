import { useThemeStore } from '../themeStore';

describe('useThemeStore', () => {
  it('defaults to dark mode and persists mode updates', () => {
    expect(useThemeStore.getState().mode).toBe('dark');
    useThemeStore.getState().setMode('light');
    expect(useThemeStore.getState().mode).toBe('light');
    useThemeStore.getState().setMode('system');
    expect(useThemeStore.getState().mode).toBe('system');
    useThemeStore.getState().setMode('dark');
  });
});
