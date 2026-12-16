import {
  formatCurrencyAmount,
  formatDayLabel,
  fromMinorUnits,
  getMonthBounds,
  getMonthKey,
  getRemainingDaysInMonth,
  getTimeOfDayGreeting,
  hexToRgba,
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

  it('computes remaining days in month (>= 1) and day labels', () => {
    const dec31 = new Date(2026, 11, 31);
    expect(getRemainingDaysInMonth(dec31)).toBe(1);
    expect(getRemainingDaysInMonth(new Date(2026, 11, 16))).toBe(16);
    expect(formatDayLabel('2026-12-16', new Date(2026, 11, 16))).toBe('Today');
    expect(formatDayLabel('2026-12-15', new Date(2026, 11, 16))).toBe('Yesterday');
  });

  it('generates friendly time-of-day greetings', () => {
    expect(getTimeOfDayGreeting('Sahib', new Date(2026, 11, 16, 9, 0))).toBe('Good morning, Sahib');
    expect(getTimeOfDayGreeting('Sahib', new Date(2026, 11, 16, 14, 0))).toBe(
      'Good afternoon, Sahib'
    );
    expect(getTimeOfDayGreeting('Sahib', new Date(2026, 11, 16, 20, 0))).toBe('Good evening, Sahib');
  });

  it('converts and formats minor currency units and hex rgba tints', () => {
    expect(toMinorUnits('240.50')).toBe(24050);
    expect(toMinorUnits('1,850')).toBe(185000);
    expect(fromMinorUnits(24050)).toBe(240.5);
    expect(formatCurrencyAmount(24000, '₹')).toBe('₹240');
    expect(formatCurrencyAmount(24050, '₹')).toBe('₹240.50');
    expect(hexToRgba('#7C5CFF', 0.15)).toBe('rgba(124, 92, 255, 0.15)');
  });

  it('normalizes merchant keys for Firestore document IDs', () => {
    expect(normalizeMerchantKey('Blue Tokai Coffee #2')).toBe('blue_tokai_coffee_2');
  });
});
