import { Timestamp } from '@react-native-firebase/firestore';

import {
  DUPLICATE_WINDOW_MS,
  findMatchingDuplicate,
} from '@/features/share/duplicateCheck';
import {
  describeRejectedPaymentScreenshot,
  parsePaymentScreenshotDate,
} from '@/features/share/paymentScreenshotApi';
import {
  flushSharedScreenshotQueue,
  usePendingShareStore,
} from '@/features/share/shareStore';
import {
  PaymentScreenshotOutputSchema,
  acknowledgeGeminiPrivacy,
  saveGeminiApiKey,
} from '@/lib/ai';
import type { Category, ExpenseTransaction } from '@/types/finance';

jest.mock('expo-file-system', () => ({
  Paths: { cache: { uri: 'file:///data/user/0/com.sahib.lumen/cache/' } },
  File: jest.fn().mockImplementation((uri: string) => ({
    uri,
    exists: false,
    delete: jest.fn(),
  })),
}));

const CATEGORIES: Category[] = [
  { id: 'food', name: 'Food', emoji: '🍔', color: '#0F5C55', isDefault: true, sortOrder: 1 },
  { id: 'income', name: 'Income', emoji: '💼', color: '#0F5C55', isDefault: true, sortOrder: 2 },
  { id: 'other', name: 'Other', emoji: '✨', color: '#5E706D', isDefault: true, sortOrder: 3 },
];

function makeTx(overrides: Partial<ExpenseTransaction> & { dateObj: Date }): ExpenseTransaction {
  const ts = { toDate: () => overrides.dateObj } as unknown as Timestamp;
  return {
    id: overrides.id ?? 'tx1',
    amount: overrides.amount ?? 250_00,
    type: overrides.type ?? 'expense',
    account: overrides.account ?? 'bank',
    categoryId: overrides.categoryId ?? 'food',
    merchant: overrides.merchant ?? 'Blue Tokai',
    note: overrides.note ?? '',
    date: ts,
    source: overrides.source ?? 'receipt',
    upiRef: overrides.upiRef,
    createdAt: ts,
    updatedAt: ts,
    hasPendingWrites: false,
  };
}

describe('Phase 13B payment screenshot parsing, duplicates, and offline queue', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    usePendingShareStore.setState({ pendingImage: null, queuedScreenshots: [] });
  });

  test('validates Gemini JSON schema with zod and explains failed/pending/non-payment images', () => {
    const valid = PaymentScreenshotOutputSchema.parse({
      isPayment: true,
      status: 'success',
      direction: 'paid',
      amount: 240,
      payee: 'Blue Tokai',
      date: '2026-12-16T14:20',
      upiRef: '435120987654',
      category: 'food',
      confidence: 0.96,
    });
    expect(valid.status).toBe('success');
    expect(valid.upiRef).toBe('435120987654');

    const parsedDate = parsePaymentScreenshotDate('2026-12-16T14:20');
    expect(parsedDate.getFullYear()).toBe(2026);
    expect(parsedDate.getHours()).toBe(14);
    expect(parsedDate.getMinutes()).toBe(20);

    expect(
      describeRejectedPaymentScreenshot({ ...valid, isPayment: false, status: 'unknown' })
    ).toContain('does not look like a UPI or bank payment screenshot');
    expect(describeRejectedPaymentScreenshot({ ...valid, status: 'failed' })).toContain('failed');
    expect(describeRejectedPaymentScreenshot({ ...valid, status: 'pending' })).toContain('pending');
  });

  test('detects duplicates by upiRef or same amount + payee within 10 minutes', () => {
    const baseTime = new Date(2026, 11, 16, 14, 0, 0);
    const existing = makeTx({
      id: 'tx_existing',
      amount: 350_00,
      merchant: 'Chai Point',
      upiRef: 'UTR998877',
      dateObj: baseTime,
    });

    // Exact upiRef match (even at different timestamp)
    const refMatch = findMatchingDuplicate([existing], {
      amountMinor: 350_00,
      payee: 'Chai Point',
      date: new Date(baseTime.getTime() + 60 * 60 * 1000),
      upiRef: 'utr998877',
    });
    expect(refMatch?.reason).toBe('upiRef');

    // Same amount + normalized payee within 10 min (without upiRef)
    const windowMatch = findMatchingDuplicate([existing], {
      amountMinor: 350_00,
      payee: 'chai-point!',
      date: new Date(baseTime.getTime() + DUPLICATE_WINDOW_MS - 1000),
    });
    expect(windowMatch?.reason).toBe('amountAndPayee');

    // Outside 10-minute window and different/no upiRef -> no duplicate
    const noMatch = findMatchingDuplicate([existing], {
      amountMinor: 350_00,
      payee: 'Chai Point',
      date: new Date(baseTime.getTime() + DUPLICATE_WINDOW_MS + 60_000),
      upiRef: 'UTR111222',
    });
    expect(noMatch).toBeNull();
  });

  test('queues offline screenshots and flushes them to ready without auto-saving', async () => {
    await saveGeminiApiKey('AIzaSyTestQueue1234');
    acknowledgeGeminiPrivacy();

    const entry = usePendingShareStore.getState().enqueueScreenshot({
      uri: 'file:///data/user/0/com.sahib.lumen/cache/shot.png',
      fileName: 'shot.png',
      mimeType: 'image/png',
      width: 1080,
      height: 2400,
    });
    expect(entry.status).toBe('pending');

    const flushed = await flushSharedScreenshotQueue(CATEGORIES, async () => ({
      isPayment: true,
      status: 'success',
      direction: 'paid',
      amount: 199,
      payee: 'Swiggy',
      date: '2026-12-16T15:10',
      upiRef: '555666777',
      category: 'food',
      confidence: 0.93,
    }));

    expect(flushed).toBe(1);
    const updated = usePendingShareStore
      .getState()
      .queuedScreenshots.find((q) => q.id === entry.id);
    expect(updated?.status).toBe('ready');
    expect(updated?.parsed?.payee).toBe('Swiggy');
  });
});
