import { Timestamp, doc, getDocs, writeBatch } from '@react-native-firebase/firestore';

import { useAuthStore } from '@/features/auth/authStore';
import {
  clearTrackedItemsCache,
  getCachedTrackedItems,
  mergeTrackedItems,
  removeItemEntriesForTransaction,
  restoreItemEntriesForTransaction,
  saveReceiptItems,
} from '@/features/items/api';
import {
  appendItemPriceEntries,
  buildItemKey,
  buildMonthOverMonthComparison,
  computeUnitPriceMinor,
  getItemPriceSummary,
  isDiscountOrTaxLine,
  MAX_ITEM_PRICE_ENTRIES,
  normalizeItemUnitAndQuantity,
  sortAndFilterTrackedItems,
} from '@/features/items/itemMath';
import { analyzeReceiptImage } from '@/features/scan/receiptApi';
import { deleteTransaction, restoreTransaction } from '@/features/transactions/mutations';
import { removeGeminiApiKey, saveGeminiApiKey } from '@/lib/ai';
import type { Category, CurrencyMeta, ExpenseTransaction, ItemPriceEntry, TrackedItem } from '@/types/finance';

jest.mock('@/lib/firebase', () => ({
  getFirebaseServices: jest.fn(() => ({
    app: {},
    auth: {},
    firestore: {},
    appCheck: null,
    config: {},
  })),
  requireFirebaseServices: jest.fn(() => ({
    app: {},
    auth: {},
    firestore: {},
    appCheck: null,
    config: {},
  })),
}));

const SAMPLE_CATEGORIES: Category[] = [
  { id: 'groceries', name: 'Groceries', emoji: '🥦', color: '#0F5C55', isDefault: true, sortOrder: 1 },
  { id: 'other', name: 'Other', emoji: '✨', color: '#5E706D', isDefault: true, sortOrder: 2 },
];

describe('Phase 14A: Receipt item prices, unit conversion, matching, and delete cleanup', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(async () => {
    jest.clearAllMocks();
    clearTrackedItemsCache('u1');
    useAuthStore.setState({ user: { uid: 'u1' } as never });
    (getDocs as jest.Mock).mockResolvedValue({ docs: [] });
    await removeGeminiApiKey();
    globalThis.fetch = originalFetch;
  });

  it('normalizes g to kg and ml to L and computes integer paise unit prices', () => {
    const milkHalfLitre = normalizeItemUnitAndQuantity('ml', 500);
    expect(milkHalfLitre).toEqual({ unit: 'L', quantity: 0.5 });
    expect(computeUnitPriceMinor(3300, milkHalfLitre.quantity)).toBe(6600);

    const riceGrams = normalizeItemUnitAndQuantity('grams', 250);
    expect(riceGrams).toEqual({ unit: 'kg', quantity: 0.25 });
    expect(computeUnitPriceMinor(4500, riceGrams.quantity)).toBe(18000);

    const eggs = normalizeItemUnitAndQuantity('piece', 6);
    expect(eggs).toEqual({ unit: 'pcs', quantity: 6 });
    expect(computeUnitPriceMinor(4800, eggs.quantity)).toBe(800);
  });

  it('skips discount and tax lines reliably', () => {
    expect(isDiscountOrTaxLine({ name: 'CGST @ 2.5%', amountMajor: 12 })).toBe(true);
    expect(isDiscountOrTaxLine({ name: 'SGST 9%', amountMajor: 18 })).toBe(true);
    expect(isDiscountOrTaxLine({ name: 'Loyalty Discount', amountMajor: 25 })).toBe(true);
    expect(isDiscountOrTaxLine({ name: 'Round Off', amountMajor: 0.5 })).toBe(true);
    expect(isDiscountOrTaxLine({ name: 'Amul Milk', isDiscountOrTax: true, amountMajor: 33 })).toBe(true);
    expect(isDiscountOrTaxLine({ name: 'Free Item', amountMajor: 0 })).toBe(true);
    expect(isDiscountOrTaxLine({ name: 'Amul Taaza Milk', normalizedName: 'Milk', amountMajor: 33 })).toBe(false);
  });

  it('saves two milk receipts into one item with two comparable prices in L', async () => {
    const batchMock = {
      set: jest.fn(),
      delete: jest.fn(),
      commit: jest.fn(async () => undefined),
    };
    (writeBatch as jest.Mock).mockReturnValue(batchMock);
    (doc as jest.Mock).mockImplementation((_fs, ...segments: string[]) => segments.join('/'));

    await saveReceiptItems({
      uid: 'u1',
      merchant: 'Local Dairy',
      date: new Date(2026, 11, 10),
      transactionId: 'tx_milk_1',
      items: [
        { name: 'Milk', unit: 'ml', quantity: 500, amountMinor: 3300 },
        { name: 'CGST 5%', unit: 'pcs', quantity: 1, amountMinor: 200 },
      ],
    });

    await saveReceiptItems({
      uid: 'u1',
      merchant: 'DMart',
      date: new Date(2026, 11, 15),
      transactionId: 'tx_milk_2',
      items: [
        { name: 'Milk', unit: 'L', quantity: 1, amountMinor: 6800 },
      ],
    });

    const cached = getCachedTrackedItems('u1');
    expect(cached).toHaveLength(1);
    expect(cached[0]?.id).toBe(buildItemKey('Milk', 'L'));
    expect(cached[0]?.displayName).toBe('Milk');
    expect(cached[0]?.unit).toBe('L');
    expect(cached[0]?.entries).toHaveLength(2);
    expect(cached[0]?.entries[0]).toMatchObject({
      merchant: 'Local Dairy',
      unitPrice: 6600,
      quantity: 0.5,
      transactionId: 'tx_milk_1',
    });
    expect(cached[0]?.entries[1]).toMatchObject({
      merchant: 'DMart',
      unitPrice: 6800,
      quantity: 1,
      transactionId: 'tx_milk_2',
    });

    expect(batchMock.set).toHaveBeenCalledWith(
      `users/u1/items/${buildItemKey('Milk', 'L')}`,
      expect.objectContaining({
        displayName: 'Milk',
        unit: 'L',
        entries: expect.arrayContaining([
          expect.objectContaining({ transactionId: 'tx_milk_1', unitPrice: 6600 }),
          expect.objectContaining({ transactionId: 'tx_milk_2', unitPrice: 6800 }),
        ]),
      })
    );
  });

  it('keeps incompatible units separate instead of merging across units', async () => {
    const batchMock = {
      set: jest.fn(),
      delete: jest.fn(),
      commit: jest.fn(async () => undefined),
    };
    (writeBatch as jest.Mock).mockReturnValue(batchMock);
    (doc as jest.Mock).mockImplementation((_fs, ...segments: string[]) => segments.join('/'));

    await saveReceiptItems({
      uid: 'u1',
      merchant: 'Roastery',
      date: new Date(2026, 11, 12),
      transactionId: 'tx_c1',
      items: [{ name: 'Coffee', unit: 'g', quantity: 250, amountMinor: 35000 }],
    });

    await saveReceiptItems({
      uid: 'u1',
      merchant: 'Cafe',
      date: new Date(2026, 11, 13),
      transactionId: 'tx_c2',
      items: [{ name: 'Coffee', unit: 'pcs', quantity: 1, amountMinor: 18000 }],
    });

    const cached = getCachedTrackedItems('u1');
    expect(cached.map((i) => i.id).sort()).toEqual(['coffee_kg', 'coffee_pcs']);
  });

  it('caps stored entries per item at the last 24 entries', () => {
    const existing: ItemPriceEntry[] = Array.from({ length: 24 }, (_, idx) => ({
      date: Timestamp.fromDate(new Date(2026, 0, idx + 1)),
      merchant: `Shop ${idx + 1}`,
      unitPrice: 6000 + idx * 10,
      quantity: 1,
      transactionId: `tx_${idx + 1}`,
    }));

    const newest: ItemPriceEntry = {
      date: Timestamp.fromDate(new Date(2026, 1, 1)),
      merchant: 'Shop 25',
      unitPrice: 7000,
      quantity: 1,
      transactionId: 'tx_25',
    };

    const next = appendItemPriceEntries(existing, [newest], MAX_ITEM_PRICE_ENTRIES);
    expect(next).toHaveLength(24);
    expect(next[0]?.transactionId).toBe('tx_2');
    expect(next[23]?.transactionId).toBe('tx_25');
  });

  it('removes item entries when a transaction is deleted and restores on Undo', async () => {
    const batchMock = {
      set: jest.fn(),
      delete: jest.fn(),
      commit: jest.fn(async () => undefined),
    };
    (writeBatch as jest.Mock).mockReturnValue(batchMock);
    (doc as jest.Mock).mockImplementation((_fs, ...segments: string[]) => segments.join('/'));

    await saveReceiptItems({
      uid: 'u1',
      merchant: 'Dairy 1',
      date: new Date(2026, 11, 10),
      transactionId: 'tx_del_1',
      items: [{ name: 'Milk', unit: 'L', quantity: 1, amountMinor: 6400 }],
    });
    await saveReceiptItems({
      uid: 'u1',
      merchant: 'Dairy 2',
      date: new Date(2026, 11, 12),
      transactionId: 'tx_keep_2',
      items: [{ name: 'Milk', unit: 'L', quantity: 1, amountMinor: 6600 }],
    });

    await removeItemEntriesForTransaction('tx_del_1', 'u1');
    let cached = getCachedTrackedItems('u1');
    expect(cached[0]?.entries.map((e) => e.transactionId)).toEqual(['tx_keep_2']);

    await restoreItemEntriesForTransaction('tx_del_1', 'u1');
    cached = getCachedTrackedItems('u1');
    expect(cached[0]?.entries.map((e) => e.transactionId)).toEqual(['tx_del_1', 'tx_keep_2']);

    // Verify deleteTransaction + restoreTransaction hooks invoke item cleanup on receipt tx
    const receiptTs = { toDate: () => new Date(2026, 11, 10) } as unknown as Timestamp;
    const receiptTx: ExpenseTransaction = {
      id: 'tx_del_1',
      amount: 6400,
      type: 'expense',
      account: 'bank',
      categoryId: 'groceries',
      merchant: 'Dairy 1',
      note: '',
      date: receiptTs,
      source: 'receipt',
      createdAt: receiptTs,
      updatedAt: receiptTs,
      hasPendingWrites: false,
    };

    deleteTransaction(receiptTx, { balancesSetAt: null });
    await new Promise((r) => setTimeout(r, 0));
    expect(getCachedTrackedItems('u1')[0]?.entries.map((e) => e.transactionId)).toEqual(['tx_keep_2']);

    restoreTransaction(receiptTx, { balancesSetAt: null });
    await new Promise((r) => setTimeout(r, 0));
    expect(getCachedTrackedItems('u1')[0]?.entries.map((e) => e.transactionId)).toEqual([
      'tx_del_1',
      'tx_keep_2',
    ]);
  });

  it('deletes item document if its last price entry belongs to the deleted transaction', async () => {
    const batchMock = {
      set: jest.fn(),
      delete: jest.fn(),
      commit: jest.fn(async () => undefined),
    };
    (writeBatch as jest.Mock).mockReturnValue(batchMock);
    (doc as jest.Mock).mockImplementation((_fs, ...segments: string[]) => segments.join('/'));

    await saveReceiptItems({
      uid: 'u1',
      merchant: 'Bakery',
      date: new Date(2026, 11, 14),
      transactionId: 'tx_only_1',
      items: [{ name: 'Bread', unit: 'pack', quantity: 1, amountMinor: 4500 }],
    });

    await removeItemEntriesForTransaction('tx_only_1', 'u1');
    expect(getCachedTrackedItems('u1')).toHaveLength(0);
    expect(batchMock.delete).toHaveBeenCalledWith('users/u1/items/bread_pack');
  });

  it('passes existing item names to Gemini and strips tax/discount lines from receipt analysis', async () => {
    const batchMock = {
      set: jest.fn(),
      delete: jest.fn(),
      commit: jest.fn(async () => undefined),
    };
    (writeBatch as jest.Mock).mockReturnValue(batchMock);
    (doc as jest.Mock).mockImplementation((_fs, ...segments: string[]) => segments.join('/'));

    await saveReceiptItems({
      uid: 'u1',
      merchant: 'Mother Dairy',
      date: new Date(2026, 11, 10),
      transactionId: 'tx_existing',
      items: [{ name: 'Milk', unit: 'L', quantity: 1, amountMinor: 6600 }],
    });

    await saveGeminiApiKey('AIzaSyReceiptItemsTest1234');
    let sentSystemText = '';
    globalThis.fetch = jest.fn(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body ?? '{}')) as {
        systemInstruction?: { parts?: { text?: string }[] };
      };
      sentSystemText = body.systemInstruction?.parts?.[0]?.text ?? '';
      return {
        ok: true,
        status: 200,
        json: async () => ({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      merchant: 'Fresh Mart',
                      dateIso: '2026-12-16',
                      totalMajor: 72,
                      taxMajor: 4,
                      lineItems: [
                        {
                          name: 'AMUL GOLD 500ML',
                          normalizedName: 'Milk',
                          quantity: 500,
                          unit: 'ml',
                          isDiscountOrTax: false,
                          amountMajor: 34,
                        },
                        {
                          name: 'CGST 5%',
                          normalizedName: 'CGST',
                          quantity: 1,
                          unit: 'pcs',
                          isDiscountOrTax: true,
                          amountMajor: 4,
                        },
                        {
                          name: 'Promo Discount',
                          normalizedName: 'Discount',
                          quantity: 1,
                          unit: 'pcs',
                          isDiscountOrTax: false,
                          amountMajor: 10,
                        },
                      ],
                      suggestedCategoryId: 'groceries',
                      note: 'Morning groceries',
                      confidence: 0.94,
                    }),
                  },
                ],
              },
            },
          ],
        }),
      } as unknown as Response;
    }) as unknown as typeof fetch;

    const output = await analyzeReceiptImage('YWJj', 'image/jpeg', SAMPLE_CATEGORIES);
    expect(sentSystemText).toContain('"Milk" (unit: L)');
    expect(output.lineItems).toEqual([
      {
        name: 'AMUL GOLD 500ML',
        normalizedName: 'Milk',
        quantity: 0.5,
        unit: 'L',
        isDiscountOrTax: false,
        amountMajor: 34,
      },
    ]);
  });
});

const INR_CURRENCY: CurrencyMeta = {
  code: 'INR',
  name: 'Indian Rupee',
  symbol: '₹',
  minorMultiplier: 100,
};

function makeFakeTs(dateObj: Date): Timestamp {
  return { toDate: () => dateObj } as unknown as Timestamp;
}

describe('Phase 14B: My Price Book summaries, comparisons, merge, and 200-item search', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    clearTrackedItemsCache('u1');
    useAuthStore.setState({ user: { uid: 'u1' } as never });
    (getDocs as jest.Mock).mockResolvedValue({ docs: [] });
  });

  it('computes latest price, delta from previous, cheapest shop with date, and month comparison only for same unit', () => {
    const milkItem: TrackedItem = {
      id: 'milk_l',
      displayName: 'Milk',
      unit: 'L',
      entries: [
        {
          date: makeFakeTs(new Date(2026, 9, 12)), // Oct 12
          merchant: 'Mother Dairy',
          unitPrice: 6400,
          quantity: 1,
          transactionId: 'tx_oct',
        },
        {
          date: makeFakeTs(new Date(2026, 10, 15)), // Nov 15
          merchant: 'DMart',
          unitPrice: 6200,
          quantity: 1,
          transactionId: 'tx_nov',
        },
        {
          date: makeFakeTs(new Date(2026, 11, 10)), // Dec 10
          merchant: 'Quick Mart',
          unitPrice: 6800,
          quantity: 1,
          transactionId: 'tx_dec',
        },
      ],
      hasPendingWrites: false,
    };

    const summary = getItemPriceSummary(milkItem);
    expect(summary.latestEntry?.unitPrice).toBe(6800);
    expect(summary.previousEntry?.unitPrice).toBe(6200);
    expect(summary.deltaFromPreviousMinor).toBe(600);
    expect(summary.cheapestEntry?.merchant).toBe('DMart');
    expect(summary.cheapestEntry?.unitPrice).toBe(6200);

    // Same-unit month comparison compares Dec (₹68) vs latest prior month Nov (₹62) => ₹6 more
    expect(buildMonthOverMonthComparison(milkItem, INR_CURRENCY)).toBe(
      'Milk costs you ₹6 more than in November'
    );

    // Direct Oct -> Dec example
    const octVsDecItem: TrackedItem = {
      ...milkItem,
      entries: [milkItem.entries[0]!, milkItem.entries[2]!],
    };
    expect(buildMonthOverMonthComparison(octVsDecItem, INR_CURRENCY)).toBe(
      'Milk costs you ₹4 more than in October'
    );

    // Mismatched unit check strictly returns null
    expect(buildMonthOverMonthComparison(octVsDecItem, INR_CURRENCY, 'kg')).toBeNull();
  });

  it('merges two same-unit items into one and blocks cross-unit merges', async () => {
    const batchMock = {
      set: jest.fn(),
      delete: jest.fn(),
      commit: jest.fn(async () => undefined),
    };
    (writeBatch as jest.Mock).mockReturnValue(batchMock);
    (doc as jest.Mock).mockImplementation((_fs, ...segments: string[]) => segments.join('/'));

    await saveReceiptItems({
      uid: 'u1',
      merchant: 'Dairy A',
      date: new Date(2026, 9, 5),
      transactionId: 'tx_m1',
      items: [{ name: 'Full Cream Milk', unit: 'L', quantity: 1, amountMinor: 6400 }],
    });
    await saveReceiptItems({
      uid: 'u1',
      merchant: 'Dairy B',
      date: new Date(2026, 11, 5),
      transactionId: 'tx_m2',
      items: [{ name: 'Milk', unit: 'ml', quantity: 500, amountMinor: 3400 }],
    });
    await saveReceiptItems({
      uid: 'u1',
      merchant: 'Roastery',
      date: new Date(2026, 11, 6),
      transactionId: 'tx_rice',
      items: [{ name: 'Rice', unit: 'kg', quantity: 1, amountMinor: 9000 }],
    });

    const cached = getCachedTrackedItems('u1');
    const sourceMilk = cached.find((i) => i.id === 'full_cream_milk_l')!;
    const targetMilk = cached.find((i) => i.id === 'milk_l')!;
    const riceKg = cached.find((i) => i.id === 'rice_kg')!;

    await expect(mergeTrackedItems(sourceMilk, riceKg, 'u1')).rejects.toThrow(
      'Only items with the same unit can be merged.'
    );

    const merged = await mergeTrackedItems(sourceMilk, targetMilk, 'u1');
    expect(merged.id).toBe('milk_l');
    expect(merged.entries).toHaveLength(2);
    expect(batchMock.delete).toHaveBeenCalledWith('users/u1/items/full_cream_milk_l');

    const afterCache = getCachedTrackedItems('u1');
    expect(afterCache.some((i) => i.id === 'full_cream_milk_l')).toBe(false);
    expect(afterCache.find((i) => i.id === 'milk_l')?.entries).toHaveLength(2);
  });

  it('filters and sorts 200 tracked items cleanly', () => {
    const twoHundred: TrackedItem[] = Array.from({ length: 200 }, (_, idx) => ({
      id: `item_${idx}_pcs`,
      displayName: idx === 137 ? 'Organic Honey' : `Grocery Item ${idx}`,
      unit: 'pcs',
      entries: [
        {
          date: makeFakeTs(new Date(2026, 0, (idx % 28) + 1)),
          merchant: idx === 42 ? 'Green Basket' : `Store ${idx}`,
          unitPrice: 5000 + idx * 100,
          quantity: 1,
          transactionId: `tx_${idx}`,
        },
      ],
      hasPendingWrites: false,
    }));

    expect(sortAndFilterTrackedItems(twoHundred, '')).toHaveLength(200);
    const honeyMatches = sortAndFilterTrackedItems(twoHundred, 'organic honey');
    expect(honeyMatches.map((i) => i.displayName)).toEqual(['Organic Honey']);

    const shopMatches = sortAndFilterTrackedItems(twoHundred, 'green basket');
    expect(shopMatches).toHaveLength(1);
    expect(shopMatches[0]?.id).toBe('item_42_pcs');
  });
});
