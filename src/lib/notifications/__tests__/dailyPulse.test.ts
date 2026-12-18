import {
  getAllScheduledNotificationsAsync,
  getPermissionsAsync,
  scheduleNotificationAsync,
} from 'expo-notifications';

import { computeThirtyDayBudgetMetrics } from '@/features/budgets/budgetMath';
import {
  buildDailyPulseMessage,
  DAILY_PULSE_NOTIFICATION_ID,
  disableDailyPulse,
  getDailyPulseConfig,
  scheduleDailyPulse,
  syncDailyPulseSchedule,
} from '@/lib/notifications/dailyPulse';
import { appStorage } from '@/lib/storage';
import { CURRENCY_MAP, type Category } from '@/types/finance';

const CATEGORIES: Category[] = [
  { id: 'food', name: 'Food', emoji: '🍔', color: '#0F5C55', isDefault: true },
  { id: 'transport', name: 'Transport', emoji: '🚕', color: '#3A7D76', isDefault: true },
];

describe('Daily Money Pulse at 9:00 AM', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    appStorage.remove('lumen.notifications.daily_pulse.v1');
  });

  it('builds fresh content with today available allowance, cycle spend, remaining budget, and specific tip', () => {
    const metrics = computeThirtyDayBudgetMetrics({
      monthlyBudgetMinor: 500_000, // ₹5,000
      cycleStartKey: '2026-12-01',
      transactions: [
        { amount: 180_000, type: 'expense', categoryId: 'food', date: new Date(2026, 11, 2) },
        { amount: 60_000, type: 'expense', categoryId: 'transport', date: new Date(2026, 11, 3) },
      ],
      now: new Date(2026, 11, 16), // Day 16 -> cumAlloc(16) = 266,667; spent = 240,000 -> today = 26,667 (₹266.67)
    });

    const msg = buildDailyPulseMessage({
      metrics,
      currency: CURRENCY_MAP.INR,
      categories: CATEGORIES,
    });

    expect(msg.title).toBe('Lumen Daily Money Pulse');
    expect(msg.body).toContain('₹266.67 available to spend today');
    expect(msg.body).toContain('₹2,400');
    expect(msg.body).toContain('₹5,000');
    expect(msg.body).toContain('₹2,600 remaining');
    expect(msg.body).toContain('Food');
  });

  it('reports ₹0 available when overspent and gives recovery tip', () => {
    const metrics = computeThirtyDayBudgetMetrics({
      monthlyBudgetMinor: 500_000,
      cycleStartKey: '2026-12-01',
      transactions: [
        { amount: 40_000, type: 'expense', categoryId: 'food', date: new Date(2026, 11, 1) },
      ],
      now: new Date(2026, 11, 2),
    });

    const msg = buildDailyPulseMessage({
      metrics,
      currency: CURRENCY_MAP.INR,
      categories: CATEGORIES,
    });

    expect(msg.body).toContain('₹0 available to spend today');
    expect(msg.body).toContain('Overspending');
  });

  it('schedules once daily at 9:00 AM without creating duplicate alarms', async () => {
    (getAllScheduledNotificationsAsync as jest.Mock).mockResolvedValue([
      { identifier: DAILY_PULSE_NOTIFICATION_ID, content: { title: 'Lumen Daily Money Pulse' } },
    ]);

    const cfg = await scheduleDailyPulse({
      hour: 9,
      minute: 0,
      title: 'Lumen Daily Money Pulse',
      body: 'Fresh message',
    });

    expect(cfg.enabled).toBe(true);
    expect(cfg.hour).toBe(9);
    expect(cfg.minute).toBe(0);
    expect(scheduleNotificationAsync).toHaveBeenCalledTimes(1);
    const call = (scheduleNotificationAsync as jest.Mock).mock.calls[0]?.[0];
    expect(call.identifier).toBe(DAILY_PULSE_NOTIFICATION_ID);
    expect(call.trigger).toMatchObject({ type: 'daily', hour: 9, minute: 0 });
  });

  it('reschedules only when financial content or timezone changes and respects userDisabled', async () => {
    const metrics = computeThirtyDayBudgetMetrics({
      monthlyBudgetMinor: 500_000,
      cycleStartKey: '2026-12-01',
      transactions: [],
      now: new Date(2026, 11, 1),
    });
    const msg1 = buildDailyPulseMessage({
      metrics,
      currency: CURRENCY_MAP.INR,
      categories: CATEGORIES,
    });

    await syncDailyPulseSchedule({ message: msg1 });
    expect(scheduleNotificationAsync).toHaveBeenCalledTimes(1);

    // Same hash & timezone -> no duplicate reschedule
    await syncDailyPulseSchedule({ message: msg1 });
    expect(scheduleNotificationAsync).toHaveBeenCalledTimes(1);

    // New transaction changes message -> reschedules fresh content
    const metrics2 = computeThirtyDayBudgetMetrics({
      monthlyBudgetMinor: 500_000,
      cycleStartKey: '2026-12-01',
      transactions: [{ amount: 5_000, type: 'expense', categoryId: 'food', date: new Date(2026, 11, 1) }],
      now: new Date(2026, 11, 1),
    });
    const msg2 = buildDailyPulseMessage({
      metrics: metrics2,
      currency: CURRENCY_MAP.INR,
      categories: CATEGORIES,
    });
    await syncDailyPulseSchedule({ message: msg2 });
    expect(scheduleNotificationAsync).toHaveBeenCalledTimes(2);

    // Disable -> never auto-reschedules
    await disableDailyPulse();
    expect(getDailyPulseConfig().userDisabled).toBe(true);
    await syncDailyPulseSchedule({ message: msg2 });
    expect(scheduleNotificationAsync).toHaveBeenCalledTimes(2);

    // Permission denied -> skips safely
    appStorage.remove('lumen.notifications.daily_pulse.v1');
    (getPermissionsAsync as jest.Mock).mockResolvedValueOnce({ granted: false });
    await syncDailyPulseSchedule({ message: msg2 });
    expect(scheduleNotificationAsync).toHaveBeenCalledTimes(2);
  });
});
