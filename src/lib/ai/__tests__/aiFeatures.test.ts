import { tryParseLocalLearnedExpense } from '@/features/ai-log/magicLogApi';
import { buildCompactCoachContext } from '@/features/coach/coachContext';
import {
  checkAndRecordAiRateLimit,
  flushAiOfflineQueue,
  getCachedAiValue,
  hashAiInput,
  MagicLogOutputSchema,
  mapToAiServiceError,
  matchKnownMerchantInText,
  QUOTA_FRIENDLY_MESSAGE,
  ReceiptScanOutputSchema,
  resetAiRateLimit,
  setCachedAiValue,
  useAiQueueStore,
} from '@/lib/ai';
import { TimeoutError } from '@/lib/utils/network';
import type { Budget, Category, Goal, MonthlySummary, UserProfile } from '@/types/finance';

const SAMPLE_CATEGORIES: Category[] = [
  { id: 'food', name: 'Food', emoji: '🍔', color: '#F97316', isDefault: true, sortOrder: 1 },
  { id: 'transport', name: 'Transport', emoji: '🚕', color: '#38BDF8', isDefault: true, sortOrder: 2 },
  { id: 'income', name: 'Income', emoji: '💸', color: '#34D399', isDefault: true, sortOrder: 3 },
  { id: 'other', name: 'Other', emoji: '✨', color: '#7C5CFF', isDefault: true, sortOrder: 4 },
];

describe('Phase 4 AI schemas, quota, memory, offline queue, and coach context', () => {
  beforeEach(() => {
    resetAiRateLimit();
    useAiQueueStore.setState({ entries: [] });
  });

  test('validates structured Magic Log and Receipt OCR outputs with Zod', () => {
    const validMagic = MagicLogOutputSchema.parse({
      items: [
        {
          amountMajor: 240,
          type: 'expense',
          categoryId: 'food',
          merchant: 'Biryani Blues',
          dateIso: '2026-12-15',
          note: 'biryani with friends',
          confidence: 0.92,
        },
      ],
    });
    expect(validMagic.items).toHaveLength(1);

    expect(() =>
      MagicLogOutputSchema.parse({
        items: [{ amountMajor: -50, type: 'expense', categoryId: 'food', merchant: 'Test', dateIso: 'bad', note: '', confidence: 2 }],
      })
    ).toThrow();

    const validReceipt = ReceiptScanOutputSchema.parse({
      merchant: 'Blue Tokai',
      dateIso: '2026-12-16',
      totalMajor: 420,
      taxMajor: 20,
      lineItems: [{ name: 'Iced Latte', amountMajor: 400 }],
      suggestedCategoryId: 'food',
      note: 'Coffee receipt',
      confidence: 0.95,
    });
    expect(validReceipt.totalMajor).toBe(420);
  });

  test('enforces client-side sliding-window rate limiting and maps 429 to friendly quota copy', () => {
    for (let i = 0; i < 3; i += 1) {
      checkAndRecordAiRateLimit(3, 60_000);
    }
    expect(() => checkAndRecordAiRateLimit(3, 60_000)).toThrow(QUOTA_FRIENDLY_MESSAGE);

    const quotaErr = mapToAiServiceError(new Error('HTTP 429 RESOURCE_EXHAUSTED'));
    expect(quotaErr.kind).toBe('quota');
    expect(quotaErr.message).toBe(QUOTA_FRIENDLY_MESSAGE);

    const timeoutErr = mapToAiServiceError(new TimeoutError());
    expect(timeoutErr.kind).toBe('timeout');
  });

  test('caches structured AI output in MMKV by deterministic input hash', () => {
    const key = `magic_${hashAiInput('spent 240 on biryani')}`;
    expect(getCachedAiValue<string[]>(key)).toBeNull();
    setCachedAiValue(key, ['biryani']);
    expect(getCachedAiValue<string[]>(key)).toEqual(['biryani']);
  });

  test('skips AI categorization when merchant exists in merchantMemory', () => {
    const memory = { blue_tokai: 'food', uber: 'transport' };
    const match = matchKnownMerchantInText('Paid 180 at Blue Tokai kal', SAMPLE_CATEGORIES, memory);
    expect(match).toEqual({ merchant: 'Blue Tokai', categoryId: 'food' });

    const fixedNow = new Date(2026, 11, 16, 12, 0, 0);
    const localParsed = tryParseLocalLearnedExpense(
      'Paid 180 at Blue Tokai yesterday',
      SAMPLE_CATEGORIES,
      memory,
      fixedNow
    );
    expect(localParsed).toEqual({
      amountMajor: 180,
      type: 'expense',
      categoryId: 'food',
      merchant: 'Blue Tokai',
      dateIso: '2026-12-15',
      note: 'Paid 180 at Blue Tokai yesterday',
      confidence: 0.96,
      learnedFromMemory: true,
    });

    // Multi-item sentences still defer to AI.
    expect(
      tryParseLocalLearnedExpense('Blue Tokai 180 and Uber 240', SAMPLE_CATEGORIES, memory, fixedNow)
    ).toBeNull();
  });

  test('builds compact JSON context with summaries, budgets, goals, and top merchants', () => {
    const profile: UserProfile = {
      name: 'Sahib Singh',
      currency: 'INR',
      monthlyIncome: 12000000,
      onboardingDone: true,
      createdAt: null,
    };
    const summaries: MonthlySummary[] = [
      {
        id: '2026-12',
        totalSpent: 450000,
        totalIncome: 12000000,
        byCategory: { food: 300000, transport: 150000 },
        hasPendingWrites: false,
      },
    ];
    const budgets: Budget[] = [
      { id: '2026-12_food', categoryId: 'food', month: '2026-12', limit: 1000000, hasPendingWrites: false },
    ];
    const goals: Goal[] = [
      { id: 'g1', name: 'Emergency Fund', emoji: '🛡️', target: 5000000, saved: 2000000, deadline: null, hasPendingWrites: false },
    ];

    const ctx = buildCompactCoachContext({
      profile,
      categories: SAMPLE_CATEGORIES,
      summaries,
      budgets,
      goals,
      recentExpenses: [
        { merchant: 'Swiggy', amount: 120000 },
        { merchant: 'Uber', amount: 80000 },
        { merchant: 'Swiggy', amount: 60000 },
      ],
      now: new Date(2026, 11, 16, 12, 0, 0),
    });

    expect(ctx.userName).toBe('Sahib');
    expect(ctx.monthlyIncomeGoal).toBe(120000);
    expect(ctx.months[0]?.byCategory).toEqual({ Food: 3000, Transport: 1500 });
    expect(ctx.budgets[0]).toEqual({ category: 'Food', limit: 10000, spent: 3000 });
    expect(ctx.topMerchants[0]).toEqual({ merchant: 'Swiggy', spent: 1800, count: 2 });
  });

  test('queues offline AI requests and flushes them when online', async () => {
    const entry = useAiQueueStore.getState().enqueue('chai 40', 'text');
    expect(useAiQueueStore.getState().entries).toHaveLength(1);

    const processed = await flushAiOfflineQueue(SAMPLE_CATEGORIES, async () => [
      {
        amountMajor: 40,
        type: 'expense',
        categoryId: 'food',
        merchant: 'Chai Tapri',
        dateIso: '2026-12-16',
        note: 'chai 40',
        confidence: 0.9,
      },
    ]);

    expect(processed).toBe(1);
    const updated = useAiQueueStore.getState().entries.find((e) => e.id === entry.id);
    expect(updated?.status).toBe('ready');
    expect(updated?.items?.[0]?.merchant).toBe('Chai Tapri');
  });
});
