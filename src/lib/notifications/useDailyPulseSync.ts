import { useEffect, useMemo } from 'react';
import { AppState } from 'react-native';

import { useAuthStore } from '@/features/auth/authStore';
import { useBudgets } from '@/features/budgets/api';
import { useThirtyDayBudget } from '@/features/budgets/useThirtyDayBudget';
import { useCategories } from '@/features/categories/api';
import { useProfile } from '@/features/profile/api';
import { getMonthKey } from '@/lib/utils/date';
import { CURRENCY_MAP } from '@/types/finance';

import { buildDailyPulseMessage, syncDailyPulseSchedule } from './dailyPulse';

/**
 * Keeps the 9:00 AM Daily Money Pulse scheduled with fresh 30-day cycle numbers,
 * rescheduling automatically on foreground resume, timezone change, or data updates.
 */
export function useDailyPulseSync(): void {
  const uid = useAuthStore((state) => state.user?.uid);
  const currentMonth = useMemo(() => getMonthKey(), []);
  const { profile, loading: profileLoading } = useProfile();
  const { budgets } = useBudgets(currentMonth);
  const { categories } = useCategories();
  const { metrics, loading: budgetLoading } = useThirtyDayBudget({
    profile,
    profileLoading,
    budgets,
  });

  const currency = CURRENCY_MAP[profile?.currency ?? 'INR'];

  const pulseMessage = useMemo(
    () =>
      buildDailyPulseMessage({
        metrics,
        currency,
        categories,
        budgets,
      }),
    [budgets, categories, currency, metrics]
  );

  useEffect(() => {
    if (!uid || profileLoading || budgetLoading) {
      return undefined;
    }

    const timer = setTimeout(() => {
      void syncDailyPulseSchedule({ message: pulseMessage }).catch(() => undefined);
    }, 800);

    return () => clearTimeout(timer);
  }, [budgetLoading, profileLoading, pulseMessage, uid]);

  useEffect(() => {
    if (!uid) {
      return undefined;
    }

    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        void syncDailyPulseSchedule({ message: pulseMessage }).catch(() => undefined);
      }
    });

    return () => sub.remove();
  }, [pulseMessage, uid]);
}
