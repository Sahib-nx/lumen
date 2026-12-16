import { fromMinorUnits, getDayKey } from '@/lib/utils/date';
import type { RecurringFrequency, RecurringItem } from '@/types/finance';

/**
 * Advances a recurring due date by one cycle, clamping day-of-month (29..31)
 * to the target month's last day so short months (e.g. Feb, Apr) never overflow.
 */
export function advanceDueDate(currentDue: Date, frequency: RecurringFrequency): Date {
  const year = currentDue.getFullYear();
  const month = currentDue.getMonth();
  const day = currentDue.getDate();

  if (frequency === 'weekly') {
    return new Date(year, month, day + 7, 12, 0, 0, 0);
  }

  if (frequency === 'monthly') {
    const targetMonthLastDay = new Date(year, month + 2, 0).getDate();
    const clampedDay = Math.min(day, targetMonthLastDay);
    return new Date(year, month + 1, clampedDay, 12, 0, 0, 0);
  }

  const targetYear = year + 1;
  const targetYearMonthLastDay = new Date(targetYear, month + 1, 0).getDate();
  const clampedDay = Math.min(day, targetYearMonthLastDay);
  return new Date(targetYear, month, clampedDay, 12, 0, 0, 0);
}

/**
 * Builds the deterministic transaction document ID so an occurrence cannot be logged twice.
 */
export function buildRecurringTransactionId(recurringId: string, dueDate: Date): string {
  return `${recurringId}_${getDayKey(dueDate)}`;
}

/**
 * Returns true if the recurring item is active and its nextDueDate is today or earlier.
 */
export function isRecurringDue(item: RecurringItem, now: Date = new Date()): boolean {
  if (!item.active) {
    return false;
  }
  return getDayKey(item.nextDueDate.toDate()) <= getDayKey(now);
}

/**
 * Sums unpaid active recurring expense occurrences due on or before the end of `now`'s month.
 * Weekly bills sum each remaining occurrence through month-end; overdue bills from a prior month count once.
 */
export function computeUnpaidBillsBeforeMonthEnd(
  items: readonly RecurringItem[],
  now: Date = new Date()
): number {
  const monthStartKey = getDayKey(new Date(now.getFullYear(), now.getMonth(), 1));
  const monthEndKey = getDayKey(new Date(now.getFullYear(), now.getMonth() + 1, 0));
  let totalMinor = 0;

  for (const item of items) {
    if (!item.active || item.type !== 'expense' || item.amount <= 0) {
      continue;
    }

    const dueDate = item.nextDueDate.toDate();
    const dueKey = getDayKey(dueDate);
    if (dueKey > monthEndKey) {
      continue;
    }

    if (item.frequency !== 'weekly') {
      totalMinor += item.amount;
      continue;
    }

    if (dueKey < monthStartKey) {
      totalMinor += item.amount;
      continue;
    }

    let cursor = new Date(dueDate.getFullYear(), dueDate.getMonth(), dueDate.getDate(), 12, 0, 0, 0);
    for (let guard = 0; guard < 6; guard += 1) {
      if (getDayKey(cursor) > monthEndKey) {
        break;
      }
      totalMinor += item.amount;
      cursor = advanceDueDate(cursor, 'weekly');
    }
  }

  return totalMinor;
}

export interface SafeToSpendMetrics {
  remainingBudgetMinor: number;
  afterBillsMinor: number;
  safeTotalMinor: number;
  safeDailyMajor: number;
  billsExceedRemaining: boolean;
  shortfallMinor: number;
}

/**
 * Safe to spend today = max(0, remaining budget - unpaid bills due before month end) / days left (incl. today).
 */
export function computeSafeToSpendMetrics(params: {
  budgetMinor: number;
  spentMinor: number;
  unpaidBillsMinor: number;
  daysLeft: number;
  minorMultiplier: number;
}): SafeToSpendMetrics {
  const remainingBudgetMinor = params.budgetMinor - params.spentMinor;
  const afterBillsMinor = remainingBudgetMinor - params.unpaidBillsMinor;
  const safeTotalMinor = Math.max(0, afterBillsMinor);
  const safeDays = Math.max(1, params.daysLeft);
  const safeDailyMajor =
    params.budgetMinor > 0
      ? Math.round(fromMinorUnits(safeTotalMinor, params.minorMultiplier) / safeDays)
      : 0;
  const billsExceedRemaining =
    params.budgetMinor > 0 && params.unpaidBillsMinor > 0 && afterBillsMinor < 0;
  const shortfallMinor = billsExceedRemaining ? Math.abs(afterBillsMinor) : 0;

  return {
    remainingBudgetMinor,
    afterBillsMinor,
    safeTotalMinor,
    safeDailyMajor,
    billsExceedRemaining,
    shortfallMinor,
  };
}
