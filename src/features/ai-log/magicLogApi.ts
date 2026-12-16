import {
  buildMagicLogGeminiSchema,
  generateStructuredJson,
  hashAiInput,
  lookupMerchantCategory,
  MagicLogOutputSchema,
  matchKnownMerchantInText,
  type AiExtractedExpense,
} from '@/lib/ai';
import { getDayKey } from '@/lib/utils/date';
import type { Category } from '@/types/finance';

function parseIsoDateParts(dateIso: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateIso);
  if (!match) {
    return new Date();
  }
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  return new Date(year, month, day, 12, 0, 0, 0);
}

export function isoDateToLocalDate(dateIso: string): Date {
  return parseIsoDateParts(dateIso);
}

export function formatAiRelativeDate(dateIso: string, now: Date = new Date()): string {
  const todayIso = getDayKey(now);
  if (dateIso === todayIso) {
    return 'Today';
  }
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (dateIso === getDayKey(yesterday)) {
    return 'Yesterday';
  }
  const parsed = parseIsoDateParts(dateIso);
  return parsed.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

/**
 * Attempts a zero-AI deterministic parse when a single expense references a known learned merchant.
 */
export function tryParseLocalLearnedExpense(
  rawText: string,
  categories: readonly Category[],
  merchantMap?: Record<string, string>,
  now: Date = new Date()
): AiExtractedExpense | null {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return null;
  }

  // Defer multi-item sentences to Gemini for accurate splitting.
  if (/\b(and|aur)\b|,|&/i.test(trimmed)) {
    return null;
  }

  const matched = matchKnownMerchantInText(trimmed, categories, merchantMap);
  if (!matched) {
    return null;
  }

  const amountMatch = /(?<![\d.])(\d+(?:[.,]\d{1,2})?)\s*(k)?\b/i.exec(trimmed);
  if (!amountMatch) {
    return null;
  }

  const rawNum = Number((amountMatch[1] ?? '').replace(/,/g, ''));
  if (!Number.isFinite(rawNum) || rawNum <= 0) {
    return null;
  }
  const multiplier = amountMatch[2] ? 1000 : 1;
  const amountMajor = Math.round(rawNum * multiplier * 100) / 100;

  const isIncome =
    matched.categoryId === 'income' ||
    /\b(salary|got|received|credited|refund|cashback|mila|aaya)\b/i.test(trimmed);

  const isYesterday = /\b(yesterday|kal)\b/i.test(trimmed);
  const targetDate = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() - (isYesterday ? 1 : 0)
  );

  return {
    amountMajor,
    type: isIncome ? 'income' : 'expense',
    categoryId: matched.categoryId,
    merchant: matched.merchant,
    dateIso: getDayKey(targetDate),
    note: trimmed,
    confidence: 0.96,
    learnedFromMemory: true,
  };
}

function buildMagicLogSystemPrompt(categories: readonly Category[], todayIso: string): string {
  const categoryList = categories.map((c) => `- "${c.id}": ${c.name} ${c.emoji}`).join('\n');
  return [
    'You are Lumen, a crisp expense parser for English and Hinglish financial notes.',
    `Today local date is ${todayIso}. Resolve relative words ("today", "aaj", "yesterday", "kal") accurately.`,
    'Split multi-expense inputs into separate items in the items array.',
    'Expand shorthand like "50k" -> 50000, "2.5k" -> 2500.',
    'Use ONLY one of these categoryId values:',
    categoryList,
    'If the input clearly indicates incoming money (salary, refund, cashback, received, got, mila), set type="income" and categoryId="income" if available.',
    'Keep merchant short and clean (e.g. "Biryani", "Blue Tokai", "Uber"). Put brief context in note.',
  ].join('\n');
}

/**
 * Parses natural-language English/Hinglish expense text using merchantMemory first, then Gemini AI Logic.
 */
export async function parseMagicLog(
  rawText: string,
  categories: readonly Category[],
  now: Date = new Date()
): Promise<AiExtractedExpense[]> {
  const trimmed = rawText.trim();
  if (!trimmed) {
    throw new Error('Type or speak an expense first.');
  }

  const localShortcut = tryParseLocalLearnedExpense(trimmed, categories, undefined, now);
  if (localShortcut) {
    return [localShortcut];
  }

  const todayIso = getDayKey(now);
  const categorySignature = categories.map((c) => c.id).join(',');
  const cacheKey = `magic_${hashAiInput(`${todayIso}|${categorySignature}|${trimmed.toLowerCase()}`)}`;

  const result = await generateStructuredJson({
    cacheKey,
    systemInstruction: buildMagicLogSystemPrompt(categories, todayIso),
    responseSchema: buildMagicLogGeminiSchema(),
    parts: [trimmed],
    validator: MagicLogOutputSchema,
  });

  const validCategoryIds = new Set(categories.map((c) => c.id));
  const fallbackCategoryId = categories.find((c) => c.id === 'other')?.id ?? categories[0]?.id ?? 'other';

  const resolved: AiExtractedExpense[] = [];
  for (const item of result.items) {
    const learnedCategoryId = await lookupMerchantCategory(item.merchant, categories);
    const safeCategoryId = learnedCategoryId
      ? learnedCategoryId
      : validCategoryIds.has(item.categoryId)
        ? item.categoryId
        : fallbackCategoryId;

    resolved.push({
      ...item,
      categoryId: safeCategoryId,
      learnedFromMemory: Boolean(learnedCategoryId),
    });
  }

  return resolved;
}
