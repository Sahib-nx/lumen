import { computeSafeToSpendMetrics } from '@/features/recurring/recurringMath';
import { formatCurrencyAmount } from '@/lib/utils/date';
import type {
  AccountBalances,
  CurrencyMeta,
  Goal,
  MonthlySummary,
} from '@/types/finance';

export type PurchaseVerdict = 'Comfortable' | 'Tight' | 'Not now';

export interface PurchaseCheckInput {
  itemName: string;
  priceMinor: number;
  budgetMinor: number;
  spentMinor: number;
  unpaidBillsMinor: number;
  daysLeft: number;
  currency: CurrencyMeta;
  balances?: AccountBalances;
  monthlyIncomeMinor: number;
  workHoursPerMonth?: number;
  avgMonthlySavingMinor?: number;
  selectedGoal?: Goal | null;
}

export interface PurchaseCheckResult {
  verdict: PurchaseVerdict;
  reason: string;
  beforeSafeDailyMajor: number;
  afterSafeDailyMajor: number;
  safeDailyDeltaMajor: number;
  beforeLiquidAfterBillsMinor: number | null;
  afterLiquidAfterBillsMinor: number | null;
  workHours: number | null;
  goalDelayDays: number | null;
}

/**
 * Computes average monthly saving (income - spent) from active summary months.
 */
export function computeAverageMonthlySaving(summaries: readonly MonthlySummary[]): number {
  const active = summaries.filter((s) => s.totalIncome > 0 || s.totalSpent > 0);
  if (active.length === 0) {
    return 0;
  }
  const totalSaving = active.reduce((sum, s) => sum + (s.totalIncome - s.totalSpent), 0);
  return Math.round(totalSaving / active.length);
}

/**
 * Pure deterministic affordability evaluator ("Should I buy this?"). No AI used.
 */
export function evaluatePurchaseCheck(input: PurchaseCheckInput): PurchaseCheckResult {
  const priceMinor = Math.max(0, Math.round(input.priceMinor));
  const workHoursLimit =
    input.workHoursPerMonth && input.workHoursPerMonth > 0 ? input.workHoursPerMonth : 160;
  const fmt = (minor: number) =>
    formatCurrencyAmount(minor, input.currency.symbol, input.currency.minorMultiplier);

  const beforeSafe = computeSafeToSpendMetrics({
    budgetMinor: input.budgetMinor,
    spentMinor: input.spentMinor,
    unpaidBillsMinor: input.unpaidBillsMinor,
    daysLeft: input.daysLeft,
    minorMultiplier: input.currency.minorMultiplier,
  });

  const afterSafe = computeSafeToSpendMetrics({
    budgetMinor: input.budgetMinor,
    spentMinor: input.spentMinor + priceMinor,
    unpaidBillsMinor: input.unpaidBillsMinor,
    daysLeft: input.daysLeft,
    minorMultiplier: input.currency.minorMultiplier,
  });

  const hasBalances = Boolean(input.balances);
  const beforeLiquidAfterBillsMinor = input.balances
    ? input.balances.bank + input.balances.cash - input.unpaidBillsMinor
    : null;
  const afterLiquidAfterBillsMinor =
    beforeLiquidAfterBillsMinor !== null ? beforeLiquidAfterBillsMinor - priceMinor : null;

  const hourlyRateMinor =
    input.monthlyIncomeMinor > 0 ? input.monthlyIncomeMinor / workHoursLimit : 0;
  const workHours =
    hourlyRateMinor > 0 && priceMinor > 0
      ? Math.round((priceMinor / hourlyRateMinor) * 10) / 10
      : null;

  const avgSaving = input.avgMonthlySavingMinor ?? 0;
  const goalDelayDays =
    input.selectedGoal && avgSaving > 0 && priceMinor > 0
      ? Math.max(1, Math.ceil((priceMinor / avgSaving) * 30))
      : null;

  let verdict: PurchaseVerdict = 'Comfortable';
  let reason = `Fits within your remaining budget${hasBalances ? ' and Bank + Cash' : ''} after upcoming bills.`;

  if (afterLiquidAfterBillsMinor !== null && afterLiquidAfterBillsMinor < 0) {
    verdict = 'Not now';
    reason = `Bank + Cash after upcoming bills would be short by ${fmt(Math.abs(afterLiquidAfterBillsMinor))}.`;
  } else if (input.budgetMinor > 0 && afterSafe.afterBillsMinor < 0) {
    verdict = 'Not now';
    reason = `Exceeds your remaining budget after upcoming bills by ${fmt(Math.abs(afterSafe.afterBillsMinor))}.`;
  } else if (input.budgetMinor <= 0 && !hasBalances) {
    verdict = 'Tight';
    reason = 'Set a monthly budget or Bank & Cash balances to verify full headroom.';
  } else {
    const budgetHeadroom = input.budgetMinor > 0 ? beforeSafe.afterBillsMinor : null;
    const usesMostBudget =
      budgetHeadroom !== null && budgetHeadroom > 0 && priceMinor > budgetHeadroom * 0.5;
    const thinsLiquid =
      beforeLiquidAfterBillsMinor !== null &&
      afterLiquidAfterBillsMinor !== null &&
      beforeLiquidAfterBillsMinor > 0 &&
      afterLiquidAfterBillsMinor < beforeLiquidAfterBillsMinor * 0.25;
    const cutsDailyInHalf =
      beforeSafe.safeDailyMajor > 0 && afterSafe.safeDailyMajor < beforeSafe.safeDailyMajor * 0.5;

    if (usesMostBudget || thinsLiquid || cutsDailyInHalf) {
      verdict = 'Tight';
      reason = 'Affordable right now, but uses a large share of your safe room after bills.';
    }
  }

  return {
    verdict,
    reason,
    beforeSafeDailyMajor: beforeSafe.safeDailyMajor,
    afterSafeDailyMajor: afterSafe.safeDailyMajor,
    safeDailyDeltaMajor: afterSafe.safeDailyMajor - beforeSafe.safeDailyMajor,
    beforeLiquidAfterBillsMinor,
    afterLiquidAfterBillsMinor,
    workHours,
    goalDelayDays,
  };
}
