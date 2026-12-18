import {
  AndroidImportance,
  cancelScheduledNotificationAsync,
  getAllScheduledNotificationsAsync,
  getPermissionsAsync,
  requestPermissionsAsync,
  SchedulableTriggerInputTypes,
  scheduleNotificationAsync,
  setNotificationChannelAsync,
  setNotificationHandler,
} from 'expo-notifications';

import type { ThirtyDayBudgetMetrics } from '@/features/budgets/budgetMath';
import type { SubscriptionCandidate } from '@/features/insights/analyticsTypes';
import { appStorage } from '@/lib/storage';
import { formatCurrencyAmount } from '@/lib/utils/date';
import type { Budget, Category, CurrencyMeta, RecurringItem, SeasonEvent } from '@/types/finance';

const CHANNEL_ID = 'lumen-reminders';
export const DAILY_PULSE_NOTIFICATION_ID = 'lumen-daily-money-pulse';
const PULSE_CONFIG_KEY = 'lumen.notifications.daily_pulse.v1';
const SUB_REMINDERS_KEY = 'lumen.notifications.sub_reminders.v1';
const RECURRING_REMINDERS_KEY = 'lumen.notifications.recurring_reminders.v1';
const EVENT_REMINDERS_KEY = 'lumen.notifications.event_reminders.v1';

let handlerConfigured = false;

export interface DailyPulseConfig {
  enabled: boolean;
  userDisabled?: boolean;
  hour: number;
  minute: number;
  notificationId?: string;
  timezoneSignature?: string;
  lastContentHash?: string;
}

export function getLocalTimezoneSignature(): string {
  const tz =
    typeof Intl !== 'undefined' && typeof Intl.DateTimeFormat === 'function'
      ? Intl.DateTimeFormat().resolvedOptions().timeZone ?? 'local'
      : 'local';
  const offset = new Date().getTimezoneOffset();
  return `${tz}|${offset}`;
}

export interface DailyPulseMessage {
  title: string;
  body: string;
  tip: string;
  contentHash: string;
}

/**
 * Builds the Daily Money Pulse notification content strictly from current 30-day cycle data.
 */
export function buildDailyPulseMessage(params: {
  metrics: ThirtyDayBudgetMetrics;
  currency: CurrencyMeta;
  categories: readonly Category[];
  budgets?: readonly Budget[];
}): DailyPulseMessage {
  const { metrics, currency, categories, budgets = [] } = params;
  const fmt = (minor: number) =>
    formatCurrencyAmount(minor, currency.symbol, currency.minorMultiplier);

  const hasBudget = metrics.monthlyBudgetMinor > 0;
  const todayStr = fmt(metrics.todayAvailableMinor);
  const spentStr = fmt(metrics.cycleSpentMinor);
  const budgetStr = fmt(metrics.monthlyBudgetMinor);
  const remainingStr =
    metrics.remainingMonthlyBudgetMinor < 0
      ? `-${fmt(Math.abs(metrics.remainingMonthlyBudgetMinor))}`
      : fmt(metrics.remainingMonthlyBudgetMinor);

  const line1 = hasBudget
    ? `Good morning! You have ${todayStr} available to spend today.`
    : 'Good morning! Set a monthly budget in Settings to unlock your daily allowance.';

  const line2 = hasBudget
    ? metrics.isOverMonthlyBudget
      ? `You've spent ${spentStr} from your ${budgetStr} budget (over by ${fmt(Math.abs(metrics.remainingMonthlyBudgetMinor))}).`
      : `You've spent ${spentStr} from your ${budgetStr} budget (${remainingStr} remaining).`
    : `You've spent ${spentStr} in the current 30-day cycle.`;

  let tip: string;
  const catEntries = Object.entries(metrics.byCategoryMinor)
    .filter(([, amt]) => amt > 0)
    .sort((a, b) => b[1] - a[1]);

  let flaggedBudgetCat: { name: string; spent: number; limit: number; pct: number } | null = null;
  for (const b of budgets) {
    if (b.categoryId === 'overall' || b.limit <= 0) continue;
    const catSpent = metrics.byCategoryMinor[b.categoryId] ?? 0;
    const pct = Math.round((catSpent / b.limit) * 100);
    if (pct >= 80 && (!flaggedBudgetCat || pct > flaggedBudgetCat.pct)) {
      const catName = categories.find((c) => c.id === b.categoryId)?.name ?? b.categoryId;
      flaggedBudgetCat = { name: catName, spent: catSpent, limit: b.limit, pct };
    }
  }

  if (hasBudget && metrics.todayAvailableMinor === 0) {
    const carried =
      metrics.deficitCarriedForwardMinor > 0
        ? fmt(metrics.deficitCarriedForwardMinor)
        : fmt(Math.abs(metrics.carryoverFromPriorDaysMinor));
    tip = `Tip: Overspending of ${carried} is carried forward. Keep today focused on essentials so your allowance recovers.`;
  } else if (flaggedBudgetCat) {
    tip = `Tip: Your ${flaggedBudgetCat.name} spending is at ${flaggedBudgetCat.pct}% of its limit (${fmt(flaggedBudgetCat.spent)}/${fmt(flaggedBudgetCat.limit)}). Keep ${flaggedBudgetCat.name.toLowerCase()} light today.`;
  } else if (catEntries[0] && metrics.cycleSpentMinor > 0) {
    const [topCatId, topCatMinor] = catEntries[0];
    const catName = categories.find((c) => c.id === topCatId)?.name ?? topCatId;
    const sharePct = Math.round((topCatMinor / metrics.cycleSpentMinor) * 100);
    const suggestedCap = Math.max(
      currency.minorMultiplier * 50,
      Math.round(metrics.todayAvailableMinor * 0.5)
    );
    tip =
      sharePct >= 35
        ? `Tip: Your ${catName} spending is ${sharePct}% of this cycle (${fmt(topCatMinor)}). Consider keeping ${catName.toLowerCase()} under ${fmt(suggestedCap)} today.`
        : `Tip: ${catName} leads your spending at ${fmt(topCatMinor)}. Stay inside ${todayStr} today to stay on track.`;
  } else if (metrics.carryoverFromPriorDaysMinor > 0) {
    tip = `Tip: You carried forward +${fmt(metrics.carryoverFromPriorDaysMinor)} from prior days. Keep today under ${todayStr} to grow your buffer.`;
  } else if (hasBudget) {
    tip = `Tip: Stay inside ${todayStr} today (${metrics.cycle.daysRemaining} days left in this 30-day cycle).`;
  } else {
    tip = 'Tip: Log your expenses by text, voice, or receipt scan to build your daily pace.';
  }

  const title = 'Lumen Daily Money Pulse';
  const body = `${line1}\n${line2}\n${tip}`;
  return {
    title,
    body,
    tip,
    contentHash: `${title}|${body}`,
  };
}

export function ensureNotificationsConfigured(): void {
  if (handlerConfigured) return;
  handlerConfigured = true;
  setNotificationHandler({
    handleNotification: async () => ({
      shouldPlaySound: true,
      shouldSetBadge: false,
      shouldShowBanner: true,
      shouldShowList: true,
    }),
  });
}

async function ensureChannel(): Promise<void> {
  ensureNotificationsConfigured();
  await setNotificationChannelAsync(CHANNEL_ID, {
    name: 'Lumen Money Pulse',
    importance: AndroidImportance.DEFAULT,
    vibrationPattern: [0, 180, 120, 180],
    lightColor: '#0F5C55',
  });
}

export async function requestNotificationPermission(): Promise<boolean> {
  ensureNotificationsConfigured();
  const current = await getPermissionsAsync();
  if (current.granted) return true;
  const requested = await requestPermissionsAsync();
  return requested.granted;
}

export function getDailyPulseConfig(): DailyPulseConfig {
  const raw = appStorage.getString(PULSE_CONFIG_KEY);
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as Partial<DailyPulseConfig>;
      return {
        enabled: Boolean(parsed.enabled),
        userDisabled: Boolean(parsed.userDisabled),
        hour: typeof parsed.hour === 'number' ? Math.max(0, Math.min(23, parsed.hour)) : 9,
        minute: typeof parsed.minute === 'number' ? Math.max(0, Math.min(59, parsed.minute)) : 0,
        notificationId: typeof parsed.notificationId === 'string' ? parsed.notificationId : undefined,
        timezoneSignature:
          typeof parsed.timezoneSignature === 'string' ? parsed.timezoneSignature : undefined,
        lastContentHash:
          typeof parsed.lastContentHash === 'string' ? parsed.lastContentHash : undefined,
      };
    } catch {
      // Ignore malformed storage
    }
  }
  return { enabled: false, userDisabled: false, hour: 9, minute: 0 };
}

function saveDailyPulseConfig(config: DailyPulseConfig): void {
  appStorage.setString(PULSE_CONFIG_KEY, JSON.stringify(config));
}

async function cancelExistingDailyPulseNotifications(previousId?: string): Promise<void> {
  if (previousId) {
    await cancelScheduledNotificationAsync(previousId).catch(() => undefined);
  }
  await cancelScheduledNotificationAsync(DAILY_PULSE_NOTIFICATION_ID).catch(() => undefined);

  if (typeof getAllScheduledNotificationsAsync === 'function') {
    const all = await getAllScheduledNotificationsAsync().catch(() => []);
    for (const req of all) {
      const title = req.content?.title ?? '';
      if (
        req.identifier === DAILY_PULSE_NOTIFICATION_ID ||
        title.startsWith('Lumen Daily Money Pulse') ||
        title.startsWith('Daily Money Pulse')
      ) {
        await cancelScheduledNotificationAsync(req.identifier).catch(() => undefined);
      }
    }
  }
}

export async function scheduleDailyPulse(params: {
  hour: number;
  minute: number;
  title?: string;
  body?: string;
  safeDailyFormatted?: string;
  tip?: string;
  contentHash?: string;
}): Promise<DailyPulseConfig> {
  const granted = await requestNotificationPermission();
  if (!granted) {
    throw new Error('Notification permission denied. Enable notifications in Android Settings.');
  }
  await ensureChannel();

  const existing = getDailyPulseConfig();
  await cancelExistingDailyPulseNotifications(existing.notificationId);

  const title =
    params.title ??
    `Lumen Daily Money Pulse · ${params.safeDailyFormatted ?? ''} safe today`.trim();
  const body = params.body ?? params.tip ?? 'Check your daily budget in Lumen.';
  const timezoneSignature = getLocalTimezoneSignature();
  const contentHash = params.contentHash ?? `${title}|${body}`;

  const notificationId = await scheduleNotificationAsync({
    identifier: DAILY_PULSE_NOTIFICATION_ID,
    content: {
      title,
      body,
      sound: true,
    },
    trigger: {
      type: SchedulableTriggerInputTypes.DAILY,
      channelId: CHANNEL_ID,
      hour: params.hour,
      minute: params.minute,
    },
  });

  const next: DailyPulseConfig = {
    enabled: true,
    userDisabled: false,
    hour: params.hour,
    minute: params.minute,
    notificationId,
    timezoneSignature,
    lastContentHash: contentHash,
  };
  saveDailyPulseConfig(next);
  return next;
}

/**
 * Quietly refreshes the scheduled Daily Money Pulse when enabled (or auto-enables at 9:00 AM
 * if permission is already granted and the user has not paused it) whenever financial data,
 * timezone, or permissions change — preventing stale numbers and duplicate alarms.
 */
export async function syncDailyPulseSchedule(params: {
  message: DailyPulseMessage;
}): Promise<DailyPulseConfig> {
  const existing = getDailyPulseConfig();
  if (existing.userDisabled) {
    return existing;
  }

  const perm = await getPermissionsAsync();
  if (!perm.granted) {
    return existing;
  }

  const timezoneSignature = getLocalTimezoneSignature();
  if (
    existing.enabled &&
    Boolean(existing.notificationId) &&
    existing.timezoneSignature === timezoneSignature &&
    existing.lastContentHash === params.message.contentHash
  ) {
    return existing;
  }

  await ensureChannel();
  await cancelExistingDailyPulseNotifications(existing.notificationId);

  const notificationId = await scheduleNotificationAsync({
    identifier: DAILY_PULSE_NOTIFICATION_ID,
    content: {
      title: params.message.title,
      body: params.message.body,
      sound: true,
    },
    trigger: {
      type: SchedulableTriggerInputTypes.DAILY,
      channelId: CHANNEL_ID,
      hour: existing.hour,
      minute: existing.minute,
    },
  });

  const next: DailyPulseConfig = {
    enabled: true,
    userDisabled: false,
    hour: existing.hour,
    minute: existing.minute,
    notificationId,
    timezoneSignature,
    lastContentHash: params.message.contentHash,
  };
  saveDailyPulseConfig(next);
  return next;
}

export async function disableDailyPulse(): Promise<DailyPulseConfig> {
  const existing = getDailyPulseConfig();
  await cancelExistingDailyPulseNotifications(existing.notificationId);
  const next: DailyPulseConfig = {
    enabled: false,
    userDisabled: true,
    hour: existing.hour,
    minute: existing.minute,
  };
  saveDailyPulseConfig(next);
  return next;
}

export async function sendTestDailyPulse(
  titleOrSafeDaily: string,
  bodyOrTip: string
): Promise<void> {
  const granted = await requestNotificationPermission();
  if (!granted) {
    throw new Error('Notification permission denied. Enable notifications in Android Settings.');
  }
  await ensureChannel();

  const title =
    titleOrSafeDaily.startsWith('Lumen')
      ? titleOrSafeDaily
      : `Lumen Pulse · ${titleOrSafeDaily} safe today`;

  await scheduleNotificationAsync({
    content: {
      title,
      body: bodyOrTip,
      sound: true,
    },
    trigger: {
      type: SchedulableTriggerInputTypes.TIME_INTERVAL,
      channelId: CHANNEL_ID,
      seconds: 2,
    },
  });
}

function readSubscriptionReminderMap(): Record<string, string> {
  const raw = appStorage.getString(SUB_REMINDERS_KEY);
  if (!raw) return {};
  try {
    return JSON.parse(raw) as Record<string, string>;
  } catch {
    return {};
  }
}

export function getScheduledSubscriptionIds(): Record<string, string> {
  return readSubscriptionReminderMap();
}

export async function toggleSubscriptionReminder(
  candidate: SubscriptionCandidate,
  currency: CurrencyMeta
): Promise<Record<string, string>> {
  const map = readSubscriptionReminderMap();
  const existingId = map[candidate.id];

  if (existingId) {
    await cancelScheduledNotificationAsync(existingId).catch(() => undefined);
    delete map[candidate.id];
    appStorage.setString(SUB_REMINDERS_KEY, JSON.stringify(map));
    return map;
  }

  const granted = await requestNotificationPermission();
  if (!granted) {
    throw new Error('Notification permission denied. Enable notifications in Android Settings.');
  }
  await ensureChannel();

  const oneDayBefore = candidate.nextExpectedDateMs - 24 * 60 * 60 * 1000;
  const triggerDate = new Date(Math.max(Date.now() + 60_000, oneDayBefore));
  const formattedAmt = formatCurrencyAmount(
    candidate.averageAmountMinor,
    currency.symbol,
    currency.minorMultiplier
  );

  const scheduledId = await scheduleNotificationAsync({
    content: {
      title: `Upcoming ${candidate.cadence} charge: ${candidate.merchant}`,
      body: `Expected around ${formattedAmt}. Check before renewal.`,
      sound: true,
    },
    trigger: {
      type: SchedulableTriggerInputTypes.DATE,
      channelId: CHANNEL_ID,
      date: triggerDate,
    },
  });

  map[candidate.id] = scheduledId;
  appStorage.setString(SUB_REMINDERS_KEY, JSON.stringify(map));
  return map;
}

function readRecurringReminderMap(): Record<string, string> {
  const raw = appStorage.getString(RECURRING_REMINDERS_KEY);
  if (!raw) return {};
  try {
    return JSON.parse(raw) as Record<string, string>;
  } catch {
    return {};
  }
}

export async function cancelRecurringBillReminder(recurringId: string): Promise<void> {
  const map = readRecurringReminderMap();
  const existingId = map[recurringId];
  if (existingId) {
    await cancelScheduledNotificationAsync(existingId).catch(() => undefined);
    delete map[recurringId];
    appStorage.setString(RECURRING_REMINDERS_KEY, JSON.stringify(map));
  }
}

export async function clearAllRecurringBillReminders(): Promise<void> {
  const map = readRecurringReminderMap();
  for (const notificationId of Object.values(map)) {
    await cancelScheduledNotificationAsync(notificationId).catch(() => undefined);
  }
  appStorage.remove(RECURRING_REMINDERS_KEY);
}

/**
 * Schedules a local reminder 1 day before an active recurring bill's nextDueDate.
 */
export async function syncRecurringBillReminder(
  item: RecurringItem,
  currency: CurrencyMeta,
  options: { promptPermission?: boolean } = {}
): Promise<void> {
  await cancelRecurringBillReminder(item.id);
  if (!item.active || item.type !== 'expense') {
    return;
  }

  const perms = await getPermissionsAsync();
  let granted = perms.granted;
  if (!granted && options.promptPermission) {
    granted = await requestNotificationPermission();
  }
  if (!granted) {
    return;
  }

  await ensureChannel();

  const rawDue = item.nextDueDate as unknown;
  const due =
    rawDue instanceof Date
      ? rawDue
      : typeof (rawDue as { toDate?: () => Date })?.toDate === 'function'
        ? (rawDue as { toDate: () => Date }).toDate()
        : new Date();
  const oneDayBeforeMorning = new Date(
    due.getFullYear(),
    due.getMonth(),
    due.getDate() - 1,
    9,
    0,
    0,
    0
  );
  const dueDayEnd = new Date(due.getFullYear(), due.getMonth(), due.getDate(), 23, 59, 59, 999);
  if (dueDayEnd.getTime() <= Date.now()) {
    return;
  }

  const triggerDate =
    oneDayBeforeMorning.getTime() > Date.now()
      ? oneDayBeforeMorning
      : new Date(Date.now() + 60_000);

  const formattedAmt = formatCurrencyAmount(
    item.amount,
    currency.symbol,
    currency.minorMultiplier
  );

  const scheduledId = await scheduleNotificationAsync({
    content: {
      title: `Bill due tomorrow: ${item.name}`,
      body: `${formattedAmt} (${item.frequency}) is due soon.`,
      sound: true,
    },
    trigger: {
      type: SchedulableTriggerInputTypes.DATE,
      channelId: CHANNEL_ID,
      date: triggerDate,
    },
  });

  const map = readRecurringReminderMap();
  map[item.id] = scheduledId;
  appStorage.setString(RECURRING_REMINDERS_KEY, JSON.stringify(map));
}

function readEventReminderMap(): Record<string, string> {
  const raw = appStorage.getString(EVENT_REMINDERS_KEY);
  if (!raw) return {};
  try {
    return JSON.parse(raw) as Record<string, string>;
  } catch {
    return {};
  }
}

export async function cancelSeasonEventReminder(eventId: string): Promise<void> {
  const map = readEventReminderMap();
  const existingId = map[eventId];
  if (existingId) {
    await cancelScheduledNotificationAsync(existingId).catch(() => undefined);
    delete map[eventId];
    appStorage.setString(EVENT_REMINDERS_KEY, JSON.stringify(map));
  }
}

export async function clearAllSeasonEventReminders(): Promise<void> {
  const map = readEventReminderMap();
  for (const notificationId of Object.values(map)) {
    await cancelScheduledNotificationAsync(notificationId).catch(() => undefined);
  }
  appStorage.remove(EVENT_REMINDERS_KEY);
}

/**
 * Schedules a local reminder 30 days before a Season Planner event.
 */
export async function syncSeasonEventReminder(
  event: SeasonEvent,
  currency: CurrencyMeta,
  options: { promptPermission?: boolean } = {}
): Promise<void> {
  await cancelSeasonEventReminder(event.id);

  const perms = await getPermissionsAsync();
  let granted = perms.granted;
  if (!granted && options.promptPermission) {
    granted = await requestNotificationPermission();
  }
  if (!granted) {
    return;
  }

  await ensureChannel();

  const rawDate = event.date as unknown;
  const eventDate =
    rawDate instanceof Date
      ? rawDate
      : typeof (rawDate as { toDate?: () => Date })?.toDate === 'function'
        ? (rawDate as { toDate: () => Date }).toDate()
        : new Date();

  const eventDayEnd = new Date(
    eventDate.getFullYear(),
    eventDate.getMonth(),
    eventDate.getDate(),
    23,
    59,
    59,
    999
  );
  if (eventDayEnd.getTime() <= Date.now()) {
    return;
  }

  const thirtyDaysBefore = new Date(
    eventDate.getFullYear(),
    eventDate.getMonth(),
    eventDate.getDate() - 30,
    9,
    0,
    0,
    0
  );
  const triggerDate =
    thirtyDaysBefore.getTime() > Date.now()
      ? thirtyDaysBefore
      : new Date(Date.now() + 60_000);

  const remainingMinor = Math.max(0, event.expectedCost - event.alreadySaved);
  const remainingFormatted = formatCurrencyAmount(
    remainingMinor,
    currency.symbol,
    currency.minorMultiplier
  );

  const scheduledId = await scheduleNotificationAsync({
    content: {
      title: `Season Planner · ${event.name} in 30 days`,
      body:
        remainingMinor > 0
          ? `${remainingFormatted} left to reach your target.`
          : 'You have saved the full amount for this event.',
      sound: true,
    },
    trigger: {
      type: SchedulableTriggerInputTypes.DATE,
      channelId: CHANNEL_ID,
      date: triggerDate,
    },
  });

  const map = readEventReminderMap();
  map[event.id] = scheduledId;
  appStorage.setString(EVENT_REMINDERS_KEY, JSON.stringify(map));
}
