import { getDayKey } from '@/lib/utils/date';
import type { TransactionType } from '@/types/finance';

export const BUDGET_CYCLE_DAYS = 30;
const DAY_KEY_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;

export interface BudgetTransactionLike {
  amount: number;
  type: TransactionType;
  categoryId?: string;
  date: Date | { toDate: () => Date };
}

export interface BudgetCycleWindow {
  startKey: string;
  endKey: string; // exclusive YYYY-MM-DD (startKey + 30 days)
  inclusiveEndKey: string; // startKey + 29 days
  startDate: Date; // local midnight
  endDate: Date; // local midnight exclusive
  todayKey: string;
  dayIndex: number; // 0..29
  dayNumber: number; // 1..30
  daysRemaining: number; // 30..1
}

export interface ThirtyDayBudgetMetrics {
  cycle: BudgetCycleWindow;
  monthlyBudgetMinor: number;
  baseDailyAllowanceMinor: number;
  todayBaseAllocationMinor: number;
  priorAllocatedMinor: number;
  allocatedThroughTodayMinor: number;
  priorSpentMinor: number;
  todaySpentMinor: number;
  futureSpentMinor: number;
  cycleSpentMinor: number;
  cycleIncomeMinor: number;
  remainingMonthlyBudgetMinor: number;
  carryoverFromPriorDaysMinor: number;
  todayOpeningAllowanceMinor: number;
  todayAvailableMinor: number;
  netCarryoverAfterTodayMinor: number;
  deficitCarriedForwardMinor: number;
  surplusCarriedForwardMinor: number;
  isOverMonthlyBudget: boolean;
  progress: number;
  byCategoryMinor: Record<string, number>;
}

/**
 * Validates and parses a local YYYY-MM-DD day key into local midnight.
 */
export function parseDayKey(dayKey: string): Date {
  const match = DAY_KEY_REGEX.exec(dayKey);
  if (!match) {
    throw new Error(`Invalid day key "${dayKey}". Expected YYYY-MM-DD.`);
  }
  const year = Number(match[1]);
  const monthIndex = Number(match[2]) - 1;
  const day = Number(match[3]);
  return new Date(year, monthIndex, day, 0, 0, 0, 0);
}

export function isValidDayKey(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const match = DAY_KEY_REGEX.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const monthIndex = Number(match[2]) - 1;
  const day = Number(match[3]);
  const probe = new Date(year, monthIndex, day, 12, 0, 0, 0);
  return (
    probe.getFullYear() === year &&
    probe.getMonth() === monthIndex &&
    probe.getDate() === day
  );
}

/**
 * Shifts a YYYY-MM-DD key by deltaDays in local calendar time (DST-safe via noon anchor).
 */
export function addDaysToDayKey(dayKey: string, deltaDays: number): string {
  const match = DAY_KEY_REGEX.exec(dayKey);
  if (!match) {
    throw new Error(`Invalid day key "${dayKey}". Expected YYYY-MM-DD.`);
  }
  const year = Number(match[1]);
  const monthIndex = Number(match[2]) - 1;
  const day = Number(match[3]);
  return getDayKey(new Date(year, monthIndex, day + deltaDays, 12, 0, 0, 0));
}

/**
 * Exact signed calendar-day difference (toKey - fromKey), immune to DST & timezone offsets.
 */
export function diffDayKeys(fromKey: string, toKey: string): number {
  const a = DAY_KEY_REGEX.exec(fromKey);
  const b = DAY_KEY_REGEX.exec(toKey);
  if (!a || !b) {
    throw new Error(`Invalid day key pair "${fromKey}", "${toKey}".`);
  }
  const utcA = Date.UTC(Number(a[1]), Number(a[2]) - 1, Number(a[3]));
  const utcB = Date.UTC(Number(b[1]), Number(b[2]) - 1, Number(b[3]));
  return Math.round((utcB - utcA) / MS_PER_DAY);
}

/**
 * Formats a YYYY-MM-DD day key as e.g. "Dec 18".
 */
export function formatShortDayKey(dayKey: string): string {
  const d = parseDayKey(dayKey);
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function toJsDate(raw: Date | { toDate: () => Date }): Date {
  if (raw instanceof Date) return raw;
  if (raw && typeof raw.toDate === 'function') return raw.toDate();
  return new Date();
}

/**
 * Resolves the active 30-day cycle window.
 * - Preserves a stored start key across month/year boundaries and timezone shifts.
 * - Automatically advances in exact 30-day increments once day 30 finishes.
 * - Never invents a 30-day historical baseline when there are no prior transactions.
 */
export function resolveBudgetCycle(params: {
  storedStartKey?: string | null;
  transactions?: readonly BudgetTransactionLike[];
  now?: Date;
}): BudgetCycleWindow {
  const now = params.now ?? new Date();
  const todayKey = getDayKey(now);
  let startKey: string;

  if (isValidDayKey(params.storedStartKey)) {
    startKey = params.storedStartKey;
    const elapsed = diffDayKeys(startKey, todayKey);
    if (elapsed >= BUDGET_CYCLE_DAYS) {
      const completedCycles = Math.floor(elapsed / BUDGET_CYCLE_DAYS);
      startKey = addDaysToDayKey(startKey, completedCycles * BUDGET_CYCLE_DAYS);
    }
  } else {
    const earliestCandidateCutoff = addDaysToDayKey(todayKey, -(BUDGET_CYCLE_DAYS - 1));
    let earliestKey: string | null = null;
    for (const tx of params.transactions ?? []) {
      if (tx.type !== 'expense') continue;
      const key = getDayKey(toJsDate(tx.date));
      if (key >= earliestCandidateCutoff && key <= todayKey) {
        if (!earliestKey || key < earliestKey) {
          earliestKey = key;
        }
      }
    }
    startKey = earliestKey ?? todayKey;
  }

  const rawElapsed = diffDayKeys(startKey, todayKey);
  const dayIndex = Math.max(0, Math.min(BUDGET_CYCLE_DAYS - 1, rawElapsed));
  const endKey = addDaysToDayKey(startKey, BUDGET_CYCLE_DAYS);
  const inclusiveEndKey = addDaysToDayKey(startKey, BUDGET_CYCLE_DAYS - 1);

  return {
    startKey,
    endKey,
    inclusiveEndKey,
    startDate: parseDayKey(startKey),
    endDate: parseDayKey(endKey),
    todayKey,
    dayIndex,
    dayNumber: dayIndex + 1,
    daysRemaining: BUDGET_CYCLE_DAYS - dayIndex,
  };
}

/**
 * Exact integer half-up division of `(budgetMinor * daysCount) / 30` in integer paise.
 * Guarantees cumulative allocation at day 30 equals `budgetMinor` with zero rounding drift.
 */
export function computeCumulativeAllocationMinor(
  monthlyBudgetMinor: number,
  daysCount: number
): number {
  const safeBudget = Math.max(0, Math.round(monthlyBudgetMinor));
  const clampedDays = Math.max(0, Math.min(BUDGET_CYCLE_DAYS, Math.round(daysCount)));
  if (safeBudget === 0 || clampedDays === 0) {
    return 0;
  }
  return Math.floor((safeBudget * clampedDays + 15) / BUDGET_CYCLE_DAYS);
}

/**
 * Computes the complete fixed 30-day budget & rolling daily carryover metrics in integer minor units (paise).
 */
export function computeThirtyDayBudgetMetrics(params: {
  monthlyBudgetMinor: number;
  cycleStartKey?: string | null;
  transactions: readonly BudgetTransactionLike[];
  now?: Date;
}): ThirtyDayBudgetMetrics {
  const now = params.now ?? new Date();
  const cycle = resolveBudgetCycle({
    storedStartKey: params.cycleStartKey,
    transactions: params.transactions,
    now,
  });

  const monthlyBudgetMinor = Math.max(0, Math.round(params.monthlyBudgetMinor));
  const baseDailyAllowanceMinor = computeCumulativeAllocationMinor(monthlyBudgetMinor, 1);
  const priorAllocatedMinor = computeCumulativeAllocationMinor(monthlyBudgetMinor, cycle.dayIndex);
  const allocatedThroughTodayMinor = computeCumulativeAllocationMinor(
    monthlyBudgetMinor,
    cycle.dayNumber
  );
  const todayBaseAllocationMinor = allocatedThroughTodayMinor - priorAllocatedMinor;

  let priorSpentMinor = 0;
  let todaySpentMinor = 0;
  let futureSpentMinor = 0;
  let cycleIncomeMinor = 0;
  const byCategoryMinor: Record<string, number> = {};

  for (const tx of params.transactions) {
    const amount = Math.max(0, Math.round(tx.amount));
    if (amount <= 0) continue;

    const txDayKey = getDayKey(toJsDate(tx.date));
    if (txDayKey < cycle.startKey || txDayKey >= cycle.endKey) {
      continue;
    }

    if (tx.type === 'income') {
      cycleIncomeMinor += amount;
      continue;
    }

    if (tx.type !== 'expense') {
      continue;
    }

    if (txDayKey < cycle.todayKey) {
      priorSpentMinor += amount;
    } else if (txDayKey === cycle.todayKey) {
      todaySpentMinor += amount;
    } else {
      futureSpentMinor += amount;
    }

    if (tx.categoryId) {
      byCategoryMinor[tx.categoryId] = (byCategoryMinor[tx.categoryId] ?? 0) + amount;
    }
  }

  const cycleSpentMinor = priorSpentMinor + todaySpentMinor + futureSpentMinor;
  const remainingMonthlyBudgetMinor = monthlyBudgetMinor - cycleSpentMinor;
  const isOverMonthlyBudget = monthlyBudgetMinor > 0 && remainingMonthlyBudgetMinor < 0;

  const carryoverFromPriorDaysMinor = priorAllocatedMinor - priorSpentMinor;
  const todayOpeningAllowanceMinor =
    monthlyBudgetMinor > 0 ? Math.max(0, allocatedThroughTodayMinor - priorSpentMinor) : 0;
  const todayAvailableMinor =
    monthlyBudgetMinor > 0
      ? Math.max(0, allocatedThroughTodayMinor - priorSpentMinor - todaySpentMinor)
      : 0;

  const netCarryoverAfterTodayMinor =
    monthlyBudgetMinor > 0
      ? allocatedThroughTodayMinor - (priorSpentMinor + todaySpentMinor)
      : 0;
  const deficitCarriedForwardMinor = Math.max(0, -netCarryoverAfterTodayMinor);
  const surplusCarriedForwardMinor = Math.max(0, netCarryoverAfterTodayMinor);

  const progress = monthlyBudgetMinor > 0 ? cycleSpentMinor / monthlyBudgetMinor : 0;

  return {
    cycle,
    monthlyBudgetMinor,
    baseDailyAllowanceMinor,
    todayBaseAllocationMinor,
    priorAllocatedMinor,
    allocatedThroughTodayMinor,
    priorSpentMinor,
    todaySpentMinor,
    futureSpentMinor,
    cycleSpentMinor,
    cycleIncomeMinor,
    remainingMonthlyBudgetMinor,
    carryoverFromPriorDaysMinor,
    todayOpeningAllowanceMinor,
    todayAvailableMinor,
    netCarryoverAfterTodayMinor,
    deficitCarriedForwardMinor,
    surplusCarriedForwardMinor,
    isOverMonthlyBudget,
    progress,
    byCategoryMinor,
  };
}
