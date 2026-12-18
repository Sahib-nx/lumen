import {
  addDaysToDayKey,
  computeCumulativeAllocationMinor,
  computeThirtyDayBudgetMetrics,
  diffDayKeys,
  resolveBudgetCycle,
  type BudgetTransactionLike,
} from '../budgetMath';

function localDate(year: number, month1: number, day: number, hour = 12): Date {
  return new Date(year, month1 - 1, day, hour, 0, 0, 0);
}

describe('30-day fixed budget and carryover math (integer paise)', () => {
  const CYCLE_START = '2026-12-01';
  const BUDGET_5000_PAISE = 500_000; // ₹5,000

  it('1. ₹5,000 monthly budget yields ₹166.67 base daily allowance and exact ₹5,000.00 over 30 days', () => {
    const metrics = computeThirtyDayBudgetMetrics({
      monthlyBudgetMinor: BUDGET_5000_PAISE,
      cycleStartKey: CYCLE_START,
      transactions: [],
      now: localDate(2026, 12, 1),
    });

    expect(metrics.baseDailyAllowanceMinor).toBe(16_667); // ₹166.67
    expect(computeCumulativeAllocationMinor(BUDGET_5000_PAISE, 30)).toBe(500_000);
    expect(metrics.todayAvailableMinor).toBe(16_667);
    expect(metrics.remainingMonthlyBudgetMinor).toBe(500_000);
    expect(metrics.cycle.dayNumber).toBe(1);
    expect(metrics.cycle.daysRemaining).toBe(30);
  });

  it('2. User spends exactly the daily allowance on Day 1', () => {
    const txs: BudgetTransactionLike[] = [
      { amount: 16_667, type: 'expense', date: localDate(2026, 12, 1) },
    ];
    const day1 = computeThirtyDayBudgetMetrics({
      monthlyBudgetMinor: BUDGET_5000_PAISE,
      cycleStartKey: CYCLE_START,
      transactions: txs,
      now: localDate(2026, 12, 1),
    });
    expect(day1.todayAvailableMinor).toBe(0);

    const day2 = computeThirtyDayBudgetMetrics({
      monthlyBudgetMinor: BUDGET_5000_PAISE,
      cycleStartKey: CYCLE_START,
      transactions: txs,
      now: localDate(2026, 12, 2),
    });
    expect(day2.carryoverFromPriorDaysMinor).toBe(0);
    expect(day2.todayAvailableMinor).toBe(16_666); // Cumulatively 33,333 - 16,667
  });

  it('3. User spends twice the daily allowance on Day 1 -> Day 2 becomes ₹0 and deficit carries forward', () => {
    const txs: BudgetTransactionLike[] = [
      { amount: 40_000, type: 'expense', date: localDate(2026, 12, 1) }, // ₹400 (> 2x ₹166.67)
    ];
    const day2 = computeThirtyDayBudgetMetrics({
      monthlyBudgetMinor: BUDGET_5000_PAISE,
      cycleStartKey: CYCLE_START,
      transactions: txs,
      now: localDate(2026, 12, 2),
    });
    expect(day2.todayAvailableMinor).toBe(0);
    expect(day2.carryoverFromPriorDaysMinor).toBe(-23_333);
    expect(day2.deficitCarriedForwardMinor).toBe(6_667); // 40,000 - 33,333

    // Day 3 (with 0 spent on Day 2) recovers part of allowance after absorbing ₹66.67 deficit
    const day3 = computeThirtyDayBudgetMetrics({
      monthlyBudgetMinor: BUDGET_5000_PAISE,
      cycleStartKey: CYCLE_START,
      transactions: txs,
      now: localDate(2026, 12, 3),
    });
    expect(day3.todayAvailableMinor).toBe(10_000); // 50,000 - 40,000 = ₹100.00
  });

  it('4. User spends nothing -> unused daily allowance carries forward', () => {
    const day2 = computeThirtyDayBudgetMetrics({
      monthlyBudgetMinor: BUDGET_5000_PAISE,
      cycleStartKey: CYCLE_START,
      transactions: [],
      now: localDate(2026, 12, 2),
    });
    expect(day2.carryoverFromPriorDaysMinor).toBe(16_667);
    expect(day2.todayAvailableMinor).toBe(33_333); // ₹333.33

    const day3 = computeThirtyDayBudgetMetrics({
      monthlyBudgetMinor: BUDGET_5000_PAISE,
      cycleStartKey: CYCLE_START,
      transactions: [],
      now: localDate(2026, 12, 3),
    });
    expect(day3.todayAvailableMinor).toBe(50_000); // ₹500.00
  });

  it('5. User spends less than the daily allowance -> difference carries forward', () => {
    const txs: BudgetTransactionLike[] = [
      { amount: 10_000, type: 'expense', date: localDate(2026, 12, 1) }, // ₹100
    ];
    const day2 = computeThirtyDayBudgetMetrics({
      monthlyBudgetMinor: BUDGET_5000_PAISE,
      cycleStartKey: CYCLE_START,
      transactions: txs,
      now: localDate(2026, 12, 2),
    });
    expect(day2.carryoverFromPriorDaysMinor).toBe(6_667); // +₹66.67 saved
    expect(day2.todayAvailableMinor).toBe(23_333); // ₹233.33
  });

  it('6. User overspends for multiple consecutive days', () => {
    const txs: BudgetTransactionLike[] = [
      { amount: 30_000, type: 'expense', date: localDate(2026, 12, 1) }, // ₹300
      { amount: 30_000, type: 'expense', date: localDate(2026, 12, 2) }, // ₹300
    ];
    const day3 = computeThirtyDayBudgetMetrics({
      monthlyBudgetMinor: BUDGET_5000_PAISE,
      cycleStartKey: CYCLE_START,
      transactions: txs,
      now: localDate(2026, 12, 3),
    });
    expect(day3.priorAllocatedMinor).toBe(33_333);
    expect(day3.priorSpentMinor).toBe(60_000);
    expect(day3.carryoverFromPriorDaysMinor).toBe(-26_667);
    expect(day3.todayAvailableMinor).toBe(0);
    expect(day3.deficitCarriedForwardMinor).toBe(10_000); // ₹100 still owed to cycle

    const day4 = computeThirtyDayBudgetMetrics({
      monthlyBudgetMinor: BUDGET_5000_PAISE,
      cycleStartKey: CYCLE_START,
      transactions: txs,
      now: localDate(2026, 12, 4),
    });
    expect(day4.todayAvailableMinor).toBe(6_667); // 66,667 - 60,000 = ₹66.67
  });

  it('7. Editing an old transaction recalculates all affected carryover immediately', () => {
    const initial: BudgetTransactionLike[] = [
      { amount: 30_000, type: 'expense', date: localDate(2026, 12, 1) },
    ];
    const beforeEdit = computeThirtyDayBudgetMetrics({
      monthlyBudgetMinor: BUDGET_5000_PAISE,
      cycleStartKey: CYCLE_START,
      transactions: initial,
      now: localDate(2026, 12, 2),
    });
    expect(beforeEdit.todayAvailableMinor).toBe(3_333);

    const edited: BudgetTransactionLike[] = [
      { amount: 10_000, type: 'expense', date: localDate(2026, 12, 1) },
    ];
    const afterEdit = computeThirtyDayBudgetMetrics({
      monthlyBudgetMinor: BUDGET_5000_PAISE,
      cycleStartKey: CYCLE_START,
      transactions: edited,
      now: localDate(2026, 12, 2),
    });
    expect(afterEdit.todayAvailableMinor).toBe(23_333);
    expect(afterEdit.carryoverFromPriorDaysMinor).toBe(6_667);
  });

  it('8. Deleting an old transaction recalculates carryover and remaining budget', () => {
    const initial: BudgetTransactionLike[] = [
      { amount: 25_000, type: 'expense', date: localDate(2026, 12, 1) },
      { amount: 5_000, type: 'expense', date: localDate(2026, 12, 2) },
    ];
    const afterDelete = computeThirtyDayBudgetMetrics({
      monthlyBudgetMinor: BUDGET_5000_PAISE,
      cycleStartKey: CYCLE_START,
      transactions: [initial[1]!],
      now: localDate(2026, 12, 2),
    });
    expect(afterDelete.priorSpentMinor).toBe(0);
    expect(afterDelete.todaySpentMinor).toBe(5_000);
    expect(afterDelete.todayAvailableMinor).toBe(28_333); // 33,333 - 5,000
    expect(afterDelete.remainingMonthlyBudgetMinor).toBe(495_000);
  });

  it('9. Adding a transaction dated yesterday updates carryover and today available immediately', () => {
    const withoutYesterday = computeThirtyDayBudgetMetrics({
      monthlyBudgetMinor: BUDGET_5000_PAISE,
      cycleStartKey: CYCLE_START,
      transactions: [],
      now: localDate(2026, 12, 2),
    });
    expect(withoutYesterday.todayAvailableMinor).toBe(33_333);

    const withYesterday = computeThirtyDayBudgetMetrics({
      monthlyBudgetMinor: BUDGET_5000_PAISE,
      cycleStartKey: CYCLE_START,
      transactions: [{ amount: 30_000, type: 'expense', date: localDate(2026, 12, 1) }],
      now: localDate(2026, 12, 2),
    });
    expect(withYesterday.todayAvailableMinor).toBe(3_333);
  });

  it('10. Reaches end of 30-day cycle and initializes Day 31 as a fresh cycle without stale carryover', () => {
    const txs: BudgetTransactionLike[] = [
      { amount: 200_000, type: 'expense', date: localDate(2026, 12, 5) },
    ];
    const day30 = computeThirtyDayBudgetMetrics({
      monthlyBudgetMinor: BUDGET_5000_PAISE,
      cycleStartKey: CYCLE_START,
      transactions: txs,
      now: localDate(2026, 12, 30),
    });
    expect(day30.cycle.dayNumber).toBe(30);
    expect(day30.cycle.daysRemaining).toBe(1);
    expect(day30.todayAvailableMinor).toBe(300_000);

    const day31 = computeThirtyDayBudgetMetrics({
      monthlyBudgetMinor: BUDGET_5000_PAISE,
      cycleStartKey: CYCLE_START,
      transactions: txs,
      now: localDate(2026, 12, 31),
    });
    expect(day31.cycle.startKey).toBe('2026-12-31');
    expect(day31.cycle.dayNumber).toBe(1);
    expect(day31.cycle.daysRemaining).toBe(30);
    expect(day31.cycleSpentMinor).toBe(0);
    expect(day31.todayAvailableMinor).toBe(16_667);
  });

  it('11. Changing the monthly budget updates base daily allowance, carryover, and remaining budget immediately', () => {
    const txs: BudgetTransactionLike[] = [
      { amount: 15_000, type: 'expense', date: localDate(2026, 12, 1) },
    ];
    const updated = computeThirtyDayBudgetMetrics({
      monthlyBudgetMinor: 600_000, // Changed from ₹5,000 to ₹6,000
      cycleStartKey: CYCLE_START,
      transactions: txs,
      now: localDate(2026, 12, 2),
    });
    expect(updated.baseDailyAllowanceMinor).toBe(20_000); // ₹200/day
    expect(updated.carryoverFromPriorDaysMinor).toBe(5_000); // 20,000 - 15,000
    expect(updated.todayAvailableMinor).toBe(25_000); // ₹250
    expect(updated.remainingMonthlyBudgetMinor).toBe(585_000);
  });

  it('12. User with no transaction history starts at Day 1 with no invented historical baseline', () => {
    const metrics = computeThirtyDayBudgetMetrics({
      monthlyBudgetMinor: BUDGET_5000_PAISE,
      cycleStartKey: null,
      transactions: [],
      now: localDate(2026, 12, 18),
    });
    expect(metrics.cycle.startKey).toBe('2026-12-18');
    expect(metrics.cycle.dayNumber).toBe(1);
    expect(metrics.cycle.daysRemaining).toBe(30);
    expect(metrics.priorSpentMinor).toBe(0);
    expect(metrics.carryoverFromPriorDaysMinor).toBe(0);
    expect(metrics.todayAvailableMinor).toBe(16_667);
  });

  it('preserves carryover across month boundaries and excludes income & transfers from spending', () => {
    const cycleStart = '2026-12-20';
    const txs: BudgetTransactionLike[] = [
      { amount: 20_000, type: 'expense', date: localDate(2026, 12, 20) },
      { amount: 500_000, type: 'income', date: localDate(2026, 12, 25) },
      { amount: 100_000, type: 'transfer', date: localDate(2027, 1, 1) },
    ];
    const jan2 = computeThirtyDayBudgetMetrics({
      monthlyBudgetMinor: BUDGET_5000_PAISE,
      cycleStartKey: cycleStart,
      transactions: txs,
      now: localDate(2027, 1, 2),
    });
    expect(jan2.cycle.startKey).toBe('2026-12-20');
    expect(jan2.cycle.inclusiveEndKey).toBe('2027-01-18');
    expect(jan2.cycle.dayNumber).toBe(14);
    expect(jan2.cycleSpentMinor).toBe(20_000);
    expect(jan2.cycleIncomeMinor).toBe(500_000);
    expect(jan2.remainingMonthlyBudgetMinor).toBe(480_000);
  });

  it('handles calendar day arithmetic cleanly across DST and year boundaries', () => {
    expect(addDaysToDayKey('2026-12-20', 30)).toBe('2027-01-19');
    expect(diffDayKeys('2026-12-20', '2027-01-02')).toBe(13);
    const resolved = resolveBudgetCycle({
      storedStartKey: '2026-12-20',
      now: localDate(2027, 1, 2),
    });
    expect(resolved.dayNumber).toBe(14);
    expect(resolved.daysRemaining).toBe(17);
  });
});
