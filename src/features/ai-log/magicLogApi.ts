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
import type { AccountType, Category } from '@/types/finance';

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

function extractSingleAmountMajor(rawText: string): number | null {
  const amountMatch = /(?<![\d.])(\d+(?:[.,]\d{1,2})?)\s*(k)?\b/i.exec(rawText);
  if (!amountMatch) {
    return null;
  }
  const rawNum = Number((amountMatch[1] ?? '').replace(/,/g, ''));
  if (!Number.isFinite(rawNum) || rawNum <= 0) {
    return null;
  }
  const multiplier = amountMatch[2] ? 1000 : 1;
  return Math.round(rawNum * multiplier * 100) / 100;
}

function resolveRelativeDateIso(rawText: string, now: Date): string {
  const isYesterday = /\b(yesterday|kal)\b/i.test(rawText);
  const targetDate = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() - (isYesterday ? 1 : 0)
  );
  return getDayKey(targetDate);
}

function inferAccountFromText(rawText: string): AccountType {
  return /\b(cash|nakad)\b/i.test(rawText) ? 'cash' : 'bank';
}

function isWithdrawalPhrase(rawText: string): boolean {
  return /\b(withdrew|withdraw|withdrawal|atm)\b/i.test(rawText);
}

/**
 * Attempts a zero-AI deterministic parse for withdrawals or a single expense referencing a known learned merchant.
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

  const amountMajor = extractSingleAmountMajor(trimmed);
  if (amountMajor === null) {
    return null;
  }

  const dateIso = resolveRelativeDateIso(trimmed, now);

  if (isWithdrawalPhrase(trimmed)) {
    return {
      amountMajor,
      type: 'transfer',
      account: 'bank',
      categoryId: 'transfer',
      merchant: 'Bank → Cash',
      dateIso,
      note: trimmed,
      confidence: 0.96,
      learnedFromMemory: true,
    };
  }

  const matched = matchKnownMerchantInText(trimmed, categories, merchantMap);
  if (!matched) {
    return null;
  }

  const isIncome =
    matched.categoryId === 'income' ||
    /\b(salary|got|received|credited|refund|cashback|mila|aaya)\b/i.test(trimmed);

  return {
    amountMajor,
    type: isIncome ? 'income' : 'expense',
    account: inferAccountFromText(trimmed),
    categoryId: matched.categoryId,
    merchant: matched.merchant,
    dateIso,
    note: trimmed,
    confidence: 0.96,
    learnedFromMemory: true,
  };
}

function buildMagicLogSystemPrompt(categories: readonly Category[], todayIso: string): string {
  const categoryList = categories.map((c) => `- "${c.id}": ${c.name} ${c.emoji}`).join('\n');
  return [
    'You are Lumen, a crisp expense parser for English, Hindi (Devanagari or Romanized), and Hinglish financial notes and natural Indian speech.',
    `Today local date is ${todayIso}. Resolve relative words ("today", "aaj", "आज", "yesterday", "kal", "कल") accurately.`,
    'Understand Indian number phrases like "50k" -> 50000, "2.5k" -> 2500, "sau" -> 100, "dedh sau" -> 150, "dhai sau" -> 250, "hazar" -> 1000.',
    'Split multi-expense inputs into separate items in the items array.',
    'Use ONLY one of these categoryId values (or "transfer" for transfers):',
    categoryList,
    'If the input clearly indicates incoming money (salary, refund, cashback, received, got, mila, aaya, मिले), set type="income" and categoryId="income" if available.',
    'If the input indicates withdrawing money (e.g. "withdrew", "ATM withdrawal", "moved to cash", "nikala"), set type="transfer", account="bank" (meaning Bank -> Cash), categoryId="transfer", and merchant="Bank → Cash".',
    'If the input indicates depositing cash to bank, set type="transfer", account="cash" (meaning Cash -> Bank), categoryId="transfer", and merchant="Cash → Bank".',
    'For expense or income items, set account="cash" when "cash" or "nakad" is mentioned; otherwise default account="bank" (UPI, GPay, PhonePe, Paytm, card, bank count as "bank").',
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
  const cacheKey = `magic_v2_${hashAiInput(`${todayIso}|${categorySignature}|${trimmed.toLowerCase()}`)}`;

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
    if (item.type === 'transfer') {
      const account: AccountType = item.account === 'cash' ? 'cash' : 'bank';
      resolved.push({
        ...item,
        account,
        categoryId: 'transfer',
        merchant:
          item.merchant.trim() || (account === 'cash' ? 'Cash → Bank' : 'Bank → Cash'),
        learnedFromMemory: false,
      });
      continue;
    }

    const learnedCategoryId = await lookupMerchantCategory(item.merchant, categories);
    const safeCategoryId = learnedCategoryId
      ? learnedCategoryId
      : validCategoryIds.has(item.categoryId)
        ? item.categoryId
        : fallbackCategoryId;

    resolved.push({
      ...item,
      account: item.account ?? inferAccountFromText(trimmed),
      categoryId: safeCategoryId,
      learnedFromMemory: Boolean(learnedCategoryId),
    });
  }

  return resolved;
}
