import { darkColors, lightColors } from '../tokens';

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => `${c}${c}`).join('') : clean;
  const num = Number.parseInt(full, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(fgHex: string, bgHex: string): number {
  const l1 = relativeLuminance(fgHex);
  const l2 = relativeLuminance(bgHex);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

describe('Pine & Luma WCAG AA contrast verification', () => {
  it('meets WCAG AA (>= 4.5:1) across Light Mode token pairs', () => {
    expect(contrastRatio(lightColors.textPrimary, lightColors.bg)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(lightColors.textPrimary, lightColors.surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(lightColors.textSecondary, lightColors.bg)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(lightColors.textSecondary, lightColors.surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(lightColors.onPrimary, lightColors.primary)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(lightColors.primary, lightColors.surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(lightColors.coral, lightColors.surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(lightColors.aiText, lightColors.aiSurface)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(lightColors.aiText, lightColors.aiYellow)).toBeGreaterThanOrEqual(4.5);
  });

  it('meets WCAG AA (>= 4.5:1) across Dark Mode token pairs including #6FC2B5 primary', () => {
    expect(contrastRatio(darkColors.textPrimary, darkColors.bg)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(darkColors.textPrimary, darkColors.surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(darkColors.textSecondary, darkColors.bg)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(darkColors.textSecondary, darkColors.surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(darkColors.onPrimary, darkColors.primary)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(darkColors.primary, darkColors.surface)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(darkColors.textPrimary, darkColors.coral)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(darkColors.aiText, darkColors.aiSurface)).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio('#14302E', darkColors.aiYellow)).toBeGreaterThanOrEqual(4.5);
  });
});
