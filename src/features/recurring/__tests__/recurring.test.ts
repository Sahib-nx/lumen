import { Timestamp, doc, increment, setDoc, writeBatch } from '@react-native-firebase/firestore';
import { scheduleNotificationAsync } from 'expo-notifications';

import { useAuthStore } from '@/features/auth/authStore';
import { useStreakStore } from '@/features/home/streak';
import {
  markRecurringPaid,
  skipRecurringOccurrence,
} from '@/features/recurring/api';
import {
  advanceDueDate,
  buildRecurringTransactionId,
  computeSafeToSpendMetrics,
  computeUnpaidBillsBeforeMonthEnd,
  isRecurringDue,
} from '@/features/recurring/recurringMath';
import { syncRecurringBillReminder } from '@/lib/notifications/dailyPulse';
import { getDayKey, getRemainingDaysInMonth } from '@/lib/utils/date';
import type { CurrencyMeta, RecurringItem } from '@/types/finance';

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

function makeFakeTs(date: Date): Timestamp {
  return {
    toDate: () => date,
    toMillis: () => date.getTime(),
  } as unknown as Timestamp;
}

function makeRecurring(overrides: Partial<RecurringItem> & { dueDate: Date }): RecurringItem {
  return {
    id: overrides.id ?? 'rec_rent',
    name: overrides.name ?? 'Rent',
    amount: overrides.amount ?? 1_000_000,
    type: overrides.type ?? 'expense',
    categoryId: overrides.categoryId ?? 'bills',
    account: overrides.account ?? 'bank',
    frequency: overrides.frequency ?? 'monthly',
    nextDueDate: makeFakeTs(overrides.dueDate),
    active: overrides.active ?? true,
    hasPendingWrites: false,
  };
}

describe('Phase 10 recurring bills and income', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useStreakStore.getState().resetStreak();
    useAuthStore.setState({
      user: { uid: 'u1', email: 'test@example.com', displayName: 'Test', photoURL: null },
      initialized: true,
      onboardingDone: true,
    });
  });

  test('advanceDueDate handles months without 29th-31st and leap years cleanly', () => {
    // Jan 31 -> Feb 28 (non-leap 2026)
    expect(getDayKey(advanceDueDate(new Date(2026, 0, 31, 12), 'monthly'))).toBe('2026-02-28');
    // Jan 31 -> Feb 29 (leap 2024)
    expect(getDayKey(advanceDueDate(new Date(2024, 0, 31, 12), 'monthly'))).toBe('2024-02-29');
    // Mar 31 -> Apr 30
    expect(getDayKey(advanceDueDate(new Date(2026, 2, 31, 12), 'monthly'))).toBe('2026-04-30');
    // Dec 31 -> Jan 31 next year
    expect(getDayKey(advanceDueDate(new Date(2026, 11, 31, 12), 'monthly'))).toBe('2027-01-31');
    // Weekly +7 days
    expect(getDayKey(advanceDueDate(new Date(2026, 11, 16, 12), 'weekly'))).toBe('2026-12-23');
    // Yearly leap Feb 29 -> Feb 28
    expect(getDayKey(advanceDueDate(new Date(2024, 1, 29, 12), 'yearly'))).toBe('2025-02-28');
  });

  test('Done-when: adding rent lowers safe to spend, and paying it does not subtract it twice', () => {
    const now = new Date(2026, 11, 16, 10, 0, 0); // Dec 16 -> 16 days left incl. today
    const daysLeft = getRemainingDaysInMonth(now);
    expect(daysLeft).toBe(16);

    const budgetMinor = 3_200_000; // ₹32,000
    let spentMinor = 0;

    // 1. Before adding rent
    const beforeRent = computeSafeToSpendMetrics({
      budgetMinor,
      spentMinor,
      unpaidBillsMinor: 0,
      daysLeft,
      minorMultiplier: 100,
    });
    expect(beforeRent.safeDailyMajor).toBe(2000);

    // 2. Add Rent = ₹16,000 due Dec 16
    const rent = makeRecurring({
      id: 'rent_1',
      name: 'House Rent',
      amount: 1_600_000,
      dueDate: new Date(2026, 11, 16, 12),
    });
    expect(isRecurringDue(rent, now)).toBe(true);

    const unpaidBeforePay = computeUnpaidBillsBeforeMonthEnd([rent], now);
    expect(unpaidBeforePay).toBe(1_600_000);

    const withRent = computeSafeToSpendMetrics({
      budgetMinor,
      spentMinor,
      unpaidBillsMinor: unpaidBeforePay,
      daysLeft,
      minorMultiplier: 100,
    });
    expect(withRent.safeDailyMajor).toBe(1000);

    // 3. Pay Rent -> writes deterministic tx ID rent_1_2026-12-16, moves nextDueDate to 2027-01-16
    const recordedSets: { ref: string; data: Record<string, unknown> }[] = [];
    (doc as jest.Mock).mockImplementation((...args: unknown[]) =>
      args.filter((a): a is string => typeof a === 'string').join('/')
    );
    (increment as jest.Mock).mockImplementation((n: number) => ({ __inc: n }));
    (writeBatch as jest.Mock).mockReturnValue({
      set: (ref: unknown, data: Record<string, unknown>) => {
        recordedSets.push({ ref: String(ref), data });
      },
      commit: jest.fn(async () => undefined),
    });

    const balancesSetAt = makeFakeTs(new Date(2026, 11, 1, 12));
    jest.spyOn(Timestamp, 'now').mockReturnValue(makeFakeTs(now));

    const ok = markRecurringPaid(rent, 'INR', { balancesSetAt });
    expect(ok).toBe(true);

    // Prevent duplicate payment for the same occurrence
    expect(markRecurringPaid(rent, 'INR', { balancesSetAt })).toBe(false);

    const txWrite = recordedSets.find((s) => s.ref === 'users/u1/transactions/rent_1_2026-12-16');
    expect(txWrite).toBeDefined();
    expect(txWrite?.data.amount).toBe(1_600_000);
    expect(txWrite?.data.account).toBe('bank');

    const recurringWrite = recordedSets.find((s) => s.ref === 'users/u1/recurring/rent_1');
    const rawNextDue = recurringWrite?.data.nextDueDate;
    const nextDue =
      rawNextDue instanceof Date
        ? rawNextDue
        : (rawNextDue as Timestamp).toDate();
    expect(getDayKey(nextDue)).toBe('2027-01-16');

    const balanceWrite = recordedSets.find((s) => s.ref === 'users/u1');
    expect(balanceWrite?.data.balances).toEqual({ bank: { __inc: -1_600_000 } });

    // Recompute safe-to-spend after paying: spent went up by ₹16,000, unpaid dropped to 0
    spentMinor += 1_600_000;
    const paidRent: RecurringItem = { ...rent, nextDueDate: makeFakeTs(nextDue) };
    const unpaidAfterPay = computeUnpaidBillsBeforeMonthEnd([paidRent], now);
    expect(unpaidAfterPay).toBe(0);

    const afterPay = computeSafeToSpendMetrics({
      budgetMinor,
      spentMinor,
      unpaidBillsMinor: unpaidAfterPay,
      daysLeft,
      minorMultiplier: 100,
    });
    expect(afterPay.safeDailyMajor).toBe(1000);
  });

  test('safe to spend clamps at 0 and flags warning when bills exceed remaining budget', () => {
    const metrics = computeSafeToSpendMetrics({
      budgetMinor: 500_000,
      spentMinor: 200_000,
      unpaidBillsMinor: 450_000,
      daysLeft: 10,
      minorMultiplier: 100,
    });
    expect(metrics.safeDailyMajor).toBe(0);
    expect(metrics.safeTotalMinor).toBe(0);
    expect(metrics.billsExceedRemaining).toBe(true);
    expect(metrics.shortfallMinor).toBe(150_000);
  });

  test('skipRecurringOccurrence advances nextDueDate without creating a transaction', () => {
    (doc as jest.Mock).mockImplementation((...args: unknown[]) =>
      args.filter((a): a is string => typeof a === 'string').join('/')
    );
    const item = makeRecurring({
      id: 'rec_gym',
      name: 'Gym',
      amount: 150_000,
      dueDate: new Date(2026, 11, 16, 12),
    });

    skipRecurringOccurrence(item, 'INR');

    expect(writeBatch).not.toHaveBeenCalled();
    expect(setDoc).toHaveBeenCalledWith(
      'users/u1/recurring/rec_gym',
      expect.objectContaining({
        nextDueDate: expect.anything(),
      }),
      { merge: true }
    );
    expect(buildRecurringTransactionId('rec_gym', new Date(2026, 11, 16))).toBe(
      'rec_gym_2026-12-16'
    );
  });

  test('schedules local reminder 1 day before active expense bills only', async () => {
    const futureBill = makeRecurring({
      id: 'bill_net',
      name: 'Fiber',
      amount: 99_900,
      dueDate: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000),
    });

    await syncRecurringBillReminder(futureBill, INR);
    expect(scheduleNotificationAsync).toHaveBeenCalledTimes(1);

    (scheduleNotificationAsync as jest.Mock).mockClear();
    const salary = makeRecurring({
      id: 'inc_sal',
      name: 'Salary',
      type: 'income',
      amount: 5_000_000,
      dueDate: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000),
    });
    await syncRecurringBillReminder(salary, INR);
    expect(scheduleNotificationAsync).not.toHaveBeenCalled();
  });
});
