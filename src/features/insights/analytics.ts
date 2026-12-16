import {
  formatCurrencyAmount,
  getMonthBounds,
  normalizeMerchantKey,
} from '@/lib/utils/date';
import type {
  Budget,
  Category,
  CurrencyMeta,
  ExpenseTransaction,
  MonthlySummary,
} from '@/types/finance';
import type {
  CategorySliceItem,
  ForecastCategoryWarning,
  MoneyLeakReport,
  MonthComparisonStats,
  MonthEndForecast,
} from './analyticsTypes';

export function buildCategorySlices(
  summary: MonthlySummary,
  categories: readonly Category[]
): CategorySliceItem[] {
  const entries = Object.entries(summary.byCategory)
    .filter(([, value]) => value > 0)
    .sort((a, b) => b[1] - a[1]);

  const total = entries.reduce((acc, [, val]) => acc + val, 0);
  if (total <= 0) {
    return [];
  }

  return entries.map(([categoryId, amountMinor]) => {
    const category = categories.find((c) => c.id === categoryId);
    return {
      categoryId,
      label: category?.name ?? categoryId,
      emoji: category?.emoji ?? '📦',
      color: category?.color ?? '#476A6F',
      amountMinor,
      sharePercent: Math.round((amountMinor / total) * 100),
    };
  });
}

export function computeMonthComparison(
  currentSummary: MonthlySummary,
  prevSummary: MonthlySummary
): MonthComparisonStats {
  const deltaMinor = currentSummary.totalSpent - prevSummary.totalSpent;
  const deltaPercent =
    prevSummary.totalSpent > 0
      ? Math.round((deltaMinor / prevSummary.totalSpent) * 100)
      : null;

  return {
    currentSpentMinor: currentSummary.totalSpent,
    previousSpentMinor: prevSummary.totalSpent,
    deltaMinor,
    deltaPercent,
  };
}

function getMonthProgress(monthKey: string, now: Date): { elapsedDays: number; totalDays: number } {
  const { start } = getMonthBounds(monthKey);
  const totalDays = new Date(start.getFullYear(), start.getMonth() + 1, 0).getDate();
  const isCurrentMonth =
    start.getFullYear() === now.getFullYear() && start.getMonth() === now.getMonth();

  if (!isCurrentMonth) {
    return { elapsedDays: totalDays, totalDays };
  }
  return { elapsedDays: Math.max(1, now.getDate()), totalDays };
}

export function computeMonthEndForecast(params: {
  monthKey: string;
  summary: MonthlySummary;
  budgets: readonly Budget[];
  categories: readonly Category[];
  currency: CurrencyMeta;
  defaultMonthlyBudgetMinor: number;
  now?: Date;
}): MonthEndForecast {
  const now = params.now ?? new Date();
  const { elapsedDays, totalDays } = getMonthProgress(params.monthKey, now);
  const paceMultiplier = totalDays / elapsedDays;
  const projectedSpendMinor = Math.round(params.summary.totalSpent * paceMultiplier);

  const categoryBudgetSum = params.budgets.reduce((sum, b) => sum + b.limit, 0);
  const budgetMinor = categoryBudgetSum > 0 ? categoryBudgetSum : params.defaultMonthlyBudgetMinor;
  const projectedDeltaMinor = budgetMinor > 0 ? projectedSpendMinor - budgetMinor : 0;
  const isOverBudget = budgetMinor > 0 && projectedDeltaMinor > 0;
  const weeksRemaining = Math.max(1, Math.ceil((totalDays - elapsedDays + 1) / 7));

  let categoryWarning: ForecastCategoryWarning | null = null;
  for (const budget of params.budgets) {
    const spent = params.summary.byCategory[budget.categoryId] ?? 0;
    const projectedCat = Math.round(spent * paceMultiplier);
    const overMinor = projectedCat - budget.limit;
    if (overMinor > 0 && (!categoryWarning || overMinor > categoryWarning.projectedOverMinor)) {
      const catName =
        params.categories.find((c) => c.id === budget.categoryId)?.name ?? budget.categoryId;
      categoryWarning = {
        categoryId: budget.categoryId,
        categoryName: catName,
        projectedOverMinor: overMinor,
        weeklyTrimMinor: Math.max(params.currency.minorMultiplier * 50, Math.round(overMinor / weeksRemaining)),
      };
    }
  }

  if (params.summary.totalSpent <= 0) {
    return {
      projectedSpendMinor: 0,
      budgetMinor,
      projectedDeltaMinor: 0,
      isOverBudget: false,
      observation: 'No expenses logged yet for this month to project a trend.',
      whyItMatters: 'Once a few days of spending are recorded, Luma estimates your month-end landing.',
      action: 'Log daily expenses as they happen so forecasts reflect true pace.',
      categoryWarning: null,
    };
  }

  const fmt = (minor: number) =>
    formatCurrencyAmount(minor, params.currency.symbol, params.currency.minorMultiplier);

  if (categoryWarning) {
    return {
      projectedSpendMinor,
      budgetMinor,
      projectedDeltaMinor,
      isOverBudget: true,
      observation: `At this pace you'll overspend ${categoryWarning.categoryName} by ${fmt(categoryWarning.projectedOverMinor)} this month.`,
      whyItMatters: `Projected total spend is ${fmt(projectedSpendMinor)}${budgetMinor > 0 ? ` against a ${fmt(budgetMinor)} plan` : ''}.`,
      action: `Cutting ${fmt(categoryWarning.weeklyTrimMinor)} a week in ${categoryWarning.categoryName} keeps you within budget.`,
      categoryWarning,
    };
  }

  if (isOverBudget) {
    const weeklyCut = Math.max(params.currency.minorMultiplier * 50, Math.round(projectedDeltaMinor / weeksRemaining));
    return {
      projectedSpendMinor,
      budgetMinor,
      projectedDeltaMinor,
      isOverBudget: true,
      observation: `Projected month-end spend is ${fmt(projectedSpendMinor)}, about ${fmt(projectedDeltaMinor)} above budget.`,
      whyItMatters: 'Mid-month daily pace determines whether your savings target holds.',
      action: `Trim discretionary spending by ${fmt(weeklyCut)} per week to finish on target.`,
      categoryWarning: null,
    };
  }

  return {
    projectedSpendMinor,
    budgetMinor,
    projectedDeltaMinor,
    isOverBudget: false,
    observation: `Current pace projects ${fmt(projectedSpendMinor)} spent by month end${budgetMinor > 0 ? ` (${fmt(Math.abs(projectedDeltaMinor))} under budget)` : ''}.`,
    whyItMatters: 'Steady pacing protects your monthly savings goal without sharp late-month cuts.',
    action: 'Keep your daily safe-spend ceiling intact through the remaining days.',
    categoryWarning: null,
  };
}

export function detectMoneyLeaks(
  transactions: readonly ExpenseTransaction[],
  currency: CurrencyMeta
): MoneyLeakReport {
  const expenses = transactions.filter((tx) => tx.type === 'expense');
  const smallCapMinor = currency.minorMultiplier * 500;
  const smallFrequent = new Map<string, { label: string; count: number; totalMinor: number }>();

  for (const tx of expenses) {
    if (tx.amount > 0 && tx.amount <= smallCapMinor) {
      const key = normalizeMerchantKey(tx.merchant || tx.categoryId);
      if (!key) continue;
      const existing = smallFrequent.get(key) ?? {
        label: tx.merchant.trim() || tx.categoryId,
        count: 0,
        totalMinor: 0,
      };
      existing.count += 1;
      existing.totalMinor += tx.amount;
      smallFrequent.set(key, existing);
    }
  }

  const repeatedLeaks = Array.from(smallFrequent.values())
    .filter((item) => item.count >= 3)
    .sort((a, b) => b.totalMinor - a.totalMinor);

  if (repeatedLeaks.length === 0) {
    return {
      hasLeaks: false,
      totalLeakMinor: 0,
      merchantCount: 0,
      observation: 'No repeated micro-spend leaks detected in this period.',
      whyItMatters: 'Small impulse orders under 500 often add up faster than planned bills.',
      action: 'Keep batching small errands into fewer intentional trips.',
    };
  }

  const totalLeakMinor = repeatedLeaks.reduce((sum, item) => sum + item.totalMinor, 0);
  const top = repeatedLeaks[0]!;
  const fmt = (minor: number) =>
    formatCurrencyAmount(minor, currency.symbol, currency.minorMultiplier);

  return {
    hasLeaks: true,
    totalLeakMinor,
    merchantCount: repeatedLeaks.length,
    observation: `${top.count} small orders at ${top.label} totaled ${fmt(top.totalMinor)} (all leaks: ${fmt(totalLeakMinor)}).`,
    whyItMatters: 'Frequent low-ticket checkouts bypass conscious budgeting until month-end.',
    action: `Set a weekly treat cap at ${top.label} to reclaim ~${fmt(Math.round(top.totalMinor * 0.4))} each cycle.`,
  };
}
