/**
 * Returns "YYYY-MM" for a given Date (defaults to current local month).
 */
export function getMonthKey(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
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
 * Converts a major currency string/number (e.g. "1240.50") to integer minor units (e.g. 124050 paise).
 */
export function toMinorUnits(majorValue: number | string, multiplier = 100): number {
  const numeric = typeof majorValue === 'number' ? majorValue : Number(majorValue.replace(/,/g, '').trim());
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
