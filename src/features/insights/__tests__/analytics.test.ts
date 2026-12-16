import { Timestamp } from '@react-native-firebase/firestore';

import type { Budget, Category, CurrencyMeta, ExpenseTransaction, MonthlySummary } from '@/types/finance';
import {
  computeMonthEndForecast,
  detectMoneyLeaks,
} from '../analytics';
import { detectRecurringCharges } from '../subscriptionRadar';
import {
  analyzeMoodPatterns,
  buildDailySpendSeries,
  computeFutureYouProjection,
} from '../futureAndMoodAnalytics';

const INR: CurrencyMeta = { code: 'INR', name: 'Indian Rupee', symbol: '₹', minorMultiplier: 100 };

const CATEGORIES: Category[] = [
  { id: 'food', name: 'Food', emoji: '🍔', color: '#E07A5F', isDefault: true, sortOrder: 1 },
  { id: 'bills', name: 'Bills', emoji: '⚡', color: '#3D5A80', isDefault: true, sortOrder: 2 },
];

function makeTx(overrides: Partial<ExpenseTransaction> & { dateObj: Date }): ExpenseTransaction {
  const ts = { toDate: () => overrides.dateObj } as unknown as Timestamp;
  return {
    id: overrides.id ?? Math.random().toString(36).slice(2),
    amount: overrides.amount ?? 100_00,
    type: overrides.type ?? 'expense',
    categoryId: overrides.categoryId ?? 'food',
    merchant: overrides.merchant ?? 'Cafe',
    note: overrides.note ?? '',
    date: ts,
    source: overrides.source ?? 'manual',
    mood: overrides.mood,
    createdAt: ts,
    updatedAt: ts,
    hasPendingWrites: false,
  };
}

describe('Phase 5 insights analytics', () => {
  it('computes month-end over-budget category forecast accurately', () => {
    const summary: MonthlySummary = {
      id: '2026-12',
      totalSpent: 4500_00,
      totalIncome: 50000_00,
      byCategory: { food: 4000_00 },
      hasPendingWrites: false,
    };
    const budgets: Budget[] = [
      { id: 'b1', categoryId: 'food', month: '2026-12', limit: 6000_00, hasPendingWrites: false },
    ];
    const forecast = computeMonthEndForecast({
      monthKey: '2026-12',
      summary,
      budgets,
      categories: CATEGORIES,
      currency: INR,
      defaultMonthlyBudgetMinor: 10000_00,
      now: new Date(2026, 11, 15),
    });

    expect(forecast.isOverBudget).toBe(true);
    expect(forecast.categoryWarning?.categoryName).toBe('Food');
    expect(forecast.observation).toContain('Food');
  });

  it('detects repeated micro-spend money leaks', () => {
    const txs = [
      makeTx({ merchant: 'Swiggy', amount: 180_00, dateObj: new Date(2026, 11, 2) }),
      makeTx({ merchant: 'Swiggy', amount: 220_00, dateObj: new Date(2026, 11, 4) }),
      makeTx({ merchant: 'Swiggy', amount: 150_00, dateObj: new Date(2026, 11, 6) }),
    ];
    const report = detectMoneyLeaks(txs, INR);
    expect(report.hasLeaks).toBe(true);
    expect(report.totalLeakMinor).toBe(550_00);
    expect(report.observation).toContain('Swiggy');
  });

  it('detects monthly subscriptions on consistent cadence and amount', () => {
    const txs = [
      makeTx({ merchant: 'Netflix', categoryId: 'bills', amount: 649_00, dateObj: new Date(2026, 10, 5) }),
      makeTx({ merchant: 'Netflix', categoryId: 'bills', amount: 649_00, dateObj: new Date(2026, 11, 5) }),
    ];
    const subs = detectRecurringCharges(txs, new Date(2026, 11, 16));
    expect(subs).toHaveLength(1);
    expect(subs[0]?.cadence).toBe('monthly');
    expect(subs[0]?.merchant).toBe('Netflix');
  });

  it('identifies late-night regret mood patterns', () => {
    const txs = [
      makeTx({ mood: 'regret', dateObj: new Date(2026, 11, 5, 22, 15) }),
      makeTx({ mood: 'impulse', dateObj: new Date(2026, 11, 7, 23, 0) }),
      makeTx({ mood: 'worth', dateObj: new Date(2026, 11, 8, 13, 0) }),
    ];
    const moodReport = analyzeMoodPatterns(txs);
    expect(moodReport.hasEnoughData).toBe(true);
    expect(moodReport.observation).toContain('late-night');
  });

  it('projects Future You 3M/6M/12M savings and daily spend series', () => {
    const proj = computeFutureYouProjection({
      discretionarySpendMinor: 10000_00,
      trimPercent: 20,
      extraMonthlySaveMinor: 2000_00,
      currency: INR,
    });
    expect(proj.monthlyPotentialMinor).toBe(4000_00);
    expect(proj.horizons[2]?.projectedSavedMinor).toBe(48000_00);

    const series = buildDailySpendSeries(
      '2026-12',
      [makeTx({ amount: 500_00, dateObj: new Date(2026, 11, 3) })],
      INR
    );
    expect(series).toHaveLength(31);
    expect(series[2]?.amountMajor).toBe(500);
  });
});
