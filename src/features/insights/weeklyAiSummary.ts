import { z } from 'zod';

import {
  generateStructuredJson,
  getCachedAiValue,
  setCachedAiValue,
  useGeminiKeyStore,
} from '@/lib/ai';
import type { GeminiSchemaNode } from '@/lib/ai/schemas';
import { formatCurrencyAmount } from '@/lib/utils/date';
import type { CurrencyMeta } from '@/types/finance';
import type { WeeklyAiSummary } from './analyticsTypes';

const WEEKLY_SUMMARY_PREFIX = 'lumen.ai.weekly_summary.v1';
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

const clampedBriefField = (maxLen: number) =>
  z
    .string()
    .transform((v) => {
      const clean = v.trim();
      return clean.length > maxLen ? `${clean.slice(0, maxLen - 1)}…` : clean;
    })
    .refine((v) => v.length >= 8, 'Briefing field is too short');

const WeeklySummarySchema = z.object({
  observation: clampedBriefField(220),
  whyItMatters: clampedBriefField(220),
  action: clampedBriefField(200),
});

function buildWeeklySchema(): GeminiSchemaNode {
  return {
    type: 'OBJECT',
    required: ['observation', 'whyItMatters', 'action'],
    properties: {
      observation: { type: 'STRING' },
      whyItMatters: { type: 'STRING' },
      action: { type: 'STRING' },
    },
  };
}

export function getIsoWeekKey(now: Date = new Date()): string {
  const date = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
  const dayNum = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((date.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${date.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

export function getCachedWeeklySummary(weekKey: string = getIsoWeekKey()): WeeklyAiSummary | null {
  return getCachedAiValue<WeeklyAiSummary>(`${WEEKLY_SUMMARY_PREFIX}:${weekKey}`, SEVEN_DAYS_MS);
}

export function buildLocalWeeklySummary(params: {
  weekKey: string;
  monthSpentMinor: number;
  prevMonthSpentMinor: number;
  topCategoryName: string;
  topCategoryMinor: number;
  currency: CurrencyMeta;
}): WeeklyAiSummary {
  const fmt = (minor: number) =>
    formatCurrencyAmount(minor, params.currency.symbol, params.currency.minorMultiplier);

  if (params.monthSpentMinor <= 0) {
    return {
      weekKey: params.weekKey,
      generatedAtMs: Date.now(),
      observation: 'No spending logged yet this month for a weekly benchmark.',
      whyItMatters: 'Capturing even quick cash or UPI expenses establishes an accurate baseline.',
      action: 'Use Magic Log on Home once today to kick off your weekly briefing.',
      source: 'local',
    };
  }

  const pctDelta =
    params.prevMonthSpentMinor > 0
      ? Math.round(((params.monthSpentMinor - params.prevMonthSpentMinor) / params.prevMonthSpentMinor) * 100)
      : null;

  return {
    weekKey: params.weekKey,
    generatedAtMs: Date.now(),
    observation:
      pctDelta !== null && pctDelta > 0
        ? `Spending is pacing ${pctDelta}% above last month, led by ${params.topCategoryName} (${fmt(params.topCategoryMinor)}).`
        : `${params.topCategoryName} leads your month at ${fmt(params.topCategoryMinor)} out of ${fmt(params.monthSpentMinor)} spent.`,
    whyItMatters: 'Weekly check-ins catch drift early while you still have days left to adjust.',
    action: `Set aside 10 minutes today to trim ${params.topCategoryName} by ~10% this week.`,
    source: 'local',
  };
}

export async function generateWeeklyAiSummary(params: {
  monthSpentMinor: number;
  prevMonthSpentMinor: number;
  budgetMinor: number;
  topCategoriesText: string;
  currency: CurrencyMeta;
  forceRefresh?: boolean;
}): Promise<WeeklyAiSummary> {
  const weekKey = getIsoWeekKey();
  const cacheKey = `${WEEKLY_SUMMARY_PREFIX}:${weekKey}`;

  if (!params.forceRefresh) {
    const cached = getCachedAiValue<WeeklyAiSummary>(cacheKey, SEVEN_DAYS_MS);
    if (cached) {
      return cached;
    }
  }

  if (!useGeminiKeyStore.getState().hasKey) {
    throw new Error('Add your Gemini API key in Settings to unlock AI weekly summaries.');
  }

  const fmt = (minor: number) =>
    formatCurrencyAmount(minor, params.currency.symbol, params.currency.minorMultiplier);

  const result = await generateStructuredJson({
    systemInstruction:
      'You are Luma, a calm financial analyst. Produce ONE crisp weekly briefing with observation, whyItMatters, and a concrete suggested action using ONLY the exact numbers provided below. Never invent or modify figures. Avoid generic praise.',
    responseSchema: buildWeeklySchema(),
    parts: [
      {
        text: [
          `ISO Week: ${weekKey}`,
          `Spent this month: ${fmt(params.monthSpentMinor)}`,
          `Last month total: ${fmt(params.prevMonthSpentMinor)}`,
          `Monthly budget: ${params.budgetMinor > 0 ? fmt(params.budgetMinor) : 'Not set'}`,
          `Top categories: ${params.topCategoriesText || 'None yet'}`,
        ].join('\n'),
      },
    ],
    validator: WeeklySummarySchema,
  });

  const saved: WeeklyAiSummary = {
    weekKey,
    generatedAtMs: Date.now(),
    observation: result.observation,
    whyItMatters: result.whyItMatters,
    action: result.action,
    source: 'ai',
  };
  setCachedAiValue(cacheKey, saved);
  return saved;
}
