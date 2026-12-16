import { Timestamp } from '@react-native-firebase/firestore';
import { scheduleNotificationAsync } from 'expo-notifications';

import {
  EVENT_NAME_PRESETS,
  computeEventSetAsideMetrics,
} from '@/features/events/eventMath';
import {
  computeAverageMonthlySaving,
  evaluatePurchaseCheck,
} from '@/features/purchase-check/purchaseMath';
import {
  GEMINI_API_TERMS_URL,
  GEMINI_PRIVACY_NOTICE_TEXT,
  acknowledgeGeminiPrivacy,
  hydrateGeminiKeyStatus,
  resetGeminiPrivacyAck,
  saveGeminiApiKey,
  useGeminiKeyStore,
} from '@/lib/ai';
import { syncSeasonEventReminder } from '@/lib/notifications/dailyPulse';
import type { CurrencyMeta, Goal, MonthlySummary, SeasonEvent } from '@/types/finance';

const INR: CurrencyMeta = { code: 'INR', symbol: '₹', name: 'Indian Rupee', minorMultiplier: 100 };

describe('Phase 11 privacy notice, purchase check, and season planner', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    resetGeminiPrivacyAck();
  });

  test('A: Gemini privacy notice text/URL and one-time acknowledgment gate even existing saved keys', async () => {
    expect(GEMINI_PRIVACY_NOTICE_TEXT).toBe(
      'On the free tier, Google may use what you send to improve its products, and human reviewers may read it. Do not send card numbers or other sensitive details.'
    );
    expect(GEMINI_API_TERMS_URL).toContain('ai.google.dev');

    // Simulate a user who already saved a key before Phase 11
    await saveGeminiApiKey('AIzaSyExistingUser1234');
    await hydrateGeminiKeyStatus();
    expect(useGeminiKeyStore.getState().hasKey).toBe(true);
    expect(useGeminiKeyStore.getState().privacyAck).toBe(false);

    acknowledgeGeminiPrivacy();
    expect(useGeminiKeyStore.getState().privacyAck).toBe(true);

    // Survives re-hydration
    await hydrateGeminiKeyStatus();
    expect(useGeminiKeyStore.getState().privacyAck).toBe(true);
  });

  test('B: Should I buy this? calculates safe-to-spend, liquid balances, work hours, goal delay, and verdicts', () => {
    const goal: Goal = {
      id: 'g1',
      name: 'Trip',
      emoji: '🏖️',
      target: 5_000_000,
      saved: 1_000_000,
      deadline: null,
      hasPendingWrites: false,
    };

    const summaries: MonthlySummary[] = [
      { id: '2026-11', totalIncome: 8_000_000, totalSpent: 5_000_000, byCategory: {}, hasPendingWrites: false },
      { id: '2026-10', totalIncome: 8_000_000, totalSpent: 5_000_000, byCategory: {}, hasPendingWrites: false },
    ];
    const avgSaving = computeAverageMonthlySaving(summaries);
    expect(avgSaving).toBe(3_000_000); // ₹30,000/month

    // Comfortable purchase: ₹3,000 when ₹20,000 budget & ₹25,000 liquid remain
    const comfortable = evaluatePurchaseCheck({
      itemName: 'Shoes',
      priceMinor: 300_000,
      budgetMinor: 3_000_000,
      spentMinor: 1_000_000,
      unpaidBillsMinor: 0,
      daysLeft: 10,
      currency: INR,
      balances: { bank: 2_000_000, cash: 500_000 },
      monthlyIncomeMinor: 8_000_000, // ₹80,000 / 160 = ₹500/hr -> 6 hrs
      avgMonthlySavingMinor: avgSaving,
      selectedGoal: goal,
    });
    expect(comfortable.verdict).toBe('Comfortable');
    expect(comfortable.beforeSafeDailyMajor).toBe(2000);
    expect(comfortable.afterSafeDailyMajor).toBe(1700);
    expect(comfortable.afterLiquidAfterBillsMinor).toBe(2_200_000);
    expect(comfortable.workHours).toBe(6);
    expect(comfortable.goalDelayDays).toBe(3); // 3000 / 30000 * 30 = 3 days

    // Tight purchase: uses > 50% of remaining budget
    const tight = evaluatePurchaseCheck({
      itemName: 'Monitor',
      priceMinor: 1_200_000,
      budgetMinor: 3_000_000,
      spentMinor: 1_000_000,
      unpaidBillsMinor: 0,
      daysLeft: 10,
      currency: INR,
      balances: { bank: 3_000_000, cash: 0 },
      monthlyIncomeMinor: 8_000_000,
      avgMonthlySavingMinor: 0, // <= 0 -> goalDelayDays omitted (null)
      selectedGoal: goal,
    });
    expect(tight.verdict).toBe('Tight');
    expect(tight.goalDelayDays).toBeNull();

    // Not now: exceeds Bank + Cash after upcoming bills
    const notNow = evaluatePurchaseCheck({
      itemName: 'Phone',
      priceMinor: 2_500_000,
      budgetMinor: 5_000_000,
      spentMinor: 0,
      unpaidBillsMinor: 1_000_000,
      daysLeft: 10,
      currency: INR,
      balances: { bank: 2_000_000, cash: 200_000 }, // 22k - 10k bills = 12k < 25k
      monthlyIncomeMinor: 8_000_000,
    });
    expect(notNow.verdict).toBe('Not now');
    expect(notNow.afterLiquidAfterBillsMinor).toBe(-1_300_000);
  });

  test('C: Season planner calculates weekly set-aside, includes presets, and schedules 30-day reminder', async () => {
    expect(EVENT_NAME_PRESETS).toEqual(['Eid', 'Wedding', 'Winter']);

    const now = new Date(2026, 11, 16, 12, 0, 0);
    const eventDate = new Date(2027, 0, 27, 12, 0, 0); // 42 days = 6 weeks later
    const metrics = computeEventSetAsideMetrics(eventDate, 3_000_000, 600_000, now);
    expect(metrics.remainingMinor).toBe(2_400_000);
    expect(metrics.weeksUntil).toBe(6);
    expect(metrics.weeklySetAsideMinor).toBe(400_000);
    expect(metrics.isPast).toBe(false);

    const futureDate = new Date(Date.now() + 60 * 24 * 60 * 60 * 1000);
    const ev: SeasonEvent = {
      id: 'ev_eid',
      name: 'Eid',
      date: { toDate: () => futureDate } as unknown as Timestamp,
      expectedCost: 2_000_000,
      alreadySaved: 500_000,
      hasPendingWrites: false,
    };

    await syncSeasonEventReminder(ev, INR);
    expect(scheduleNotificationAsync).toHaveBeenCalledTimes(1);
    const callArg = (scheduleNotificationAsync as jest.Mock).mock.calls[0]?.[0];
    expect(callArg.content.title).toContain('Eid');
    const triggerMs = (callArg.trigger.date as Date).getTime();
    const diffDays = Math.round((futureDate.getTime() - triggerMs) / (24 * 60 * 60 * 1000));
    expect(diffDays).toBeGreaterThanOrEqual(29);
    expect(diffDays).toBeLessThanOrEqual(31);
  });
});
