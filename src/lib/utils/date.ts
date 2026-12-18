import { formatGroupedNumber } from './formatters';

/**
 * Returns "YYYY-MM" for a given Date (defaults to current local month).
 */
export function getMonthKey(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

/**
 * Shifts a "YYYY-MM" month key by deltaMonths (e.g. -1 or +1).
 */
export function shiftMonthKey(monthKey: string, deltaMonths: number): string {
  const { start } = getMonthBounds(monthKey);
  const shifted = new Date(start.getFullYear(), start.getMonth() + deltaMonths, 1);
  return getMonthKey(shifted);
}

/**
 * Formats "YYYY-MM" into a readable label such as "Dec 2026".
 */
export function formatMonthLabel(monthKey: string): string {
  const { start } = getMonthBounds(monthKey);
  return start.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
}

/**
 * Computes inclusive start and exclusive end Date bounds for a "YYYY-MM" month key.
 */
export function getMonthBounds(monthKey: string): { start: Date; end: Date } {
  const match = /^(\d{4})-(\d{2})$/.exec(monthKey);
  if (!match) {
    throw new Error(`Invalid month key "${monthKey}". Expected "YYYY-MM".`);
  }
  const year = Number(match[1]);
  const monthIndex = Number(match[2]) - 1;
  const start = new Date(year, monthIndex, 1, 0, 0, 0, 0);
  const end = new Date(year, monthIndex + 1, 1, 0, 0, 0, 0);
  return { start, end };
}

/**
 * Returns number of days remaining in the month including today (always >= 1).
 */
export function getRemainingDaysInMonth(now: Date = new Date()): number {
  const totalDays = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  return Math.max(1, totalDays - now.getDate() + 1);
}

/**
 * Returns a friendly time-of-day greeting for the user.
 */
export function getTimeOfDayGreeting(firstName: string, now: Date = new Date()): string {
  const hour = now.getHours();
  const prefix = hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  return `${prefix}, ${firstName}`;
}

/**
 * Returns "YYYY-MM-DD" for a Date in local time.
 */
export function getDayKey(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Formats a "YYYY-MM-DD" key as "Today", "Yesterday", or "Tue, Dec 15".
 */
export function formatDayLabel(dayKey: string, now: Date = new Date()): string {
  const todayKey = getDayKey(now);
  if (dayKey === todayKey) {
    return 'Today';
  }
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (dayKey === getDayKey(yesterday)) {
    return 'Yesterday';
  }
  const [y, m, d] = dayKey.split('-').map(Number);
  const target = new Date(y ?? now.getFullYear(), (m ?? 1) - 1, d ?? 1);
  return target.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}

/**
 * Converts a major currency string/number (e.g. "1240.50") to integer minor units (e.g. 124050 paise).
 */
export function toMinorUnits(majorValue: number | string, multiplier = 100): number {
  const numeric =
    typeof majorValue === 'number' ? majorValue : Number(majorValue.replace(/,/g, '').trim());
  if (!Number.isFinite(numeric) || numeric < 0) {
    return 0;
  }
  return Math.round(numeric * multiplier);
}

/**
 * Converts integer minor units (e.g. 124050 paise) to major units (e.g. 1240.5).
 */
export function fromMinorUnits(minorUnits: number, multiplier = 100): number {
  if (!Number.isFinite(minorUnits)) {
    return 0;
  }
  return minorUnits / multiplier;
}

/**
 * Formats minor units into a currency string (omits .00 when exact integer).
 */
export function formatCurrencyAmount(
  minorUnits: number,
  symbol: string,
  multiplier = 100
): string {
  const major = fromMinorUnits(minorUnits, multiplier);
  const hasCents = Math.abs(minorUnits % multiplier) !== 0;
  return `${symbol}${formatGroupedNumber(major, hasCents ? 2 : 0)}`;
}

/**
 * Normalizes a merchant name into a safe Firestore document key for merchantMemory.
 */
export function normalizeMerchantKey(merchant: string): string {
  return merchant
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64);
}

/**
 * Converts a #RRGGBB hex color into rgba(r, g, b, alpha).
 */
export function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) {
    return `rgba(124, 92, 255, ${alpha})`;
  }
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  if ([r, g, b].some((v) => Number.isNaN(v))) {
    return `rgba(124, 92, 255, ${alpha})`;
  }
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}
