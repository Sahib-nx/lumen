import { Timestamp } from '@react-native-firebase/firestore';

import { saveMerchantCategory } from '@/lib/ai';
import { formatCurrencyAmount, toMinorUnits } from '@/lib/utils/date';
import type {
  AccountType,
  Category,
  CurrencyMeta,
  ExpenseTransaction,
  NewTransactionInput,
  TransactionSource,
  TransactionType,
} from '@/types/finance';

import { toDateValue, toEpochMillis } from './balanceMath';
import {
  addTransaction,
  deleteTransaction,
  restoreTransaction,
  updateTransaction,
  type TransactionWriteStatus,
} from './mutations';

export interface ExtractableTransactionItem {
  amountMajor: number;
  type: TransactionType;
  account?: AccountType;
  categoryId: string;
  originalCategoryId?: string;
  merchant: string;
  dateIso: string;
  note: string;
}

export interface CommitExtractedTransactionsParams {
  items: readonly ExtractableTransactionItem[];
  categories: readonly Category[];
  currency: CurrencyMeta;
  source: TransactionSource;
  mood?: string;
  requestKey?: string;
  balancesSetAt?: Timestamp | null;
}

export interface CommitExtractedTransactionsResult {
  transactionIds: string[];
  createdTransactions: ExpenseTransaction[];
  status: TransactionWriteStatus;
  confirmationMessage: string;
  undo: () => Promise<TransactionWriteStatus>;
}

export interface AiEditCommandSpec {
  fromAmountMajor?: number;
  toAmountMajor?: number;
  targetDescription?: string;
  toMerchant?: string;
  toCategoryId?: string;
  toAccount?: AccountType;
  toDateIso?: string;
  targetType?: TransactionType;
  useLast?: boolean;
}

export interface AiDeleteCommandSpec {
  amountMajor?: number;
  targetDescription?: string;
  targetType?: TransactionType;
  onlyLast?: boolean;
}

export type AiMutationExecutionResult =
  | {
      status: 'executed';
      writeStatus: TransactionWriteStatus;
      message: string;
      undo: () => Promise<TransactionWriteStatus>;
      transaction: ExpenseTransaction;
    }
  | {
      status: 'clarify';
      question: string;
    };

const COMMAND_DEDUPE_TTL_MS = 2 * 60 * 1000;
const executedCommandKeys = new Map<string, number>();

export function clearAiCommandDedupeCache(): void {
  executedCommandKeys.clear();
}

function recordOrCheckCommandKey(requestKey?: string): boolean {
  if (!requestKey) return false;
  const now = Date.now();
  for (const [key, ts] of executedCommandKeys.entries()) {
    if (now - ts > COMMAND_DEDUPE_TTL_MS) {
      executedCommandKeys.delete(key);
    }
  }
  if (executedCommandKeys.has(requestKey)) {
    return true;
  }
  executedCommandKeys.set(requestKey, now);
  return false;
}

export function isoDateToNoonLocalDate(dateIso: string): Date {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateIso.trim());
  if (!match) {
    return new Date();
  }
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12, 0, 0, 0);
}

/**
 * Resolves a categoryId against user's categories, supporting helpful aliases
 * (e.g. Personal Care -> Personal Care if defined, else Shopping/Health/Other).
 */
export function resolveCategoryForTransaction(
  requestedCategoryId: string,
  type: TransactionType,
  categories: readonly Category[]
): string {
  if (type === 'transfer') {
    return 'transfer';
  }
  if (categories.some((c) => c.id === requestedCategoryId)) {
    return requestedCategoryId;
  }
  if (type === 'income') {
    return categories.find((c) => c.id === 'income')?.id ?? categories[0]?.id ?? 'income';
  }

  const normalizedReq = requestedCategoryId.trim().toLowerCase().replace(/[_-]+/g, ' ');
  const nameMatch = categories.find(
    (c) => c.name.trim().toLowerCase() === normalizedReq || c.id.toLowerCase() === normalizedReq
  );
  if (nameMatch) {
    return nameMatch.id;
  }

  if (normalizedReq.includes('personal') || normalizedReq.includes('care') || normalizedReq.includes('grooming')) {
    const personal = categories.find((c) => /personal|care|groom/i.test(c.name) || /personal|care/i.test(c.id));
    if (personal) return personal.id;
    return categories.find((c) => c.id === 'shopping')?.id
      ?? categories.find((c) => c.id === 'health')?.id
      ?? categories.find((c) => c.id === 'other')?.id
      ?? categories[0]?.id
      ?? 'other';
  }

  return categories.find((c) => c.id === 'other')?.id ?? categories[0]?.id ?? 'other';
}

export function formatTransactionConfirmation(params: {
  items: readonly {
    amountMinor: number;
    type: TransactionType;
    merchant: string;
    account: AccountType;
  }[];
  currency: CurrencyMeta;
  status?: TransactionWriteStatus;
}): string {
  const fmt = (minor: number) =>
    formatCurrencyAmount(minor, params.currency.symbol, params.currency.minorMultiplier);
  const queued = params.status === 'queued';

  if (params.items.length === 1) {
    const only = params.items[0]!;
    if (only.type === 'transfer') {
      const dir = only.account === 'cash' ? 'Cash → Bank' : 'Bank → Cash';
      return queued
        ? `Queued ${fmt(only.amountMinor)} transfer (${dir}) — will sync when online.`
        : `Moved ${fmt(only.amountMinor)} (${dir}).`;
    }
    if (only.type === 'income') {
      return queued
        ? `Queued ${fmt(only.amountMinor)} for ${only.merchant} to your income — will sync when online.`
        : `Added ${fmt(only.amountMinor)} for ${only.merchant} to your income.`;
    }
    return queued
      ? `Queued ${fmt(only.amountMinor)} for ${only.merchant} to your expenses — will sync when online.`
      : `Added ${fmt(only.amountMinor)} for ${only.merchant} to your expenses.`;
  }

  const totalMinor = params.items.reduce((sum, item) => sum + item.amountMinor, 0);
  return queued
    ? `Queued ${params.items.length} transactions totaling ${fmt(totalMinor)} — will sync when online.`
    : `Added ${params.items.length} transactions totaling ${fmt(totalMinor)}.`;
}

/**
 * Shared validated transaction persistence pipeline used across Voice, Text AI,
 * Magic Log Preview, and Receipt Scanning. Updates balances, summaries, budgets,
 * merchant memory, and streaks through addTransaction.
 */
export async function commitExtractedTransactions(
  params: CommitExtractedTransactionsParams
): Promise<CommitExtractedTransactionsResult> {
  if (params.items.length === 0) {
    throw new Error('No items to save.');
  }

  const prepared: {
    input: NewTransactionInput;
    originalCategoryId?: string;
  }[] = [];

  for (const item of params.items) {
    const amountMinor = toMinorUnits(item.amountMajor, params.currency.minorMultiplier);
    if (!Number.isFinite(amountMinor) || amountMinor <= 0) {
      throw new Error(`Invalid amount for ${item.merchant || 'transaction'}.`);
    }

    const account: AccountType = item.account === 'cash' ? 'cash' : 'bank';
    const resolvedCategoryId = resolveCategoryForTransaction(
      item.categoryId,
      item.type,
      params.categories
    );
    const defaultMerchant =
      item.type === 'transfer'
        ? account === 'cash'
          ? 'Cash → Bank'
          : 'Bank → Cash'
        : item.type === 'income'
          ? 'Income'
          : 'Expense';
    const merchant = item.merchant.trim() || defaultMerchant;

    prepared.push({
      originalCategoryId: item.originalCategoryId,
      input: {
        amount: amountMinor,
        type: item.type,
        account,
        categoryId: resolvedCategoryId,
        merchant,
        note: item.note.trim(),
        date: isoDateToNoonLocalDate(item.dateIso),
        source: params.source,
        mood: item.type === 'expense' ? params.mood : undefined,
      },
    });
  }

  const transactionIds: string[] = [];
  const createdTransactions: ExpenseTransaction[] = [];
  const nowTs = Timestamp.now();
  let overallStatus: TransactionWriteStatus = 'saved';

  for (let idx = 0; idx < prepared.length; idx += 1) {
    const { input, originalCategoryId } = prepared[idx]!;
    if (input.type !== 'transfer' && originalCategoryId && input.categoryId !== originalCategoryId) {
      saveMerchantCategory(input.merchant, input.categoryId);
    }

    const itemRequestKey = params.requestKey ? `${params.requestKey}_${idx}` : undefined;
    const { txId, status } = await addTransaction(input, {
      balancesSetAt: params.balancesSetAt,
      requestKey: itemRequestKey,
    });
    if (status === 'queued') {
      overallStatus = 'queued';
    }
    transactionIds.push(txId);
    createdTransactions.push({
      id: txId,
      amount: input.amount,
      type: input.type,
      account: input.account,
      categoryId: input.categoryId,
      merchant: input.merchant,
      note: input.note,
      date: Timestamp.fromDate(input.date),
      source: input.source,
      mood: input.mood,
      createdAt: nowTs,
      updatedAt: nowTs,
      hasPendingWrites: status === 'queued',
    });
  }

  const confirmationMessage = formatTransactionConfirmation({
    items: createdTransactions.map((t) => ({
      amountMinor: t.amount,
      type: t.type,
      merchant: t.merchant,
      account: t.account === 'cash' ? 'cash' : 'bank',
    })),
    currency: params.currency,
    status: overallStatus,
  });

  return {
    transactionIds,
    createdTransactions,
    status: overallStatus,
    confirmationMessage,
    undo: async () => {
      let undoStatus: TransactionWriteStatus = 'saved';
      for (const tx of createdTransactions) {
        const res = await deleteTransaction(tx, { balancesSetAt: params.balancesSetAt });
        if (res === 'queued') undoStatus = 'queued';
      }
      return undoStatus;
    },
  };
}

function findTargetTransaction(params: {
  transactions: readonly ExpenseTransaction[];
  amountMajor?: number;
  targetDescription?: string;
  targetType?: TransactionType;
  preferLatest?: boolean;
  currency: CurrencyMeta;
}): { ok: true; target: ExpenseTransaction } | { ok: false; question: string } {
  const pool = [...params.transactions]
    .filter((tx) => (params.targetType ? tx.type === params.targetType : true))
    .sort((a, b) => (toEpochMillis(b.createdAt) ?? 0) - (toEpochMillis(a.createdAt) ?? 0));

  if (pool.length === 0) {
    return {
      ok: false,
      question: 'No recent transactions found to update. Log one first or open Activity.',
    };
  }

  let candidates = pool;

  if (params.amountMajor !== undefined && params.amountMajor > 0) {
    const expectedMinor = toMinorUnits(params.amountMajor, params.currency.minorMultiplier);
    const amountMatches = candidates.filter((tx) => tx.amount === expectedMinor);
    if (amountMatches.length === 0) {
      return {
        ok: false,
        question: `Couldn't find a recent transaction for ${formatCurrencyAmount(
          expectedMinor,
          params.currency.symbol,
          params.currency.minorMultiplier
        )}. Please specify which transaction you meant.`,
      };
    }
    candidates = amountMatches;
  }

  const desc = params.targetDescription?.trim().toLowerCase();
  if (desc) {
    const descMatches = candidates.filter(
      (tx) =>
        tx.merchant.toLowerCase().includes(desc) || tx.note.toLowerCase().includes(desc)
    );
    if (descMatches.length === 0) {
      return {
        ok: false,
        question: `Couldn't find a recent transaction matching "${params.targetDescription?.trim()}".`,
      };
    }
    candidates = descMatches;
  }

  if (candidates.length === 1 || params.preferLatest) {
    return { ok: true, target: candidates[0]! };
  }

  return {
    ok: false,
    question: `Found ${candidates.length} matching transactions. Say "last" or name the merchant (for example, "${candidates[0]!.merchant}").`,
  };
}

export async function executeAiEditCommand(params: {
  command: AiEditCommandSpec;
  recentTransactions: readonly ExpenseTransaction[];
  categories: readonly Category[];
  currency: CurrencyMeta;
  requestKey?: string;
  balancesSetAt?: Timestamp | null;
}): Promise<AiMutationExecutionResult> {
  const { command } = params;
  if (
    command.toAmountMajor === undefined &&
    !command.toMerchant &&
    !command.toCategoryId &&
    !command.toAccount &&
    !command.toDateIso
  ) {
    return {
      status: 'clarify',
      question: 'What would you like to change (for example, "change last expense to 300")?',
    };
  }

  const match = findTargetTransaction({
    transactions: params.recentTransactions,
    amountMajor: command.fromAmountMajor,
    targetDescription: command.targetDescription,
    targetType: command.targetType,
    preferLatest: Boolean(command.useLast),
    currency: params.currency,
  });

  if (!match.ok) {
    return { status: 'clarify', question: match.question };
  }

  const target = match.target;
  const nextAmountMinor =
    command.toAmountMajor !== undefined
      ? toMinorUnits(command.toAmountMajor, params.currency.minorMultiplier)
      : target.amount;
  if (nextAmountMinor <= 0) {
    return {
      status: 'clarify',
      question: 'The new amount must be greater than zero.',
    };
  }

  const editDedupeKey = params.requestKey ? `edit:${params.requestKey}` : undefined;
  if (editDedupeKey && executedCommandKeys.has(editDedupeKey)) {
    const fmt = (minor: number) =>
      formatCurrencyAmount(minor, params.currency.symbol, params.currency.minorMultiplier);
    return {
      status: 'executed',
      writeStatus: 'saved',
      message: `Updated ${target.merchant} to ${fmt(nextAmountMinor)}.`,
      undo: async () => 'saved',
      transaction: { ...target, amount: nextAmountMinor },
    };
  }

  const nextAccount: AccountType = command.toAccount ?? (target.account === 'cash' ? 'cash' : 'bank');
  const nextMerchant = command.toMerchant?.trim() || target.merchant;
  const nextCategoryId = command.toCategoryId
    ? resolveCategoryForTransaction(command.toCategoryId, target.type, params.categories)
    : target.categoryId;
  const nextDate = command.toDateIso
    ? isoDateToNoonLocalDate(command.toDateIso)
    : toDateValue(target.date);

  const nextInput: NewTransactionInput = {
    amount: nextAmountMinor,
    type: target.type,
    account: nextAccount,
    categoryId: nextCategoryId,
    merchant: nextMerchant,
    note: target.note,
    date: nextDate,
    source: target.source,
    mood: target.mood,
    upiRef: target.upiRef,
  };

  const writeStatus = await updateTransaction(target, nextInput, {
    balancesSetAt: params.balancesSetAt,
  });
  recordOrCheckCommandKey(editDedupeKey);

  const updatedSnapshot: ExpenseTransaction = {
    ...target,
    amount: nextAmountMinor,
    account: nextAccount,
    merchant: nextMerchant,
    categoryId: nextCategoryId,
    date: Timestamp.fromDate(nextDate),
    updatedAt: Timestamp.now(),
    hasPendingWrites: writeStatus === 'queued',
  };

  const fmt = (minor: number) =>
    formatCurrencyAmount(minor, params.currency.symbol, params.currency.minorMultiplier);
  const message =
    writeStatus === 'queued'
      ? nextAmountMinor !== target.amount
        ? `Queued update for ${nextMerchant} from ${fmt(target.amount)} to ${fmt(nextAmountMinor)} — will sync when online.`
        : `Queued update for ${nextMerchant} (${fmt(nextAmountMinor)}) — will sync when online.`
      : nextAmountMinor !== target.amount
        ? `Updated ${nextMerchant} from ${fmt(target.amount)} to ${fmt(nextAmountMinor)}.`
        : `Updated ${nextMerchant} (${fmt(nextAmountMinor)}).`;

  return {
    status: 'executed',
    writeStatus,
    message,
    transaction: updatedSnapshot,
    undo: () =>
      updateTransaction(
        updatedSnapshot,
        {
          amount: target.amount,
          type: target.type,
          account: target.account === 'cash' ? 'cash' : 'bank',
          categoryId: target.categoryId,
          merchant: target.merchant,
          note: target.note,
          date: toDateValue(target.date),
          source: target.source,
          mood: target.mood,
          upiRef: target.upiRef,
        },
        { balancesSetAt: params.balancesSetAt }
      ),
  };
}

export async function executeAiDeleteCommand(params: {
  command: AiDeleteCommandSpec;
  recentTransactions: readonly ExpenseTransaction[];
  currency: CurrencyMeta;
  requestKey?: string;
  balancesSetAt?: Timestamp | null;
}): Promise<AiMutationExecutionResult> {
  const { command } = params;
  const match = findTargetTransaction({
    transactions: params.recentTransactions,
    amountMajor: command.amountMajor,
    targetDescription: command.targetDescription,
    targetType: command.targetType,
    preferLatest: Boolean(command.onlyLast),
    currency: params.currency,
  });

  if (!match.ok) {
    return { status: 'clarify', question: match.question };
  }

  const target = match.target;
  const fmt = (minor: number) =>
    formatCurrencyAmount(minor, params.currency.symbol, params.currency.minorMultiplier);

  const deleteDedupeKey = params.requestKey ? `delete:${params.requestKey}` : undefined;
  if (deleteDedupeKey && executedCommandKeys.has(deleteDedupeKey)) {
    return {
      status: 'executed',
      writeStatus: 'saved',
      message: `Deleted ${fmt(target.amount)} ${target.type} for ${target.merchant}.`,
      undo: () => restoreTransaction(target, { balancesSetAt: params.balancesSetAt }),
      transaction: target,
    };
  }

  const writeStatus = await deleteTransaction(target, { balancesSetAt: params.balancesSetAt });
  recordOrCheckCommandKey(deleteDedupeKey);

  return {
    status: 'executed',
    writeStatus,
    message:
      writeStatus === 'queued'
        ? `Queued deletion of ${fmt(target.amount)} ${target.type} for ${target.merchant} — will sync when online.`
        : `Deleted ${fmt(target.amount)} ${target.type} for ${target.merchant}.`,
    transaction: target,
    undo: () => restoreTransaction(target, { balancesSetAt: params.balancesSetAt }),
  };
}
