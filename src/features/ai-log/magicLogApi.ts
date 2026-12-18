import { resolveCategoryForTransaction, type AiDeleteCommandSpec, type AiEditCommandSpec } from '@/features/transactions/transactionActions';
import {
  AiServiceError,
  buildNaturalAiCommandGeminiSchema,
  generateStructuredJson,
  hashAiInput,
  lookupMerchantCategory,
  matchKnownMerchantInText,
  NaturalAiCommandSchema,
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

export function isLikelyEditOrDeleteCommand(rawText: string): boolean {
  const trimmed = rawText.trim();
  return /^\s*(change|edit|update|modify|correct|fix|delete|remove|undo)\b/i.test(trimmed) ||
    /\b(last expense|just added|previous expense|from\s+\d+\s+to\s+\d+)\b/i.test(trimmed);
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
    'You are Lumen, a crisp financial action parser for English, Hindi (Devanagari or Romanized), and Hinglish commands and natural Indian speech.',
    `Today local date is ${todayIso}. Resolve relative words ("today", "aaj", "आज", "yesterday", "kal", "कल") strictly as YYYY-MM-DD.`,
    'Understand Indian number phrases like "50k" -> 50000, "2.5k" -> 2500, "15,000" -> 15000, "sau" -> 100, "dedh sau" -> 150, "dhai sau" -> 250, "hazar" -> 1000.',
    'Choose action="create", "edit", "delete", or "clarify":',
    '- Use action="create" when creating one or more expenses, incomes, or transfers.',
    '- Use action="edit" when modifying a previously logged transaction (e.g. "Change my last expense from 250 to 300"). Set editCommand fields accurately.',
    '- Use action="delete" when deleting a transaction (e.g. "Delete the expense I just added"). Set deleteCommand fields accurately.',
    '- Use action="clarify" with a short helpful clarificationQuestion when an essential detail (such as the amount or item description, or what to edit/delete) is missing or genuinely ambiguous. NEVER invent a number or merchant.',
    'Use ONLY one of these categoryId values (or "transfer" for transfers):',
    categoryList,
    'For personal care items (e.g. hair comb, shampoo), choose a Personal Care category if listed above; otherwise pick the closest listed category (such as shopping or health).',
    'If the input clearly indicates incoming money (salary, refund, cashback, received, got, mila, aaya, मिले), set type="income" and categoryId="income" if available.',
    'If the input indicates withdrawing money (e.g. "withdrew", "ATM withdrawal", "moved to cash", "nikala"), set type="transfer", account="bank" (meaning Bank -> Cash), categoryId="transfer", and merchant="Bank → Cash".',
    'If the input indicates depositing cash to bank, set type="transfer", account="cash" (meaning Cash -> Bank), categoryId="transfer", and merchant="Cash → Bank".',
    'For expense or income items, set account="cash" when "cash" or "nakad" is mentioned; otherwise default account="bank" (UPI, GPay, PhonePe, Paytm, card, bank count as "bank").',
    'Keep merchant concise and human-friendly (e.g. "Hair comb", "Groceries", "Lunch", "Petrol", "Salary"). Put brief context in note.',
  ].join('\n');
}

export type NaturalAiCommandResult =
  | { kind: 'create'; items: AiExtractedExpense[] }
  | { kind: 'edit'; command: AiEditCommandSpec }
  | { kind: 'delete'; command: AiDeleteCommandSpec }
  | { kind: 'clarify'; question: string };

/**
 * Parses natural-language English/Hindi/Hinglish voice or text commands into
 * structured transaction actions (`create`, `edit`, `delete`, or `clarify`).
 */
export async function parseNaturalAiCommand(
  rawText: string,
  categories: readonly Category[],
  now: Date = new Date()
): Promise<NaturalAiCommandResult> {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return { kind: 'clarify', question: 'Type or speak an expense or command first.' };
  }

  const localShortcut = tryParseLocalLearnedExpense(trimmed, categories, undefined, now);
  if (localShortcut) {
    return { kind: 'create', items: [localShortcut] };
  }

  const todayIso = getDayKey(now);
  const categorySignature = categories.map((c) => c.id).join(',');
  const cacheKey = `magic_cmd_v1_${hashAiInput(`${todayIso}|${categorySignature}|${trimmed.toLowerCase()}`)}`;

  const result = await generateStructuredJson({
    cacheKey,
    systemInstruction: buildMagicLogSystemPrompt(categories, todayIso),
    responseSchema: buildNaturalAiCommandGeminiSchema(),
    parts: [trimmed],
    validator: NaturalAiCommandSchema,
  });

  if (result.action === 'clarify') {
    return {
      kind: 'clarify',
      question:
        result.clarificationQuestion?.trim() ||
        'Could you share the missing amount or description so I do not guess?',
    };
  }

  if (result.action === 'edit') {
    const cmd = result.editCommand ?? {};
    if (
      cmd.toAmountMajor === undefined &&
      !cmd.toMerchant &&
      !cmd.toCategoryId &&
      !cmd.toAccount &&
      !cmd.toDateIso
    ) {
      return {
        kind: 'clarify',
        question:
          result.clarificationQuestion?.trim() ||
          'Tell me what to update (for example, "Change my last expense from 250 to 300").',
      };
    }
    return {
      kind: 'edit',
      command: {
        fromAmountMajor: cmd.fromAmountMajor,
        toAmountMajor: cmd.toAmountMajor,
        targetDescription: cmd.targetDescription?.trim() || undefined,
        toMerchant: cmd.toMerchant?.trim() || undefined,
        toCategoryId: cmd.toCategoryId
          ? resolveCategoryForTransaction(
              cmd.toCategoryId,
              cmd.targetType ?? 'expense',
              categories
            )
          : undefined,
        toAccount: cmd.toAccount,
        toDateIso: cmd.toDateIso && cmd.toDateIso.length > 0 ? cmd.toDateIso : undefined,
        targetType: cmd.targetType,
        useLast: cmd.useLast ?? true,
      },
    };
  }

  if (result.action === 'delete') {
    const cmd = result.deleteCommand ?? {};
    return {
      kind: 'delete',
      command: {
        amountMajor: cmd.amountMajor,
        targetDescription: cmd.targetDescription?.trim() || undefined,
        targetType: cmd.targetType,
        onlyLast: cmd.onlyLast ?? (!cmd.targetDescription && cmd.amountMajor === undefined),
      },
    };
  }

  const rawItems = result.items ?? [];
  if (rawItems.length === 0) {
    return {
      kind: 'clarify',
      question:
        result.clarificationQuestion?.trim() ||
        'Please include the amount and what the transaction was for.',
    };
  }

  const resolved: AiExtractedExpense[] = [];
  for (const item of rawItems) {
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
      : resolveCategoryForTransaction(item.categoryId, item.type, categories);

    resolved.push({
      ...item,
      account: item.account ?? inferAccountFromText(trimmed),
      categoryId: safeCategoryId,
      learnedFromMemory: Boolean(learnedCategoryId),
    });
  }

  return { kind: 'create', items: resolved };
}

/**
 * Parses natural-language English/Hinglish expense text into extracted transaction drafts.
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

  const parsed = await parseNaturalAiCommand(trimmed, categories, now);
  if (parsed.kind === 'create') {
    return parsed.items;
  }
  if (parsed.kind === 'clarify') {
    throw new AiServiceError('validation', parsed.question);
  }
  throw new AiServiceError(
    'validation',
    'Edit and delete commands must be run online directly from the Home AI bar.'
  );
}
