import {
  fromMinorUnits,
  getMonthBounds,
  getMonthKey,
  normalizeMerchantKey,
  toMinorUnits,
} from '../date';

describe('date and currency utilities', () => {
  it('formats YYYY-MM month keys and bounds', () => {
    expect(getMonthKey(new Date(2026, 11, 16))).toBe('2026-12');
    const { start, end } = getMonthBounds('2026-02');
    expect(start.getFullYear()).toBe(2026);
    expect(start.getMonth()).toBe(1);
    expect(end.getMonth()).toBe(2);
  });

  it('converts between major and integer minor currency units', () => {
    expect(toMinorUnits('240.50')).toBe(24050);
    expect(toMinorUnits('1,850')).toBe(185000);
    expect(fromMinorUnits(24050)).toBe(240.5);
  });

  it('normalizes merchant keys for Firestore document IDs', () => {
    expect(normalizeMerchantKey('Blue Tokai Coffee #2')).toBe('blue_tokai_coffee_2');
  });
});
