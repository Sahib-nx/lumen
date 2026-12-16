import { create } from 'zustand';

import { appStorage } from '@/lib/storage';
import { getDayKey } from '@/lib/utils/date';

const STREAK_STORAGE_KEY = 'lumen.logging_streak.v1';

export interface StreakSnapshot {
  count: number;
  lastDayKey: string;
}

function readStoredStreak(): StreakSnapshot {
  const raw = appStorage.getString(STREAK_STORAGE_KEY);
  if (!raw) {
    return { count: 0, lastDayKey: '' };
  }
  try {
    const parsed = JSON.parse(raw) as Partial<StreakSnapshot>;
    if (typeof parsed.count === 'number' && parsed.count >= 0 && typeof parsed.lastDayKey === 'string') {
      return { count: Math.floor(parsed.count), lastDayKey: parsed.lastDayKey };
    }
  } catch {
    // Ignore malformed cache
  }
  return { count: 0, lastDayKey: '' };
}

function getPreviousDayKey(date: Date): string {
  const prev = new Date(date.getFullYear(), date.getMonth(), date.getDate() - 1);
  return getDayKey(prev);
}

/**
 * Pure transition for updating a logging streak when a transaction is logged.
 */
export function computeNextStreak(
  current: StreakSnapshot,
  activityDate: Date = new Date(),
  now: Date = new Date()
): StreakSnapshot {
  const activityKey = getDayKey(activityDate);
  const todayKey = getDayKey(now);

  // Backdated entries older than today do not alter today's active streak count unless there is none yet.
  if (activityKey > todayKey || (activityKey < todayKey && current.lastDayKey >= activityKey)) {
    return current;
  }

  if (!current.lastDayKey) {
    return { count: 1, lastDayKey: activityKey };
  }
  if (current.lastDayKey === activityKey) {
    return { count: Math.max(1, current.count), lastDayKey: activityKey };
  }

  const prevOfActivity = getPreviousDayKey(activityDate);
  if (current.lastDayKey === prevOfActivity) {
    return { count: current.count + 1, lastDayKey: activityKey };
  }

  return { count: 1, lastDayKey: activityKey };
}

/**
 * Returns active streak count if last log was today or yesterday; otherwise 0.
 */
export function getActiveStreakCount(snapshot: StreakSnapshot, now: Date = new Date()): number {
  if (snapshot.count <= 0 || !snapshot.lastDayKey) {
    return 0;
  }
  const todayKey = getDayKey(now);
  const yesterdayKey = getPreviousDayKey(now);
  if (snapshot.lastDayKey === todayKey || snapshot.lastDayKey === yesterdayKey) {
    return snapshot.count;
  }
  return 0;
}

interface StreakStoreState {
  snapshot: StreakSnapshot;
  recordLog: (activityDate?: Date) => void;
  resetStreak: () => void;
}

export const useStreakStore = create<StreakStoreState>((set, get) => ({
  snapshot: readStoredStreak(),
  recordLog: (activityDate = new Date()) => {
    const next = computeNextStreak(get().snapshot, activityDate, new Date());
    appStorage.setString(STREAK_STORAGE_KEY, JSON.stringify(next));
    set({ snapshot: next });
  },
  resetStreak: () => {
    const empty: StreakSnapshot = { count: 0, lastDayKey: '' };
    appStorage.remove(STREAK_STORAGE_KEY);
    set({ snapshot: empty });
  },
}));
