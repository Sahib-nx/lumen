import { getHealthRingColors } from '@/lib/utils/formatters';

describe('getHealthRingColors', () => {
  const palette = { success: '#34D399', warning: '#FBBF24', danger: '#F87171' };

  it('transitions green -> amber -> red based on budget usage', () => {
    expect(getHealthRingColors(0.45, palette)[0]).toBe('#34D399');
    expect(getHealthRingColors(0.75, palette)[0]).toBe('#FBBF24');
    expect(getHealthRingColors(0.98, palette)[0]).toBe('#F87171');
  });
});
