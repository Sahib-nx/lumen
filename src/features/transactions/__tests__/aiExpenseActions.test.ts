import NetInfo from '@react-native-community/netinfo';
import { Timestamp, doc, increment, writeBatch } from '@react-native-firebase/firestore';

import {
  isLikelyEditOrDeleteCommand,
  parseNaturalAiCommand,
  tryParseLocalLearnedExpense,
} from '@/features/ai-log/magicLogApi';
import { useAuthStore } from '@/features/auth/authStore';
import { computeThirtyDayBudgetMetrics } from '@/features/budgets/budgetMath';
import { useStreakStore } from '@/features/home/streak';
import { analyzeReceiptImage } from '@/features/scan/receiptApi';
import {
  clearAiCommandDedupeCache,
  clearTransactionRequestDedupeCache,
  commitExtractedTransactions,
  executeAiDeleteCommand,
  executeAiEditCommand,
} from '@/features/transactions/api';
import { toDateValue } from '@/features/transactions/balanceMath';
import { AiServiceError, resetAiRateLimit, saveGeminiApiKey, removeGeminiApiKey } from '@/lib/ai';
import type { Category, CurrencyMeta } from '@/types/finance';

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

const INR: CurrencyMeta = { code: 'INR', symbol: '₹', name: 'Indian Rupee', minorMultiplier: 100 };

const CATEGORIES: Category[] = [
  { id: 'food', name: 'Food & Dining', emoji: '🍔', color: '#0F5C55', isDefault: true, sortOrder: 1 },
  { id: 'transport', name: 'Transport', emoji: '🚕', color: '#3A7D76', isDefault: true, sortOrder: 2 },
  { id: 'shopping', name: 'Shopping', emoji: '🛍️', color: '#5E706D', isDefault: true, sortOrder: 3 },
  { id: 'groceries', name: 'Groceries', emoji: '🛒', color: '#1F7A6F', isDefault: true, sortOrder: 4 },
  { id: 'personal_care', name: 'Personal Care', emoji: '🧴', color: '#6FC2B5', isDefault: false, sortOrder: 5 },
  { id: 'income', name: 'Income', emoji: '💼', color: '#0F5C55', isDefault: true, sortOrder: 6 },
  { id: 'other', name: 'Other', emoji: '✨', color: '#5E706D', isDefault: true, sortOrder: 7 },
];

interface RecordedBatch {
  sets: { ref: string; data: Record<string, unknown>; opts?: unknown }[];
  deletes: string[];
}

function mockGeminiJson(payload: unknown): void {
  globalThis.fetch = jest.fn(async () => ({
    ok: true,
    status: 200,
    json: async () => ({
      candidates: [{ content: { parts: [{ text: JSON.stringify(payload) }] } }],
    }),
  })) as unknown as typeof fetch;
}

describe('Complete AI expense creation, editing, deletion, receipt save, and offline safety', () => {
  const originalFetch = globalThis.fetch;
  const batches: RecordedBatch[] = [];
  let docSeq = 0;

  beforeEach(async () => {
    batches.length = 0;
    docSeq = 0;
    jest.clearAllMocks();
    clearTransactionRequestDedupeCache();
    clearAiCommandDedupeCache();
    resetAiRateLimit();
    useStreakStore.getState().resetStreak();
    await saveGeminiApiKey('AIzaSyAiActionsTest1234');
    (NetInfo.fetch as jest.Mock).mockResolvedValue({
      isConnected: true,
      isInternetReachable: true,
    });
    useAuthStore.setState({
      user: { uid: 'u1', email: 'sahib@example.com', displayName: 'Sahib', photoURL: null },
      initialized: true,
      onboardingDone: true,
    });

    (doc as jest.Mock).mockImplementation((...args: unknown[]) => {
      const pathParts = args.filter((p): p is string => typeof p === 'string');
      if (pathParts.length > 0) return pathParts.join('/');
      docSeq += 1;
      return `users/u1/transactions/tx_${docSeq}`;
    });

    (increment as jest.Mock).mockImplementation((n: number) => ({ __inc: n }));

    (writeBatch as jest.Mock).mockImplementation(() => {
      const rec: RecordedBatch = { sets: [], deletes: [] };
      batches.push(rec);
      return {
        set: (ref: unknown, data: Record<string, unknown>, opts?: unknown) => {
          rec.sets.push({ ref: String(ref), data, opts });
        },
        delete: (ref: unknown) => {
          rec.deletes.push(String(ref));
        },
        commit: jest.fn(async () => undefined),
      };
    });
  });

  afterEach(async () => {
    globalThis.fetch = originalFetch;
    await removeGeminiApiKey();
  });

  test('voice command creates ₹250 Hair comb expense with Personal Care category, updates balances, and confirms accurately', async () => {
    const fixedNow = new Date(2026, 11, 18, 10, 30, 0);
    mockGeminiJson({
      action: 'create',
      items: [
        {
          amountMajor: 250,
          type: 'expense',
          account: 'bank',
          categoryId: 'personal_care',
          merchant: 'Hair comb',
          dateIso: '2026-12-18',
          note: 'Bought a new hair comb for 250 rupees',
          confidence: 0.95,
        },
      ],
    });

    const parsed = await parseNaturalAiCommand(
      'I bought a new hair comb for 250 rupees. Add this to my expenses.',
      CATEGORIES,
      fixedNow
    );
    expect(parsed.kind).toBe('create');
    if (parsed.kind !== 'create') return;

    const committed = await commitExtractedTransactions({
      items: parsed.items,
      categories: CATEGORIES,
      currency: INR,
      source: 'voice',
      requestKey: 'voice_hair_comb_1',
      balancesSetAt: Timestamp.fromDate(new Date(2026, 11, 1)),
    });

    expect(committed.confirmationMessage).toBe('Added ₹250 for Hair comb to your expenses.');
    expect(committed.transactionIds).toHaveLength(1);
    expect(batches).toHaveLength(1);

    const txWrite = batches[0]!.sets.find((s) => s.ref.includes('/transactions/'));
    expect(txWrite?.data).toMatchObject({
      amount: 25000,
      type: 'expense',
      account: 'bank',
      categoryId: 'personal_care',
      merchant: 'Hair comb',
      source: 'voice',
    });

    const summaryWrite = batches[0]!.sets.find((s) => s.ref === 'users/u1/summaries/2026-12');
    expect(summaryWrite?.data).toMatchObject({
      totalSpent: { __inc: 25000 },
      totalIncome: { __inc: 0 },
      byCategory: { personal_care: { __inc: 25000 } },
    });

    const balanceWrite = batches[0]!.sets.find((s) => s.ref === 'users/u1');
    expect(balanceWrite?.data).toEqual({ balances: { bank: { __inc: -25000 } } });
  });

  test('assigns Cash vs Bank, records Salary as income, and resolves yesterday accurately', async () => {
    const fixedNow = new Date(2026, 11, 18, 10, 30, 0);

    // 1. Lunch using Cash
    mockGeminiJson({
      action: 'create',
      items: [
        {
          amountMajor: 120,
          type: 'expense',
          account: 'cash',
          categoryId: 'food',
          merchant: 'Lunch',
          dateIso: '2026-12-18',
          note: 'Paid 120 for lunch using cash',
          confidence: 0.94,
        },
      ],
    });
    const lunchCmd = await parseNaturalAiCommand(
      'I paid 120 for lunch using cash.',
      CATEGORIES,
      fixedNow
    );
    if (lunchCmd.kind !== 'create') throw new Error('Expected create');
    const lunchRes = await commitExtractedTransactions({
      items: lunchCmd.items,
      categories: CATEGORIES,
      currency: INR,
      source: 'voice',
      balancesSetAt: Timestamp.fromDate(new Date(2026, 11, 1)),
    });
    const lunchBal = batches[0]!.sets.find((s) => s.ref === 'users/u1');
    expect(lunchBal?.data).toEqual({ balances: { cash: { __inc: -12000 } } });
    expect(lunchRes.confirmationMessage).toBe('Added ₹120 for Lunch to your expenses.');

    // 2. Salary as Income (Bank)
    mockGeminiJson({
      action: 'create',
      items: [
        {
          amountMajor: 15000,
          type: 'income',
          account: 'bank',
          categoryId: 'income',
          merchant: 'Salary',
          dateIso: '2026-12-18',
          note: 'Received 15,000 rupees as salary',
          confidence: 0.97,
        },
      ],
    });
    const salaryCmd = await parseNaturalAiCommand(
      'I received 15,000 rupees as salary.',
      CATEGORIES,
      fixedNow
    );
    if (salaryCmd.kind !== 'create') throw new Error('Expected create');
    const salaryRes = await commitExtractedTransactions({
      items: salaryCmd.items,
      categories: CATEGORIES,
      currency: INR,
      source: 'voice',
      balancesSetAt: Timestamp.fromDate(new Date(2026, 11, 1)),
    });
    expect(salaryRes.confirmationMessage).toBe('Added ₹15,000 for Salary to your income.');
    const salarySum = batches[1]!.sets.find((s) => s.ref === 'users/u1/summaries/2026-12');
    expect(salarySum?.data).toMatchObject({
      totalSpent: { __inc: 0 },
      totalIncome: { __inc: 1500000 },
    });
    const salaryBal = batches[1]!.sets.find((s) => s.ref === 'users/u1');
    expect(salaryBal?.data).toEqual({ balances: { bank: { __inc: 1500000 } } });

    // 3. Yesterday petrol
    mockGeminiJson({
      action: 'create',
      items: [
        {
          amountMajor: 800,
          type: 'expense',
          account: 'bank',
          categoryId: 'transport',
          merchant: 'Petrol',
          dateIso: '2026-12-17',
          note: 'Spent 800 yesterday on petrol',
          confidence: 0.93,
        },
      ],
    });
    const petrolCmd = await parseNaturalAiCommand(
      'I spent 800 yesterday on petrol.',
      CATEGORIES,
      fixedNow
    );
    if (petrolCmd.kind !== 'create') throw new Error('Expected create');
    const petrolRes = await commitExtractedTransactions({
      items: petrolCmd.items,
      categories: CATEGORIES,
      currency: INR,
      source: 'text',
    });
    const tx = petrolRes.createdTransactions[0]!;
    expect(toDateValue(tx.date).getDate()).toBe(17);
    expect(tx.categoryId).toBe('transport');
    expect(tx.account).toBe('bank');
  });

  test('asks clarifying question instead of inventing missing details, and executes AI edit & delete updating budget math', async () => {
    const fixedNow = new Date(2026, 11, 18, 10, 30, 0);

    // Ambiguous / missing amount
    mockGeminiJson({
      action: 'clarify',
      clarificationQuestion: 'How much did the hair comb cost?',
    });
    const clarifyCmd = await parseNaturalAiCommand('Bought a hair comb', CATEGORIES, fixedNow);
    expect(clarifyCmd).toEqual({
      kind: 'clarify',
      question: 'How much did the hair comb cost?',
    });
    expect(batches).toHaveLength(0);

    // Initial transaction in memory/recent feed
    const created = (
      await commitExtractedTransactions({
        items: [
          {
            amountMajor: 250,
            type: 'expense',
            account: 'bank',
            categoryId: 'personal_care',
            merchant: 'Hair comb',
            dateIso: '2026-12-18',
            note: 'Hair comb',
          },
        ],
        categories: CATEGORIES,
        currency: INR,
        source: 'voice',
      })
    ).createdTransactions[0]!;

    const baseBudget = computeThirtyDayBudgetMetrics({
      monthlyBudgetMinor: 500000,
      cycleStartKey: '2026-12-18',
      transactions: [created],
      now: fixedNow,
    });
    expect(baseBudget.cycleSpentMinor).toBe(25000);

    // Edit command: "Change my last expense from 250 to 300."
    mockGeminiJson({
      action: 'edit',
      editCommand: {
        fromAmountMajor: 250,
        toAmountMajor: 300,
        targetType: 'expense',
        useLast: true,
      },
    });
    const editCmd = await parseNaturalAiCommand(
      'Change my last expense from 250 to 300.',
      CATEGORIES,
      fixedNow
    );
    if (editCmd.kind !== 'edit') throw new Error('Expected edit');

    const editOutcome = await executeAiEditCommand({
      command: editCmd.command,
      recentTransactions: [created],
      categories: CATEGORIES,
      currency: INR,
      requestKey: 'edit_req_1',
    });
    expect(editOutcome.status).toBe('executed');
    if (editOutcome.status !== 'executed') return;
    expect(editOutcome.message).toBe('Updated Hair comb from ₹250 to ₹300.');

    const updatedBudget = computeThirtyDayBudgetMetrics({
      monthlyBudgetMinor: 500000,
      cycleStartKey: '2026-12-18',
      transactions: [editOutcome.transaction],
      now: fixedNow,
    });
    expect(updatedBudget.cycleSpentMinor).toBe(30000);

    // Delete command: "Delete the expense I just added."
    mockGeminiJson({
      action: 'delete',
      deleteCommand: {
        targetType: 'expense',
        onlyLast: true,
      },
    });
    const deleteCmd = await parseNaturalAiCommand(
      'Delete the expense I just added.',
      CATEGORIES,
      fixedNow
    );
    if (deleteCmd.kind !== 'delete') throw new Error('Expected delete');

    const deleteOutcome = await executeAiDeleteCommand({
      command: deleteCmd.command,
      recentTransactions: [editOutcome.transaction],
      currency: INR,
      requestKey: 'del_req_1',
    });
    expect(deleteOutcome.status).toBe('executed');
    if (deleteOutcome.status !== 'executed') return;
    expect(deleteOutcome.message).toBe('Deleted ₹300 expense for Hair comb.');

    const afterDeleteBudget = computeThirtyDayBudgetMetrics({
      monthlyBudgetMinor: 500000,
      cycleStartKey: '2026-12-18',
      transactions: [],
      now: fixedNow,
    });
    expect(afterDeleteBudget.cycleSpentMinor).toBe(0);
  });

  test('extracts receipt, allows editing details, saves through shared transaction pipeline, and prevents duplicate retries', async () => {
    mockGeminiJson({
      merchant: 'Apna Mart',
      dateIso: '2026-12-18',
      totalMajor: 640,
      taxMajor: 30,
      lineItems: [{ name: 'Shampoo 200ml', normalizedName: 'Shampoo', quantity: 200, unit: 'ml', isDiscountOrTax: false, amountMajor: 320 }],
      suggestedCategoryId: 'groceries',
      note: 'Weekly essentials',
      confidence: 0.91,
    });

    const receipt = await analyzeReceiptImage('ZmFrZQ==', 'image/jpeg', CATEGORIES);
    expect(receipt.merchant).toBe('Apna Mart');

    // User edits category -> Personal Care, account -> cash, and total -> 650 before saving
    const res1 = await commitExtractedTransactions({
      items: [
        {
          amountMajor: 650,
          type: 'expense',
          account: 'cash',
          categoryId: 'personal_care',
          originalCategoryId: receipt.suggestedCategoryId,
          merchant: receipt.merchant,
          dateIso: receipt.dateIso,
          note: receipt.note,
        },
      ],
      categories: CATEGORIES,
      currency: INR,
      source: 'receipt',
      requestKey: 'receipt_dedupe_1',
    });

    // Retry with identical requestKey must NOT create a duplicate transaction
    const res2 = await commitExtractedTransactions({
      items: [
        {
          amountMajor: 650,
          type: 'expense',
          account: 'cash',
          categoryId: 'personal_care',
          originalCategoryId: receipt.suggestedCategoryId,
          merchant: receipt.merchant,
          dateIso: receipt.dateIso,
          note: receipt.note,
        },
      ],
      categories: CATEGORIES,
      currency: INR,
      source: 'receipt',
      requestKey: 'receipt_dedupe_1',
    });

    expect(res1.confirmationMessage).toBe('Added ₹650 for Apna Mart to your expenses.');
    expect(res2.transactionIds).toEqual(res1.transactionIds);
    expect(batches).toHaveLength(1);
  });

  test('supports offline local expense creation while blocking AI-only parsing and preventing false success on failures', async () => {
    const fixedNow = new Date(2026, 11, 18, 12, 0, 0);
    (NetInfo.fetch as jest.Mock).mockResolvedValue({
      isConnected: false,
      isInternetReachable: false,
    });

    // Offline known merchant works and persists via shared pipeline
    const offlineLocal = tryParseLocalLearnedExpense(
      'swiggy 240 cash',
      CATEGORIES,
      { swiggy: 'food' },
      fixedNow
    );
    expect(offlineLocal).not.toBeNull();
    const savedOffline = await commitExtractedTransactions({
      items: [offlineLocal!],
      categories: CATEGORIES,
      currency: INR,
      source: 'voice',
    });
    expect(savedOffline.status).toBe('queued');
    expect(savedOffline.confirmationMessage).toBe(
      'Queued ₹240 for Swiggy to your expenses — will sync when online.'
    );

    // Offline unknown AI command reports offline error honestly and creates no transaction
    const batchCountBefore = batches.length;
    await expect(
      parseNaturalAiCommand('I bought a new hair comb for 250 rupees', CATEGORIES, fixedNow)
    ).rejects.toMatchObject<Partial<AiServiceError>>({ kind: 'offline' });
    expect(isLikelyEditOrDeleteCommand('Change my last expense from 250 to 300')).toBe(true);
    expect(batches).toHaveLength(batchCountBefore);

    // Persistence failure throws cleanly and never emits confirmation
    useAuthStore.setState({ user: null });
    await expect(
      commitExtractedTransactions({
        items: [offlineLocal!],
        categories: CATEGORIES,
        currency: INR,
        source: 'voice',
      })
    ).rejects.toThrow('You must be signed in to add a transaction.');
  });
});
