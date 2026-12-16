import {
  AndroidImportance,
  cancelScheduledNotificationAsync,
  getPermissionsAsync,
  requestPermissionsAsync,
  SchedulableTriggerInputTypes,
  scheduleNotificationAsync,
  setNotificationChannelAsync,
  setNotificationHandler,
} from 'expo-notifications';

import type { SubscriptionCandidate } from '@/features/insights/analyticsTypes';
import { appStorage } from '@/lib/storage';
import { formatCurrencyAmount } from '@/lib/utils/date';
import type { CurrencyMeta } from '@/types/finance';

const CHANNEL_ID = 'lumen-reminders';
const PULSE_CONFIG_KEY = 'lumen.notifications.daily_pulse.v1';
const SUB_REMINDERS_KEY = 'lumen.notifications.sub_reminders.v1';

let handlerConfigured = false;

export interface DailyPulseConfig {
  enabled: boolean;
  hour: number;
  minute: number;
  notificationId?: string;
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
        hour: typeof parsed.hour === 'number' ? Math.max(0, Math.min(23, parsed.hour)) : 9,
        minute: typeof parsed.minute === 'number' ? Math.max(0, Math.min(59, parsed.minute)) : 0,
        notificationId: typeof parsed.notificationId === 'string' ? parsed.notificationId : undefined,
      };
    } catch {
      // Ignore malformed storage
    }
  }
  return { enabled: false, hour: 9, minute: 0 };
}

function saveDailyPulseConfig(config: DailyPulseConfig): void {
  appStorage.setString(PULSE_CONFIG_KEY, JSON.stringify(config));
}

export async function scheduleDailyPulse(params: {
  hour: number;
  minute: number;
  safeDailyFormatted: string;
  tip: string;
}): Promise<DailyPulseConfig> {
  const granted = await requestNotificationPermission();
  if (!granted) {
    throw new Error('Notification permission denied. Enable notifications in Android Settings.');
  }
  await ensureChannel();

  const existing = getDailyPulseConfig();
  if (existing.notificationId) {
    await cancelScheduledNotificationAsync(existing.notificationId).catch(() => undefined);
  }

  const notificationId = await scheduleNotificationAsync({
    content: {
      title: `Daily Money Pulse · ${params.safeDailyFormatted} safe today`,
      body: params.tip,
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
    hour: params.hour,
    minute: params.minute,
    notificationId,
  };
  saveDailyPulseConfig(next);
  return next;
}

export async function disableDailyPulse(): Promise<DailyPulseConfig> {
  const existing = getDailyPulseConfig();
  if (existing.notificationId) {
    await cancelScheduledNotificationAsync(existing.notificationId).catch(() => undefined);
  }
  const next: DailyPulseConfig = {
    enabled: false,
    hour: existing.hour,
    minute: existing.minute,
  };
  saveDailyPulseConfig(next);
  return next;
}

export async function sendTestDailyPulse(
  safeDailyFormatted: string,
  tip: string
): Promise<void> {
  const granted = await requestNotificationPermission();
  if (!granted) {
    throw new Error('Notification permission denied. Enable notifications in Android Settings.');
  }
  await ensureChannel();

  await scheduleNotificationAsync({
    content: {
      title: `Lumen Pulse · ${safeDailyFormatted} safe today`,
      body: tip,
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
