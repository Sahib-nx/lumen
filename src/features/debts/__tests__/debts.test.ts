import { Timestamp, doc, increment, writeBatch } from '@react-native-firebase/firestore';

import { useAuthStore } from '@/features/auth/authStore';
import {
  addDebt,
  addDebtPayment,
  deleteDebt,
  restoreDebt,
  updateDebt,
} from '@/features/debts/api';
import {
  buildUdhaarReminderMessage,
  computeUdhaarTotals,
  getDebtPendingMinor,
  groupDebtsByPerson,
} from '@/features/debts/debtMath';
import type { CurrencyMeta, DebtEntry } from '@/types/finance';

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

interface RecordedBatch {
  sets: { ref: string; data: Record<string, unknown>; opts?: unknown }[];
  deletes: string[];
}

function makeFakeTs(ms: number): Timestamp {
  return {
    toDate: () => new Date(ms),
    toMillis: () => ms,
  } as unknown as Timestamp;
}

describe('Phase 12 Udhaar book', () => {
  const batches: RecordedBatch[] = [];

  beforeEach(() => {
    batches.length = 0;
    jest.clearAllMocks();
    useAuthStore.setState({
      user: { uid: 'u1', email: 'test@example.com', displayName: 'Test', photoURL: null },
      initialized: true,
      onboardingDone: true,
    });

    (doc as jest.Mock).mockImplementation((...args: unknown[]) => {
      const parts = args.filter((p): p is string => typeof p === 'string');
      return parts.length > 0 ? parts.join('/') : 'users/u1/debts/d_new';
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

  test('Done-when: lend 500 cash, receive 200 back -> 300 pending, correct cash, spending unchanged', () => {
    const balancesSetAt = makeFakeTs(1_000_000);
    jest.spyOn(Timestamp, 'now').mockReturnValue(makeFakeTs(1_500_000));

    let cash = 200_000; // ₹2,000
    let bank = 500_000;
    let summaryTouched = false;

    const applyBatch = (b: RecordedBatch) => {
      for (const s of b.sets) {
        if (s.ref === 'users/u1' && s.data.balances) {
          const patch = s.data.balances as { bank?: { __inc: number }; cash?: { __inc: number } };
          if (patch.bank) bank += patch.bank.__inc;
          if (patch.cash) cash += patch.cash.__inc;
        }
        if (s.ref.includes('/summaries/') || s.ref.includes('/transactions/')) {
          summaryTouched = true;
        }
      }
    };

    // 1. Lend ₹500 (50_000 paise) cash to Aman
    addDebt(
      {
        person: 'Aman',
        amount: 50_000,
        direction: 'theyOwe',
        account: 'cash',
        date: new Date(2026, 11, 16, 12),
        note: 'Lunch',
      },
      { balancesSetAt }
    );
    applyBatch(batches[0]!);
    expect(cash).toBe(150_000);
    expect(bank).toBe(500_000);
    expect(summaryTouched).toBe(false);

    const lentDebt: DebtEntry = {
      id: 'd1',
      person: 'Aman',
      amount: 50_000,
      direction: 'theyOwe',
      account: 'cash',
      date: makeFakeTs(new Date(2026, 11, 16, 12).getTime()),
      note: 'Lunch',
      payments: [],
      skipBalanceChange: false,
      createdAt: makeFakeTs(1_500_000),
      hasPendingWrites: false,
    };

    // 2. Receive ₹200 (20_000 paise) back in cash
    addDebtPayment(
      lentDebt,
      {
        amount: 20_000,
        account: 'cash',
        date: new Date(2026, 11, 16, 15),
        note: 'Part payment',
      },
      { balancesSetAt }
    );
    applyBatch(batches[1]!);
    expect(cash).toBe(170_000); // ₹1,700
    expect(summaryTouched).toBe(false);

    const updatedDebt: DebtEntry = {
      ...lentDebt,
      payments: [
        {
          id: 'p1',
          amount: 20_000,
          account: 'cash',
          date: makeFakeTs(new Date(2026, 11, 16, 15).getTime()),
          note: 'Part payment',
          skipBalanceChange: false,
          createdAt: makeFakeTs(1_500_000),
        },
      ],
    };

    expect(getDebtPendingMinor(updatedDebt)).toBe(30_000); // ₹300 pending
    const totals = computeUdhaarTotals([updatedDebt]);
    expect(totals.youWillGetMinor).toBe(30_000);
    expect(totals.youOweMinor).toBe(0);

    // 3. Delete reverses net balance effect (-30_000 -> +30_000 back to 200_000)
    deleteDebt(updatedDebt, { balancesSetAt });
    applyBatch(batches[2]!);
    expect(cash).toBe(200_000);

    // 4. Undo restores entry and re-applies net -30_000 -> 170_000
    restoreDebt(updatedDebt, { balancesSetAt });
    applyBatch(batches[3]!);
    expect(cash).toBe(170_000);
  });

  test('old debt (do not change balance) never mutates balances on add, edit, or delete', () => {
    const balancesSetAt = makeFakeTs(1_000_000);
    jest.spyOn(Timestamp, 'now').mockReturnValue(makeFakeTs(1_500_000));

    addDebt(
      {
        person: 'Priya',
        amount: 100_000,
        direction: 'iOwe',
        account: 'bank',
        date: new Date(2026, 10, 1, 12),
        note: 'Old loan',
        skipBalanceChange: true,
      },
      { balancesSetAt }
    );

    const oldDebt: DebtEntry = {
      id: 'd_old',
      person: 'Priya',
      amount: 100_000,
      direction: 'iOwe',
      account: 'bank',
      date: makeFakeTs(new Date(2026, 10, 1, 12).getTime()),
      note: 'Old loan',
      payments: [],
      skipBalanceChange: true,
      createdAt: makeFakeTs(1_500_000),
      hasPendingWrites: false,
    };

    updateDebt(
      oldDebt,
      {
        person: 'Priya',
        amount: 120_000,
        direction: 'iOwe',
        account: 'bank',
        date: new Date(2026, 10, 1, 12),
        note: 'Old loan updated',
        skipBalanceChange: true,
      },
      { balancesSetAt }
    );
    deleteDebt(oldDebt, { balancesSetAt });

    for (const batch of batches) {
      expect(batch.sets.some((s) => s.ref === 'users/u1')).toBe(false);
    }
  });

  test('updateDebt adjusts balances cleanly when changing amount or account', () => {
    const balancesSetAt = makeFakeTs(1_000_000);
    const createdAt = makeFakeTs(1_500_000);

    const existing: DebtEntry = {
      id: 'd_edit',
      person: 'Ravi',
      amount: 40_000,
      direction: 'theyOwe',
      account: 'cash',
      date: createdAt,
      note: '',
      payments: [],
      skipBalanceChange: false,
      createdAt,
      hasPendingWrites: false,
    };

    // Change from lent 400 cash -> lent 600 bank: cash +400, bank -600
    updateDebt(
      existing,
      {
        person: 'Ravi',
        amount: 60_000,
        direction: 'theyOwe',
        account: 'bank',
        date: new Date(1_500_000),
        note: '',
        skipBalanceChange: false,
      },
      { balancesSetAt }
    );

    const userSet = batches[0]!.sets.find((s) => s.ref === 'users/u1');
    expect(userSet?.data.balances).toEqual({
      bank: { __inc: -60_000 },
      cash: { __inc: 40_000 },
    });
  });

  test('groups by person case-insensitively and builds polite WhatsApp reminder text', () => {
    const d1: DebtEntry = {
      id: 'd1',
      person: 'Aman',
      amount: 50_000,
      direction: 'theyOwe',
      account: 'cash',
      date: makeFakeTs(1_000_000),
      note: '',
      payments: [
        { id: 'p1', amount: 20_000, account: 'cash', date: makeFakeTs(1_100_000), note: '' },
      ],
      createdAt: makeFakeTs(1_000_000),
      hasPendingWrites: false,
    };
    const d2: DebtEntry = {
      id: 'd2',
      person: 'aman',
      amount: 10_000,
      direction: 'iOwe',
      account: 'bank',
      date: makeFakeTs(1_200_000),
      note: '',
      payments: [],
      createdAt: makeFakeTs(1_200_000),
      hasPendingWrites: false,
    };

    const groups = groupDebtsByPerson([d1, d2]);
    expect(groups).toHaveLength(1);
    expect(groups[0]?.theyOwePendingMinor).toBe(30_000);
    expect(groups[0]?.iOwePendingMinor).toBe(10_000);
    expect(groups[0]?.netPendingMinor).toBe(20_000);

    const msg = buildUdhaarReminderMessage('Aman', 30_000, INR);
    expect(msg).toContain('Aman');
    expect(msg).toContain('₹300');
  });
});
