import { appendAmountKey, formatGroupedNumber } from '@/lib/utils/formatters';

describe('appendAmountKey', () => {
  it('handles digits, decimals, leading zero, and backspace', () => {
    expect(appendAmountKey('', '5')).toBe('5');
    expect(appendAmountKey('0', '5')).toBe('5');
    expect(appendAmountKey('', '.')).toBe('0.');
    expect(appendAmountKey('12.3', '.')).toBe('12.3');
    expect(appendAmountKey('12.34', '5')).toBe('12.34');
    expect(appendAmountKey('123', 'BACKSPACE')).toBe('12');
    expect(appendAmountKey('', 'BACKSPACE')).toBe('');
  });
});

describe('formatGroupedNumber', () => {
  it('formats Indian currency grouping cleanly', () => {
    expect(formatGroupedNumber(0)).toBe('0');
    expect(formatGroupedNumber(950)).toBe('950');
    expect(formatGroupedNumber(1850)).toBe('1,850');
    expect(formatGroupedNumber(124500)).toBe('1,24,500');
    expect(formatGroupedNumber(1234.5, 2)).toBe('1,234.50');
  });
});
