import { getDayKey } from '@/lib/utils/date';

export const EVENT_NAME_PRESETS = ['Eid', 'Wedding', 'Winter'] as const;

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export interface EventSetAsideMetrics {
  remainingMinor: number;
  daysUntil: number;
  weeksUntil: number;
  weeklySetAsideMinor: number;
  progressRatio: number;
  isPast: boolean;
}

/**
 * Computes weekly set-aside amount for a Season Planner event.
 */
export function computeEventSetAsideMetrics(
  eventDate: Date,
  expectedCostMinor: number,
  alreadySavedMinor: number,
  now: Date = new Date()
): EventSetAsideMetrics {
  const expected = Math.max(0, Math.round(expectedCostMinor));
  const saved = Math.max(0, Math.round(alreadySavedMinor));
  const remainingMinor = Math.max(0, expected - saved);

  const todayNoon = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12, 0, 0, 0);
  const eventNoon = new Date(
    eventDate.getFullYear(),
    eventDate.getMonth(),
    eventDate.getDate(),
    12,
    0,
    0,
    0
  );

  const isPast = getDayKey(eventNoon) < getDayKey(todayNoon);
  const rawDays = Math.round((eventNoon.getTime() - todayNoon.getTime()) / MS_PER_DAY);
  const daysUntil = Math.max(1, rawDays);
  const weeksUntil = Math.max(1, Math.ceil(daysUntil / 7));
  const weeklySetAsideMinor = remainingMinor > 0 ? Math.ceil(remainingMinor / weeksUntil) : 0;
  const progressRatio = expected > 0 ? Math.min(1, saved / expected) : 1;

  return {
    remainingMinor,
    daysUntil,
    weeksUntil,
    weeklySetAsideMinor,
    progressRatio,
    isPast,
  };
}
