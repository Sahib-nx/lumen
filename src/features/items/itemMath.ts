import { formatCurrencyAmount, getMonthKey } from '@/lib/utils/date';
import type { CurrencyMeta, ItemPriceEntry, TrackedItem } from '@/types/finance';

export const MAX_ITEM_PRICE_ENTRIES = 24;

export interface NormalizedUnitQuantity {
  unit: string;
  quantity: number;
}

const WEIGHT_GRAM_UNITS = new Set(['g', 'gm', 'gms', 'gram', 'grams']);
const WEIGHT_KG_UNITS = new Set(['kg', 'kgs', 'kilogram', 'kilograms', 'kilo', 'kilos']);
const VOLUME_ML_UNITS = new Set([
  'ml',
  'milliliter',
  'milliliters',
  'millilitre',
  'millilitres',
]);
const VOLUME_L_UNITS = new Set([
  'l',
  'lt',
  'ltr',
  'ltrs',
  'liter',
  'liters',
  'litre',
  'litres',
]);
const COUNT_PCS_UNITS = new Set([
  '',
  'pc',
  'pcs',
  'piece',
  'pieces',
  'unit',
  'units',
  'ea',
  'each',
  'no',
  'nos',
  'ct',
  'count',
  'item',
  'items',
]);
const PACK_UNITS = new Set(['pack', 'packs', 'pkt', 'pkts', 'packet', 'packets']);

const DISCOUNT_OR_TAX_REGEX =
  /\b(cgst|sgst|igst|ugst|gst|vat|tax|cess|discount|disc|coupon|promo|voucher|cashback|rebate|savings|round\s*-?\s*off|roundoff|sub\s*-?\s*total|grand\s*-?\s*total|net\s*-?\s*total|total\s+payable|amount\s+paid|balance\s+due|change\s+due|tip|service\s+charge)\b/i;

function roundQuantity(value: number): number {
  const rounded = Math.round(value * 10000) / 10000;
  return rounded > 0 ? rounded : 0.0001;
}

/**
 * Normalizes quantity and unit to comparable base units:
 * - g/gram -> kg (quantity / 1000)
 * - ml/millilitre -> L (quantity / 1000)
 * - pc/piece/each -> pcs
 * - pkt/packet/pack -> pack
 */
export function normalizeItemUnitAndQuantity(
  rawUnit?: string,
  rawQuantity?: number
): NormalizedUnitQuantity {
  const safeQty =
    typeof rawQuantity === 'number' && Number.isFinite(rawQuantity) && rawQuantity > 0
      ? rawQuantity
      : 1;
  const cleaned = (rawUnit ?? '').trim().toLowerCase().replace(/\.$/, '');

  if (WEIGHT_GRAM_UNITS.has(cleaned)) {
    return { unit: 'kg', quantity: roundQuantity(safeQty / 1000) };
  }
  if (WEIGHT_KG_UNITS.has(cleaned)) {
    return { unit: 'kg', quantity: roundQuantity(safeQty) };
  }
  if (VOLUME_ML_UNITS.has(cleaned)) {
    return { unit: 'L', quantity: roundQuantity(safeQty / 1000) };
  }
  if (VOLUME_L_UNITS.has(cleaned)) {
    return { unit: 'L', quantity: roundQuantity(safeQty) };
  }
  if (COUNT_PCS_UNITS.has(cleaned)) {
    return { unit: 'pcs', quantity: roundQuantity(safeQty) };
  }
  if (PACK_UNITS.has(cleaned)) {
    return { unit: 'pack', quantity: roundQuantity(safeQty) };
  }

  return {
    unit: cleaned.slice(0, 20) || 'pcs',
    quantity: roundQuantity(safeQty),
  };
}

/**
 * Computes unit price in integer minor units (e.g. paise) per canonical unit.
 */
export function computeUnitPriceMinor(totalLineMinor: number, canonicalQuantity: number): number {
  if (!Number.isFinite(totalLineMinor) || totalLineMinor <= 0) {
    return 0;
  }
  const safeQty =
    Number.isFinite(canonicalQuantity) && canonicalQuantity > 0 ? canonicalQuantity : 1;
  return Math.max(1, Math.round(totalLineMinor / safeQty));
}

export function normalizeItemDisplayName(rawName: string): string {
  return rawName.trim().replace(/\s+/g, ' ').slice(0, 80);
}

/**
 * Produces a stable Firestore document ID combining normalized product name and canonical unit
 * so different units (e.g. Milk in L vs pcs) are never mixed.
 */
export function buildItemKey(displayName: string, canonicalUnit: string): string {
  const nameSlug = displayName
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 56);
  const unitSlug = canonicalUnit
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 16);
  return `${nameSlug || 'item'}_${unitSlug || 'pcs'}`;
}

export function isDiscountOrTaxLine(line: {
  name?: string;
  normalizedName?: string;
  isDiscountOrTax?: boolean;
  amountMajor?: number;
}): boolean {
  if (line.isDiscountOrTax === true) {
    return true;
  }
  if (typeof line.amountMajor === 'number' && line.amountMajor <= 0) {
    return true;
  }
  const combined = `${line.name ?? ''} ${line.normalizedName ?? ''}`.trim();
  if (!combined) {
    return true;
  }
  return DISCOUNT_OR_TAX_REGEX.test(combined);
}

export function findMatchingExistingItem(
  existingItems: readonly Pick<TrackedItem, 'id' | 'displayName' | 'unit'>[],
  candidateName: string,
  canonicalUnit: string
): Pick<TrackedItem, 'id' | 'displayName' | 'unit'> | undefined {
  const cleanCandidate = normalizeItemDisplayName(candidateName);
  if (!cleanCandidate) {
    return undefined;
  }
  const candidateKey = buildItemKey(cleanCandidate, canonicalUnit);
  const lowerCandidate = cleanCandidate.toLowerCase();

  return existingItems.find(
    (item) =>
      item.id === candidateKey ||
      (item.unit === canonicalUnit && item.displayName.trim().toLowerCase() === lowerCandidate)
  );
}

function entryDateMs(entry: Pick<ItemPriceEntry, 'date'>): number {
  if (entry.date && typeof entry.date.toDate === 'function') {
    return entry.date.toDate().getTime();
  }
  if (entry.date instanceof Date) {
    return entry.date.getTime();
  }
  return 0;
}

export function appendItemPriceEntries(
  existingEntries: readonly ItemPriceEntry[],
  additions: readonly ItemPriceEntry[],
  maxEntries = MAX_ITEM_PRICE_ENTRIES
): ItemPriceEntry[] {
  const merged = [...existingEntries, ...additions].sort((a, b) => entryDateMs(a) - entryDateMs(b));
  if (merged.length <= maxEntries) {
    return merged;
  }
  return merged.slice(merged.length - maxEntries);
}

export function removeEntriesByTransactionId(
  entries: readonly ItemPriceEntry[],
  transactionId: string
): ItemPriceEntry[] {
  return entries.filter((entry) => entry.transactionId !== transactionId);
}

export interface ItemPriceSummary {
  latestEntry: ItemPriceEntry | null;
  previousEntry: ItemPriceEntry | null;
  deltaFromPreviousMinor: number | null;
  cheapestEntry: ItemPriceEntry | null;
  sortedEntries: ItemPriceEntry[];
}

export function sortEntriesChronologically(
  entries: readonly ItemPriceEntry[]
): ItemPriceEntry[] {
  return [...entries].sort((a, b) => entryDateMs(a) - entryDateMs(b));
}

export function canCompareItemUnits(unitA?: string, unitB?: string): boolean {
  const normA = normalizeItemUnitAndQuantity(unitA, 1).unit;
  const normB = normalizeItemUnitAndQuantity(unitB, 1).unit;
  return normA === normB;
}

export function getItemPriceSummary(item: Pick<TrackedItem, 'entries'>): ItemPriceSummary {
  const sortedEntries = sortEntriesChronologically(item.entries);
  if (sortedEntries.length === 0) {
    return {
      latestEntry: null,
      previousEntry: null,
      deltaFromPreviousMinor: null,
      cheapestEntry: null,
      sortedEntries: [],
    };
  }

  const latestEntry = sortedEntries[sortedEntries.length - 1] ?? null;
  const previousEntry =
    sortedEntries.length >= 2 ? (sortedEntries[sortedEntries.length - 2] ?? null) : null;
  const deltaFromPreviousMinor =
    latestEntry && previousEntry ? latestEntry.unitPrice - previousEntry.unitPrice : null;

  let cheapestEntry: ItemPriceEntry | null = null;
  for (const entry of sortedEntries) {
    if (!cheapestEntry || entry.unitPrice <= cheapestEntry.unitPrice) {
      cheapestEntry = entry;
    }
  }

  return {
    latestEntry,
    previousEntry,
    deltaFromPreviousMinor,
    cheapestEntry,
    sortedEntries,
  };
}

function formatLongMonth(date: Date): string {
  const months = [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December',
  ];
  return months[date.getMonth()] ?? '';
}

/**
 * Builds a comparison sentence like "Milk costs you ₹4 more than in October"
 * only when there is an earlier month's entry with the exact same canonical unit.
 */
export function buildMonthOverMonthComparison(
  item: Pick<TrackedItem, 'displayName' | 'unit' | 'entries'>,
  currency: CurrencyMeta,
  comparedUnit?: string
): string | null {
  if (comparedUnit && !canCompareItemUnits(item.unit, comparedUnit)) {
    return null;
  }

  const sorted = sortEntriesChronologically(item.entries);
  if (sorted.length < 2) {
    return null;
  }

  const latest = sorted[sorted.length - 1];
  if (!latest) {
    return null;
  }

  const latestDate =
    typeof latest.date.toDate === 'function' ? latest.date.toDate() : new Date(entryDateMs(latest));
  const latestMonth = getMonthKey(latestDate);

  let priorMonthEntry: ItemPriceEntry | null = null;
  for (let i = sorted.length - 2; i >= 0; i -= 1) {
    const candidate = sorted[i];
    if (!candidate) continue;
    const candidateDate =
      typeof candidate.date.toDate === 'function'
        ? candidate.date.toDate()
        : new Date(entryDateMs(candidate));
    if (getMonthKey(candidateDate) !== latestMonth) {
      priorMonthEntry = candidate;
      break;
    }
  }

  if (!priorMonthEntry) {
    return null;
  }

  const priorDate =
    typeof priorMonthEntry.date.toDate === 'function'
      ? priorMonthEntry.date.toDate()
      : new Date(entryDateMs(priorMonthEntry));
  const monthName = formatLongMonth(priorDate);
  const diffMinor = latest.unitPrice - priorMonthEntry.unitPrice;
  if (diffMinor === 0) {
    return `${item.displayName} costs you the same as in ${monthName}`;
  }

  const absText = formatCurrencyAmount(
    Math.abs(diffMinor),
    currency.symbol,
    currency.minorMultiplier
  );
  const direction = diffMinor > 0 ? 'more' : 'less';
  return `${item.displayName} costs you ${absText} ${direction} than in ${monthName}`;
}

export function sortAndFilterTrackedItems(
  items: readonly TrackedItem[],
  searchQuery: string
): TrackedItem[] {
  const q = searchQuery.trim().toLowerCase();
  const filtered = q
    ? items.filter((item) => {
        if (item.displayName.toLowerCase().includes(q) || item.unit.toLowerCase().includes(q)) {
          return true;
        }
        return item.entries.some((entry) => entry.merchant.toLowerCase().includes(q));
      })
    : [...items];

  return filtered.sort((a, b) => {
    const aLast = a.entries.length > 0 ? entryDateMs(a.entries[a.entries.length - 1]!) : 0;
    const bLast = b.entries.length > 0 ? entryDateMs(b.entries[b.entries.length - 1]!) : 0;
    if (bLast !== aLast) {
      return bLast - aLast;
    }
    return a.displayName.localeCompare(b.displayName);
  });
}
