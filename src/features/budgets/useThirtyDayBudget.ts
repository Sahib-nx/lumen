import { useEffect, useMemo, useState } from 'react';
import { AppState } from 'react-native';

import { useAuthStore } from '@/features/auth/authStore';
import {
  getCachedBudgetCycleStartKey,
  getCachedMonthlyBudgetMinor,
  saveBudgetCycleStartKey,
} from '@/features/profile/api';
import { useTransactionsInRange } from '@/features/transactions/api';
import { getDayKey } from '@/lib/utils/date';
import type { Budget, ExpenseTransaction, UserProfile } from '@/types/finance';

import {
  addDaysToDayKey,
  BUDGET_CYCLE_DAYS,
  computeThirtyDayBudgetMetrics,
  parseDayKey,
  resolveBudgetCycle,
  type ThirtyDayBudgetMetrics,
} from './budgetMath';

export interface UseThirtyDayBudgetResult {
  metrics: ThirtyDayBudgetMetrics;
  transactions: ExpenseTransaction[];
  loading: boolean;
  hasPendingWrites: boolean;
}

/**
 * Live 30-day fixed budget + daily carryover hook backed by Firestore offline persistence.
 */
export function useThirtyDayBudget(params: {
  profile: UserProfile | null;
  profileLoading: boolean;
  budgets: readonly Budget[];
}): UseThirtyDayBudgetResult {
  const { profile, profileLoading, budgets } = params;
  const uid = useAuthStore((state) => state.user?.uid);
  const [todayKey, setTodayKey] = useState(() => getDayKey());

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        const current = getDayKey();
        setTodayKey((prev) => (prev === current ? prev : current));
      }
    });
    return () => subscription.remove();
  }, []);

  const storedStartKey = profile?.budgetCycleStartKey ?? getCachedBudgetCycleStartKey(uid);

  const queryBounds = useMemo(() => {
    if (storedStartKey) {
      const resolved = resolveBudgetCycle({
        storedStartKey,
        now: parseDayKey(todayKey),
      });
      return {
        startDate: resolved.startDate,
        endDate: resolved.endDate,
      };
    }
    const lookbackStartKey = addDaysToDayKey(todayKey, -(BUDGET_CYCLE_DAYS - 1));
    const tomorrowKey = addDaysToDayKey(todayKey, 1);
    return {
      startDate: parseDayKey(lookbackStartKey),
      endDate: parseDayKey(tomorrowKey),
    };
  }, [storedStartKey, todayKey]);

  const {
    transactions,
    loading: txLoading,
    hasPendingWrites,
  } = useTransactionsInRange(queryBounds.startDate, queryBounds.endDate);

  const overallBudget = budgets.find((item) => item.categoryId === 'overall');
  const cachedBudgetLimit = getCachedMonthlyBudgetMinor(uid);
  const monthlyBudgetMinor =
    overallBudget?.limit ??
    profile?.monthlyBudgetLimit ??
    (cachedBudgetLimit > 0 ? cachedBudgetLimit : undefined) ??
    profile?.monthlyIncome ??
    0;

  const metrics = useMemo(() => {
    const now = parseDayKey(todayKey);
    return computeThirtyDayBudgetMetrics({
      monthlyBudgetMinor,
      cycleStartKey: storedStartKey,
      transactions,
      now,
    });
  }, [monthlyBudgetMinor, storedStartKey, todayKey, transactions]);

  useEffect(() => {
    if (!uid || profileLoading || txLoading) {
      return;
    }
    if (storedStartKey !== metrics.cycle.startKey) {
      saveBudgetCycleStartKey(metrics.cycle.startKey);
    }
  }, [metrics.cycle.startKey, profileLoading, storedStartKey, txLoading, uid]);

  return {
    metrics,
    transactions,
    loading: profileLoading || txLoading,
    hasPendingWrites,
  };
}
