import { computeNextStreak, getActiveStreakCount, type StreakSnapshot } from '../streak';

describe('logging streak logic', () => {
  const day1 = new Date(2026, 11, 10, 10, 0, 0);
  const day2 = new Date(2026, 11, 11, 14, 0, 0);
  const day4 = new Date(2026, 11, 13, 9, 0, 0);

  it('starts a new streak at 1 on the first log', () => {
    const empty: StreakSnapshot = { count: 0, lastDayKey: '' };
    const next = computeNextStreak(empty, day1, day1);
    expect(next).toEqual({ count: 1, lastDayKey: '2026-12-10' });
    expect(getActiveStreakCount(next, day1)).toBe(1);
  });

  it('keeps streak unchanged on multiple logs on the same day', () => {
    const current: StreakSnapshot = { count: 3, lastDayKey: '2026-12-10' };
    const next = computeNextStreak(current, day1, day1);
    expect(next).toEqual({ count: 3, lastDayKey: '2026-12-10' });
  });

  it('increments streak on consecutive day log', () => {
    const current: StreakSnapshot = { count: 3, lastDayKey: '2026-12-10' };
    const next = computeNextStreak(current, day2, day2);
    expect(next).toEqual({ count: 4, lastDayKey: '2026-12-11' });
  });

  it('resets streak to 1 after missing a day and hides stale streak', () => {
    const current: StreakSnapshot = { count: 5, lastDayKey: '2026-12-10' };
    expect(getActiveStreakCount(current, day4)).toBe(0);
    const next = computeNextStreak(current, day4, day4);
    expect(next).toEqual({ count: 1, lastDayKey: '2026-12-13' });
  });
});
