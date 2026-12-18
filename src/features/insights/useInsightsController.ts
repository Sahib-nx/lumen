import { useCallback, useMemo, useState } from 'react';

import { useBudgets } from '@/features/budgets/api';
import { useCategories } from '@/features/categories/api';
import {
  buildCategorySlices,
  computeMonthComparison,
  computeMonthEndForecast,
  detectMoneyLeaks,
} from '@/features/insights/analytics';
import {
  analyzeMoodPatterns,
  buildDailySpendSeries,
} from '@/features/insights/futureAndMoodAnalytics';
import { detectRecurringCharges } from '@/features/insights/subscriptionRadar';
import {
  buildLocalWeeklySummary,
  generateWeeklyAiSummary,
  getCachedWeeklySummary,
  getIsoWeekKey,
} from '@/features/insights/weeklyAiSummary';
import { useProfile } from '@/features/profile/api';
import { useSummary, useTransactions } from '@/features/transactions/api';
import { mapToAiServiceError, useGeminiKeyStore } from '@/lib/ai';
import {
  formatCurrencyAmount,
  getMonthBounds,
  getMonthKey,
  shiftMonthKey,
} from '@/lib/utils/date';
import { CURRENCY_MAP } from '@/types/finance';

const NINETY_DAYS_MS = 90 * 24 * 60 * 60 * 1000;

export function useInsightsController() {
  const hasGeminiKey = useGeminiKeyStore((s) => s.hasKey && s.privacyAck);
  const currentCalendarMonth = useMemo(() => getMonthKey(), []);
  const [selectedMonth, setSelectedMonth] = useState(currentCalendarMonth);
  const prevMonth = useMemo(() => shiftMonthKey(selectedMonth, -1), [selectedMonth]);

  const { profile } = useProfile();
  const { categories } = useCategories();
  const { budgets } = useBudgets(selectedMonth);
  const { summary: currentSummary } = useSummary(selectedMonth);
  const { summary: prevSummary } = useSummary(prevMonth);

  const bounds = useMemo(() => getMonthBounds(selectedMonth), [selectedMonth]);
  const lookbackStart = useMemo(
    () => new Date(bounds.end.getTime() - NINETY_DAYS_MS),
    [bounds.end]
  );

  const { transactions: windowTxs } = useTransactions({
    month: selectedMonth,
    startDate: lookbackStart,
    endDate: bounds.end,
    pageSize: 120,
  });

  const monthTxs = useMemo(
    () =>
      windowTxs.filter((tx) => {
        const d = tx.date.toDate();
        return d >= bounds.start && d < bounds.end;
      }),
    [bounds.end, bounds.start, windowTxs]
  );

  const currency = CURRENCY_MAP[profile?.currency ?? 'INR'];
  const overallBudget = budgets.find((b) => b.categoryId === 'overall');
  const budgetMinor = overallBudget?.limit ?? profile?.monthlyIncome ?? 0;

  const slices = useMemo(
    () => buildCategorySlices(currentSummary, categories),
    [categories, currentSummary]
  );
  const dailySeries = useMemo(
    () => buildDailySpendSeries(selectedMonth, monthTxs, currency),
    [currency, monthTxs, selectedMonth]
  );
  const comparison = useMemo(
    () => computeMonthComparison(currentSummary, prevSummary),
    [currentSummary, prevSummary]
  );
  const forecast = useMemo(
    () =>
      computeMonthEndForecast({
        monthKey: selectedMonth,
        summary: currentSummary,
        budgets,
        categories,
        currency,
        defaultMonthlyBudgetMinor: budgetMinor,
      }),
    [budgetMinor, budgets, categories, currency, currentSummary, selectedMonth]
  );
  const leaks = useMemo(
    () => detectMoneyLeaks(monthTxs, currency),
    [currency, monthTxs]
  );
  const subscriptions = useMemo(() => detectRecurringCharges(windowTxs), [windowTxs]);
  const moodReport = useMemo(() => analyzeMoodPatterns(monthTxs), [monthTxs]);

  const discretionaryMinor = useMemo(
    () =>
      slices
        .filter((s) => s.categoryId !== 'bills' && s.categoryId !== 'health')
        .reduce((acc, s) => acc + s.amountMinor, 0),
    [slices]
  );

  const weekKey = useMemo(() => getIsoWeekKey(), []);
  const [aiWeekly, setAiWeekly] = useState(() => getCachedWeeklySummary(weekKey));
  const [weeklyLoading, setWeeklyLoading] = useState(false);
  const [weeklyError, setWeeklyError] = useState<string | null>(null);

  const weeklySummary = useMemo(() => {
    if (aiWeekly) return aiWeekly;
    const topSlice = slices[0];
    return buildLocalWeeklySummary({
      weekKey,
      monthSpentMinor: currentSummary.totalSpent,
      prevMonthSpentMinor: prevSummary.totalSpent,
      topCategoryName: topSlice?.label ?? 'Spending',
      topCategoryMinor: topSlice?.amountMinor ?? 0,
      currency,
    });
  }, [aiWeekly, currency, currentSummary.totalSpent, prevSummary.totalSpent, slices, weekKey]);

  const handleRefreshWeekly = useCallback(async () => {
    setWeeklyLoading(true);
    setWeeklyError(null);
    try {
      const topCategoriesText = slices
        .slice(0, 4)
        .map(
          (s) =>
            `${s.label}: ${formatCurrencyAmount(s.amountMinor, currency.symbol, currency.minorMultiplier)}`
        )
        .join(', ');
      const next = await generateWeeklyAiSummary({
        monthSpentMinor: currentSummary.totalSpent,
        prevMonthSpentMinor: prevSummary.totalSpent,
        budgetMinor,
        topCategoriesText,
        currency,
        forceRefresh: true,
      });
      setAiWeekly(next);
    } catch (error: unknown) {
      const mapped = mapToAiServiceError(error);
      setWeeklyError(
        mapped.kind === 'offline'
          ? 'Offline — showing your deterministic on-device briefing below.'
          : mapped.message
      );
    } finally {
      setWeeklyLoading(false);
    }
  }, [budgetMinor, currency, currentSummary.totalSpent, prevSummary.totalSpent, slices]);

  return {
    selectedMonth,
    canGoNext: selectedMonth < currentCalendarMonth,
    goPrevMonth: () => setSelectedMonth((m) => shiftMonthKey(m, -1)),
    goNextMonth: () =>
      setSelectedMonth((m) => (m < currentCalendarMonth ? shiftMonthKey(m, 1) : m)),
    currency,
    hasGeminiKey,
    slices,
    dailySeries,
    comparison,
    forecast,
    leaks,
    subscriptions,
    moodReport,
    discretionaryMinor,
    weeklySummary,
    weeklyLoading,
    weeklyError,
    handleRefreshWeekly,
  };
}
