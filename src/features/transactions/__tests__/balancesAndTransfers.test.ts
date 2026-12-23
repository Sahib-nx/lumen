import { Timestamp, doc, increment, writeBatch } from '@react-native-firebase/firestore';

import { buildActivityFeed } from '@/features/activity/groupTransactions';
import { useAuthStore } from '@/features/auth/authStore';
import { useStreakStore } from '@/features/home/streak';
import { detectMoneyLeaks } from '@/features/insights/analytics';
import {
  analyzeMoodPatterns,
  buildDailySpendSeries,
} from '@/features/insights/futureAndMoodAnalytics';
import { detectRecurringCharges } from '@/features/insights/subscriptionRadar';
import {
  computeTransactionBalanceDelta,
  normalizeAccount,
  shouldAffectBalances,
} from '@/features/transactions/balanceMath';
import {
  addTransaction,
  deleteTransaction,
  mapTransactionDoc,
  restoreTransaction,
  updateTransaction,
} from '@/features/transactions/mutations';
import type { Category, CurrencyMeta, ExpenseTransaction } from '@/types/finance';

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
  { id: 'food', name: 'Food', emoji: '🍔', color: '#E07A5F', isDefault: true, sortOrder: 1 },
  { id: 'income', name: 'Income', emoji: '💼', color: '#0F5C55', isDefault: true, sortOrder: 2 },
];

interface RecordedBatch {
  sets: { ref: string; data: Record<string, unknown>; opts?: unknown }[];
  deletes: string[];
}

function makeFakeTimestamp(ms: number): Timestamp {
  return {
    toDate: () => new Date(ms),
    toMillis: () => ms,
  } as unknown as Timestamp;
}

describe('Phase 9 Bank & Cash balances and transfers', () => {
  const batches: RecordedBatch[] = [];

  beforeEach(() => {
    batches.length = 0;
    jest.clearAllMocks();
    useStreakStore.getState().resetStreak();
    useAuthStore.setState({
      user: { uid: 'u1', email: 'test@example.com', displayName: 'Test', photoURL: null },
      initialized: true,
      onboardingDone: true,
    });

    (doc as jest.Mock).mockImplementation((...args: unknown[]) => {
      const pathParts = args.filter((p): p is string => typeof p === 'string');
      return pathParts.length > 0 ? pathParts.join('/') : 'users/u1/transactions/tx_new';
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

  test('computes balance deltas correctly and defaults missing account to bank', () => {
    expect(normalizeAccount(undefined)).toBe('bank');
    expect(normalizeAccount('cash')).toBe('cash');

    expect(computeTransactionBalanceDelta('expense', undefined, 5000)).toEqual({
      bank: -5000,
      cash: 0,
    });
    expect(computeTransactionBalanceDelta('expense', 'cash', 2000)).toEqual({
      bank: 0,
      cash: -2000,
    });
    expect(computeTransactionBalanceDelta('income', 'bank', 10000)).toEqual({
      bank: 10000,
      cash: 0,
    });
    expect(computeTransactionBalanceDelta('transfer', 'bank', 200000)).toEqual({
      bank: -200000,
      cash: 200000,
    });
    expect(computeTransactionBalanceDelta('transfer', 'cash', 50000)).toEqual({
      bank: 50000,
      cash: -50000,
    });
  });

  test('Done-when flow: Bank 10000, Cash 0 -> move 2000 to cash -> spend 20 cash -> delete -> undo', async () => {
    const balancesSetAt = makeFakeTimestamp(1_000_000);
    jest.spyOn(Timestamp, 'now').mockReturnValue(makeFakeTimestamp(1_005_000));

    let bank = 1_000_000;
    let cash = 0;
    let spent = 0;

    const applyBatchToState = (batch: RecordedBatch) => {
      for (const s of batch.sets) {
        if (s.ref === 'users/u1' && s.data.balances) {
          const b = s.data.balances as { bank?: { __inc: number }; cash?: { __inc: number } };
          if (b.bank) bank += b.bank.__inc;
          if (b.cash) cash += b.cash.__inc;
        }
        if (s.ref.startsWith('users/u1/summaries/')) {
          const sum = s.data as { totalSpent?: { __inc: number } };
          if (sum.totalSpent) spent += sum.totalSpent.__inc;
        }
      }
    };

    const txDate = new Date(2026, 11, 16, 12, 0, 0);

    // 1. Move 2000 from Bank to Cash
    await addTransaction(
      {
        amount: 200_000,
        type: 'transfer',
        account: 'bank',
        categoryId: 'transfer',
        merchant: 'Bank → Cash',
        note: 'ATM',
        date: txDate,
        source: 'manual',
      },
      { balancesSetAt }
    );
    applyBatchToState(batches[0]!);
    expect(bank).toBe(800_000);
    expect(cash).toBe(200_000);
    expect(spent).toBe(0);
    // Transfer must not start a streak
    expect(useStreakStore.getState().snapshot.count).toBe(0);

    // 2. Spend 20 in Cash
    await addTransaction(
      {
        amount: 2_000,
        type: 'expense',
        account: 'cash',
        categoryId: 'food',
        merchant: 'Chai',
        note: '',
        date: txDate,
        source: 'manual',
      },
      { balancesSetAt }
    );
    applyBatchToState(batches[1]!);
    expect(bank).toBe(800_000);
    expect(cash).toBe(198_000);
    expect(spent).toBe(2_000);
    expect(useStreakStore.getState().snapshot.count).toBe(1);

    const cashExpenseTx: ExpenseTransaction = {
      id: 'tx_cash_20',
      amount: 2_000,
      type: 'expense',
      account: 'cash',
      categoryId: 'food',
      merchant: 'Chai',
      note: '',
      date: makeFakeTimestamp(txDate.getTime()),
      source: 'manual',
      createdAt: makeFakeTimestamp(1_005_000),
      updatedAt: makeFakeTimestamp(1_005_000),
      hasPendingWrites: false,
    };

    // 3. Delete the 20 cash spend
    await deleteTransaction(cashExpenseTx, { balancesSetAt });
    applyBatchToState(batches[2]!);
    expect(bank).toBe(800_000);
    expect(cash).toBe(200_000);
    expect(spent).toBe(0);

    // 4. Undo delete
    await restoreTransaction(cashExpenseTx, { balancesSetAt });
    applyBatchToState(batches[3]!);
    expect(bank).toBe(800_000);
    expect(cash).toBe(198_000);
    expect(spent).toBe(2_000);
  });

  test('entries created before balancesSetAt never change balances on edit, delete, or undo', async () => {
    const balancesSetAt = makeFakeTimestamp(2_000_000);
    const oldCreatedAt = makeFakeTimestamp(1_000_000);

    expect(shouldAffectBalances(oldCreatedAt, balancesSetAt)).toBe(false);
    expect(shouldAffectBalances(makeFakeTimestamp(2_000_000), balancesSetAt)).toBe(true);
    expect(shouldAffectBalances(oldCreatedAt, null)).toBe(false);

    const oldTx: ExpenseTransaction = {
      id: 'tx_old',
      amount: 50_000,
      type: 'expense',
      account: 'bank',
      categoryId: 'food',
      merchant: 'Old Lunch',
      note: '',
      date: makeFakeTimestamp(1_000_000),
      source: 'manual',
      createdAt: oldCreatedAt,
      updatedAt: oldCreatedAt,
      hasPendingWrites: false,
    };

    await updateTransaction(
      oldTx,
      {
        amount: 75_000,
        type: 'expense',
        account: 'cash',
        categoryId: 'food',
        merchant: 'Old Lunch',
        note: '',
        date: new Date(1_000_000),
        source: 'manual',
      },
      { balancesSetAt }
    );
    await deleteTransaction(oldTx, { balancesSetAt });
    await restoreTransaction(oldTx, { balancesSetAt });

    for (const batch of batches) {
      const touchedUser = batch.sets.some((s) => s.ref === 'users/u1');
      expect(touchedUser).toBe(false);
    }
  });

  test('updateTransaction adjusts balance delta cleanly when switching account or type', async () => {
    const balancesSetAt = makeFakeTimestamp(1_000_000);
    const createdAt = makeFakeTimestamp(1_500_000);

    const existing: ExpenseTransaction = {
      id: 'tx_edit',
      amount: 10_000,
      type: 'expense',
      account: 'bank',
      categoryId: 'food',
      merchant: 'Snack',
      note: '',
      date: makeFakeTimestamp(1_500_000),
      source: 'manual',
      createdAt,
      updatedAt: createdAt,
      hasPendingWrites: false,
    };

    // Change from 100 bank expense to 100 cash expense -> bank +100, cash -100
    await updateTransaction(
      existing,
      {
        amount: 10_000,
        type: 'expense',
        account: 'cash',
        categoryId: 'food',
        merchant: 'Snack',
        note: '',
        date: new Date(1_500_000),
        source: 'manual',
      },
      { balancesSetAt }
    );

    const userSet = batches[0]!.sets.find((s) => s.ref === 'users/u1');
    expect(userSet?.data.balances).toEqual({
      bank: { __inc: 10_000 },
      cash: { __inc: -10_000 },
    });
  });

  test('legacy transaction docs missing account map to bank and transfers are excluded from activity/insights', () => {
    const legacySnap = {
      id: 'legacy_1',
      metadata: { hasPendingWrites: false },
      data: () => ({
        amount: 15_000,
        type: 'expense',
        categoryId: 'food',
        merchant: 'Legacy Cafe',
        note: '',
        date: makeFakeTimestamp(new Date(2026, 11, 10, 12).getTime()),
        source: 'manual',
      }),
    };

    const mapped = mapTransactionDoc(legacySnap as never);
    expect(mapped.account).toBe('bank');

    const transferTx: ExpenseTransaction = {
      id: 'tr_1',
      amount: 200_000,
      type: 'transfer',
      account: 'bank',
      categoryId: 'transfer',
      merchant: 'Bank → Cash',
      note: '',
      date: makeFakeTimestamp(new Date(2026, 11, 10, 14).getTime()),
      source: 'manual',
      createdAt: makeFakeTimestamp(new Date(2026, 11, 10, 14).getTime()),
      updatedAt: makeFakeTimestamp(new Date(2026, 11, 10, 14).getTime()),
      hasPendingWrites: false,
    };

    const feed = buildActivityFeed(
      [mapped, transferTx],
      new Map(CATEGORIES.map((c) => [c.id, c])),
      '',
      new Date(2026, 11, 10)
    );
    const header = feed.items.find((i) => i.kind === 'header');
    expect(header?.kind === 'header' ? header.totalExpenseMinor : -1).toBe(15_000);
    expect(header?.kind === 'header' ? header.totalIncomeMinor : -1).toBe(0);

    const series = buildDailySpendSeries('2026-12', [mapped, transferTx], INR);
    expect(series[9]?.amountMajor).toBe(150);

    expect(detectMoneyLeaks([transferTx, transferTx, transferTx], INR).hasLeaks).toBe(false);
    expect(analyzeMoodPatterns([transferTx, transferTx, transferTx]).loggedWithMoodCount).toBe(0);
    expect(detectRecurringCharges([transferTx, transferTx])).toEqual([]);
  });
});
