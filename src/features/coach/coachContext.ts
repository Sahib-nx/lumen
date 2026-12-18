import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  Timestamp,
  where,
} from '@react-native-firebase/firestore';

import { useAuthStore } from '@/features/auth/authStore';
import {
  computeThirtyDayBudgetMetrics,
  resolveBudgetCycle,
  type BudgetTransactionLike,
} from '@/features/budgets/budgetMath';
import { getCachedBudgetCycleStartKey, getCachedMonthlyBudgetMinor } from '@/features/profile/api';
import { getFirebaseServices } from '@/lib/firebase';
import {
  fromMinorUnits,
  getMonthBounds,
  getMonthKey,
  getRemainingDaysInMonth,
  shiftMonthKey,
} from '@/lib/utils/date';
import {
  CURRENCY_MAP,
  type Budget,
  type Category,
  type CurrencyMeta,
  type Goal,
  type MonthlySummary,
  type UserProfile,
} from '@/types/finance';

export interface CompactMonthSnapshot {
  month: string;
  spent: number;
  income: number;
  byCategory: Record<string, number>;
}

export interface CompactMerchantTotal {
  merchant: string;
  spent: number;
  count: number;
}

export interface CompactCoachContext {
  userName: string;
  currencyCode: string;
  currencySymbol: string;
  currentMonth: string;
  daysLeftInMonth: number;
  monthlyIncomeGoal: number;
  thirtyDayBudget?: {
    cycleStart: string;
    cycleEnd: string;
    dayNumber: number;
    daysRemaining: number;
    monthlyBudget: number;
    baseDailyAllowance: number;
    todayAvailable: number;
    carryoverFromPriorDays: number;
    cycleSpent: number;
    remainingMonthlyBudget: number;
  };
  months: CompactMonthSnapshot[];
  budgets: { category: string; limit: number; spent: number }[];
  goals: { name: string; target: number; saved: number }[];
  topMerchants: CompactMerchantTotal[];
}

export function buildCompactCoachContext(params: {
  profile: UserProfile | null;
  categories: readonly Category[];
  summaries: readonly MonthlySummary[];
  budgets: readonly Budget[];
  goals: readonly Goal[];
  recentExpenses: readonly { merchant: string; amount: number }[];
  cycleTransactions?: readonly BudgetTransactionLike[];
  now?: Date;
}): CompactCoachContext {
  const now = params.now ?? new Date();
  const currentMonth = getMonthKey(now);
  const currency: CurrencyMeta = CURRENCY_MAP[params.profile?.currency ?? 'INR'];
  const catNames = new Map(params.categories.map((c) => [c.id, c.name]));
  const currentSummary = params.summaries.find((s) => s.id === currentMonth);

  const months: CompactMonthSnapshot[] = params.summaries.map((sum) => {
    const namedCategories: Record<string, number> = {};
    for (const [catId, minor] of Object.entries(sum.byCategory)) {
      const label = catNames.get(catId) ?? catId;
      namedCategories[label] = Math.round(fromMinorUnits(minor, currency.minorMultiplier));
    }
    return {
      month: sum.id,
      spent: Math.round(fromMinorUnits(sum.totalSpent, currency.minorMultiplier)),
      income: Math.round(fromMinorUnits(sum.totalIncome, currency.minorMultiplier)),
      byCategory: namedCategories,
    };
  });

  const budgets = params.budgets.map((b) => {
    const label = b.categoryId === 'overall' ? 'Overall' : (catNames.get(b.categoryId) ?? b.categoryId);
    const spentMinor =
      b.categoryId === 'overall'
        ? (currentSummary?.totalSpent ?? 0)
        : (currentSummary?.byCategory[b.categoryId] ?? 0);
    return {
      category: label,
      limit: Math.round(fromMinorUnits(b.limit, currency.minorMultiplier)),
      spent: Math.round(fromMinorUnits(spentMinor, currency.minorMultiplier)),
    };
  });

  const goals = params.goals.slice(0, 8).map((g) => ({
    name: g.name,
    target: Math.round(fromMinorUnits(g.target, currency.minorMultiplier)),
    saved: Math.round(fromMinorUnits(g.saved, currency.minorMultiplier)),
  }));

  const merchantAgg = new Map<string, { spentMinor: number; count: number }>();
  for (const tx of params.recentExpenses) {
    const key = tx.merchant.trim() || 'Other';
    const prev = merchantAgg.get(key) ?? { spentMinor: 0, count: 0 };
    merchantAgg.set(key, { spentMinor: prev.spentMinor + tx.amount, count: prev.count + 1 });
  }

  const topMerchants: CompactMerchantTotal[] = Array.from(merchantAgg.entries())
    .map(([merchant, stats]) => ({
      merchant,
      spent: Math.round(fromMinorUnits(stats.spentMinor, currency.minorMultiplier)),
      count: stats.count,
    }))
    .sort((a, b) => b.spent - a.spent)
    .slice(0, 6);

  const overallBudget = params.budgets.find((b) => b.categoryId === 'overall');
  const resolvedMonthlyBudgetMinor =
    overallBudget?.limit ??
    params.profile?.monthlyBudgetLimit ??
    params.profile?.monthlyIncome ??
    0;

  let thirtyDayBudget: CompactCoachContext['thirtyDayBudget'];
  if (params.cycleTransactions) {
    const metrics = computeThirtyDayBudgetMetrics({
      monthlyBudgetMinor: resolvedMonthlyBudgetMinor,
      cycleStartKey: params.profile?.budgetCycleStartKey,
      transactions: params.cycleTransactions,
      now,
    });
    const toMajor = (minor: number) =>
      Math.round(fromMinorUnits(minor, currency.minorMultiplier) * 100) / 100;
    thirtyDayBudget = {
      cycleStart: metrics.cycle.startKey,
      cycleEnd: metrics.cycle.inclusiveEndKey,
      dayNumber: metrics.cycle.dayNumber,
      daysRemaining: metrics.cycle.daysRemaining,
      monthlyBudget: toMajor(metrics.monthlyBudgetMinor),
      baseDailyAllowance: toMajor(metrics.baseDailyAllowanceMinor),
      todayAvailable: toMajor(metrics.todayAvailableMinor),
      carryoverFromPriorDays: toMajor(metrics.carryoverFromPriorDaysMinor),
      cycleSpent: toMajor(metrics.cycleSpentMinor),
      remainingMonthlyBudget: toMajor(metrics.remainingMonthlyBudgetMinor),
    };
  }

  return {
    userName: params.profile?.name?.split(' ')[0] ?? 'Friend',
    currencyCode: currency.code,
    currencySymbol: currency.symbol,
    currentMonth,
    daysLeftInMonth: thirtyDayBudget?.daysRemaining ?? getRemainingDaysInMonth(now),
    monthlyIncomeGoal: Math.round(fromMinorUnits(params.profile?.monthlyIncome ?? 0, currency.minorMultiplier)),
    ...(thirtyDayBudget ? { thirtyDayBudget } : {}),
    months,
    budgets,
    goals,
    topMerchants,
  };
}

/**
 * Fetches this month + last 3 months summaries, current budgets, goals, and top merchants (bounded queries).
 */
export async function loadCompactCoachContext(
  profile: UserProfile | null,
  categories: readonly Category[],
  budgets: readonly Budget[]
): Promise<CompactCoachContext> {
  const uid = useAuthStore.getState().user?.uid;
  const services = getFirebaseServices();
  const now = new Date();
  const currentMonth = getMonthKey(now);

  if (!uid || !services) {
    return buildCompactCoachContext({
      profile,
      categories,
      summaries: [],
      budgets,
      goals: [],
      recentExpenses: [],
      now,
    });
  }

  const monthKeys = [
    currentMonth,
    shiftMonthKey(currentMonth, -1),
    shiftMonthKey(currentMonth, -2),
    shiftMonthKey(currentMonth, -3),
  ];

  const summarySnaps = await Promise.all(
    monthKeys.map((m) =>
      getDoc(doc(services.firestore, 'users', uid, 'summaries', m)).catch(() => null)
    )
  );

  const summaries: MonthlySummary[] = summarySnaps.map((snap, idx) => {
    const id = monthKeys[idx] ?? currentMonth;
    const data = snap?.data() as Partial<MonthlySummary> | undefined;
    return {
      id,
      totalSpent: typeof data?.totalSpent === 'number' ? data.totalSpent : 0,
      totalIncome: typeof data?.totalIncome === 'number' ? data.totalIncome : 0,
      byCategory: data?.byCategory && typeof data.byCategory === 'object' ? data.byCategory : {},
      hasPendingWrites: false,
    };
  });

  const goalsSnap = await getDocs(
    query(collection(services.firestore, 'users', uid, 'goals'), limit(10))
  ).catch(() => null);
  const goals: Goal[] = (goalsSnap?.docs ?? []).map((d) => {
    const data = d.data() as Partial<Goal>;
    return {
      id: d.id,
      name: typeof data.name === 'string' ? data.name : 'Goal',
      emoji: typeof data.emoji === 'string' ? data.emoji : '🎯',
      target: typeof data.target === 'number' ? data.target : 0,
      saved: typeof data.saved === 'number' ? data.saved : 0,
      deadline: null,
      hasPendingWrites: false,
    };
  });

  const { start, end } = getMonthBounds(currentMonth);
  const txSnap = await getDocs(
    query(
      collection(services.firestore, 'users', uid, 'transactions'),
      where('type', '==', 'expense'),
      where('date', '>=', Timestamp.fromDate(start)),
      where('date', '<', Timestamp.fromDate(end)),
      orderBy('date', 'desc'),
      limit(40)
    )
  ).catch(() => null);

  const recentExpenses = (txSnap?.docs ?? []).map((d) => {
    const data = d.data() as { merchant?: unknown; amount?: unknown };
    return {
      merchant: typeof data.merchant === 'string' ? data.merchant : 'Expense',
      amount: typeof data.amount === 'number' ? data.amount : 0,
    };
  });

  const cycleWindow = resolveBudgetCycle({
    storedStartKey: profile?.budgetCycleStartKey ?? getCachedBudgetCycleStartKey(uid),
    now,
  });
  const cycleSnap = await getDocs(
    query(
      collection(services.firestore, 'users', uid, 'transactions'),
      where('date', '>=', Timestamp.fromDate(cycleWindow.startDate)),
      where('date', '<', Timestamp.fromDate(cycleWindow.endDate)),
      orderBy('date', 'desc')
    )
  ).catch(() => null);

  const cycleTransactions: BudgetTransactionLike[] = (cycleSnap?.docs ?? []).map((d) => {
    const data = d.data() as {
      amount?: unknown;
      type?: unknown;
      categoryId?: unknown;
      date?: unknown;
    };
    const txType =
      data.type === 'income' || data.type === 'transfer' ? data.type : 'expense';
    return {
      amount: typeof data.amount === 'number' ? data.amount : 0,
      type: txType,
      categoryId: typeof data.categoryId === 'string' ? data.categoryId : undefined,
      date: (data.date as Timestamp | undefined) ?? Timestamp.fromDate(now),
    };
  });

  const cachedLimit = getCachedMonthlyBudgetMinor(uid);
  const resolvedProfile: UserProfile | null = profile
    ? {
        ...profile,
        monthlyBudgetLimit:
          profile.monthlyBudgetLimit ?? (cachedLimit > 0 ? cachedLimit : undefined),
        budgetCycleStartKey:
          profile.budgetCycleStartKey ?? getCachedBudgetCycleStartKey(uid) ?? undefined,
      }
    : null;

  return buildCompactCoachContext({
    profile: resolvedProfile,
    categories,
    summaries,
    budgets,
    goals,
    recentExpenses,
    cycleTransactions,
    now,
  });
}
