import {
  collection,
  getDocs,
  limit,
  orderBy,
  query,
  Timestamp,
  where,
  type QueryDocumentSnapshot,
} from '@react-native-firebase/firestore';

import { useAuthStore } from '@/features/auth/authStore';
import { setCategoryBudgetAsync } from '@/features/budgets/api';
import {
  computeThirtyDayBudgetMetrics,
  resolveBudgetCycle,
  type BudgetTransactionLike,
} from '@/features/budgets/budgetMath';
import { loadCompactCoachContext } from '@/features/coach/coachContext';
import {
  addDebtAsync,
  addDebtPaymentAsync,
  deleteDebtAsync,
  mapDebtDoc,
} from '@/features/debts/api';
import {
  computeUdhaarTotals,
  getDebtPaidMinor,
  getDebtPendingMinor,
  groupDebtsByPerson,
} from '@/features/debts/debtMath';
import { addSeasonEventAsync, mapSeasonEventDoc } from '@/features/events/api';
import { addGoalContributionAsync, saveGoalAsync } from '@/features/goals/api';
import { loadExistingTrackedItems } from '@/features/items/api';
import {
  buildMonthOverMonthComparison,
  getItemPriceSummary,
  sortAndFilterTrackedItems,
} from '@/features/items/itemMath';
import {
  getCachedBudgetCycleStartKey,
  getCachedMonthlyBudgetMinor,
  saveUserBalancesAsync,
} from '@/features/profile/api';
import { evaluatePurchaseCheck } from '@/features/purchase-check/purchaseMath';
import {
  addRecurringItemAsync,
  mapRecurringDoc,
  markRecurringPaidAsync,
  skipRecurringOccurrenceAsync,
  updateRecurringItemAsync,
} from '@/features/recurring/api';
import {
  computeSafeToSpendMetrics,
  computeUnpaidBillsBeforeMonthEnd,
  isRecurringDue,
} from '@/features/recurring/recurringMath';
import {
  commitExtractedTransactions,
  executeAiDeleteCommand,
  executeAiEditCommand,
  isoDateToNoonLocalDate,
  mapTransactionDoc,
  resolveCategoryForTransaction,
  type TransactionWriteStatus,
} from '@/features/transactions/api';
import { getFirebaseServices } from '@/lib/firebase';
import { formatCurrencyAmount, getDayKey, getMonthKey } from '@/lib/utils/date';
import {
  CURRENCY_MAP,
  type AccountType,
  type Budget,
  type Category,
  type CurrencyMeta,
  type DebtDirection,
  type DebtEntry,
  type ExpenseTransaction,
  type Goal,
  type RecurringFrequency,
  type RecurringItem,
  type SeasonEvent,
  type TransactionType,
  type UserProfile,
} from '@/types/finance';

export type LumaPendingActionKind =
  | 'transaction'
  | 'transaction_edit'
  | 'transaction_delete'
  | 'udhaar_add'
  | 'udhaar_payment'
  | 'udhaar_delete'
  | 'budget_update'
  | 'balance_update'
  | 'recurring_add'
  | 'recurring_update'
  | 'recurring_mark_paid'
  | 'recurring_skip'
  | 'goal_create'
  | 'goal_contribute'
  | 'event_add';

export type LumaPendingActionPayload =
  | {
      kind: 'transaction_edit';
      targetTx: ExpenseTransaction;
      toAmountMajor?: number;
      toMerchant?: string;
      toCategoryId?: string;
      toAccount?: AccountType;
      toDateIso?: string;
    }
  | {
      kind: 'transaction_delete';
      targetTx: ExpenseTransaction;
    }
  | {
      kind: 'udhaar_add';
      person: string;
      direction: DebtDirection;
      amountMinor: number;
      account: AccountType;
      dateIso: string;
      note: string;
      skipBalanceChange?: boolean;
    }
  | {
      kind: 'udhaar_payment';
      debt: DebtEntry;
      amountMinor: number;
      account: AccountType;
      dateIso: string;
      note: string;
      skipBalanceChange?: boolean;
    }
  | {
      kind: 'udhaar_delete';
      debt: DebtEntry;
    }
  | {
      kind: 'budget_update';
      month: string;
      categoryId: string;
      categoryName: string;
      limitMinor: number;
    }
  | {
      kind: 'balance_update';
      bankMinor: number;
      cashMinor: number;
      changedBank: boolean;
      changedCash: boolean;
    }
  | {
      kind: 'recurring_add';
      name: string;
      amountMinor: number;
      txType: 'expense' | 'income';
      categoryId: string;
      account: AccountType;
      frequency: RecurringFrequency;
      nextDueIso: string;
    }
  | {
      kind: 'recurring_update';
      existingId: string;
      name: string;
      amountMinor: number;
      txType: 'expense' | 'income';
      categoryId: string;
      account: AccountType;
      frequency: RecurringFrequency;
      nextDueIso: string;
      active: boolean;
    }
  | {
      kind: 'recurring_mark_paid';
      item: RecurringItem;
    }
  | {
      kind: 'recurring_skip';
      item: RecurringItem;
    }
  | {
      kind: 'goal_create';
      name: string;
      emoji: string;
      targetMinor: number;
      savedMinor: number;
      deadlineIso?: string;
    }
  | {
      kind: 'goal_contribute';
      goal: Goal;
      addMinor: number;
    }
  | {
      kind: 'event_add';
      name: string;
      expectedCostMinor: number;
      alreadySavedMinor: number;
      dateIso: string;
    };

export interface LumaPendingAction {
  id: string;
  requestKey: string;
  kind?: LumaPendingActionKind;
  type: 'expense' | 'income' | 'transfer';
  amountMajor: number;
  amountMinor: number;
  merchant: string;
  categoryId: string;
  categoryName: string;
  account: AccountType;
  dateIso: string;
  note: string;
  prompt: string;
  payload?: LumaPendingActionPayload;
}

export interface LumaToolRuntimeContext {
  profile: UserProfile | null;
  categories: readonly Category[];
  budgets: readonly Budget[];
  getPendingAction: () => LumaPendingAction | null;
  setPendingAction: (action: LumaPendingAction | null) => void;
  onActionPersisted?: (confirmationMessage: string) => void;
}

export interface GeminiFunctionDeclaration {
  name: string;
  description: string;
  parameters: {
    type: 'OBJECT';
    properties: Record<string, unknown>;
    required?: string[];
  };
}

/**
 * Compact, typed tool registry covering all supported Lumen modules.
 * Descriptions stay intentionally terse to minimize free-tier prompt tokens.
 */
export const LUMA_LIVE_TOOL_DECLARATIONS: readonly GeminiFunctionDeclaration[] = [
  {
    name: 'propose_transaction',
    description:
      'Stage an expense, income, or bank/cash transfer for explicit confirmation. Never claim saved before confirm_pending_action succeeds.',
    parameters: {
      type: 'OBJECT',
      required: ['amountMajor', 'type', 'description'],
      properties: {
        amountMajor: { type: 'NUMBER', description: 'Positive amount in major units.' },
        type: { type: 'STRING', enum: ['expense', 'income', 'transfer'] },
        description: { type: 'STRING', description: 'Short merchant or item name.' },
        category: { type: 'STRING', description: 'Best matching category name or id.' },
        account: { type: 'STRING', enum: ['bank', 'cash'], description: 'Default bank. For transfer, source account.' },
        dateIso: { type: 'STRING', description: 'YYYY-MM-DD (default today).' },
        note: { type: 'STRING' },
      },
    },
  },
  {
    name: 'propose_transaction_action',
    description: 'Stage editing or deleting a recent transaction for explicit confirmation.',
    parameters: {
      type: 'OBJECT',
      required: ['action'],
      properties: {
        action: { type: 'STRING', enum: ['edit', 'delete'] },
        useLast: { type: 'BOOLEAN', description: 'True if user said last/latest transaction.' },
        targetDescription: { type: 'STRING', description: 'Merchant/note to match.' },
        fromAmountMajor: { type: 'NUMBER', description: 'Current amount to match.' },
        targetType: { type: 'STRING', enum: ['expense', 'income', 'transfer'] },
        toAmountMajor: { type: 'NUMBER', description: 'New amount (edit).' },
        toMerchant: { type: 'STRING', description: 'New merchant/description (edit).' },
        toCategory: { type: 'STRING', description: 'New category (edit).' },
        toAccount: { type: 'STRING', enum: ['bank', 'cash'], description: 'New account (edit).' },
        toDateIso: { type: 'STRING', description: 'New YYYY-MM-DD date (edit).' },
      },
    },
  },
  {
    name: 'propose_udhaar_action',
    description: 'Stage an Udhaar/debt entry (lent=theyOwe, borrowed=iOwe), repayment, or delete for confirmation.',
    parameters: {
      type: 'OBJECT',
      required: ['action', 'person'],
      properties: {
        action: { type: 'STRING', enum: ['add', 'payment', 'delete'] },
        person: { type: 'STRING', description: 'Contact name.' },
        direction: { type: 'STRING', enum: ['theyOwe', 'iOwe'], description: 'theyOwe=you lent; iOwe=you borrowed.' },
        amountMajor: { type: 'NUMBER', description: 'Positive amount (required for add/payment).' },
        account: { type: 'STRING', enum: ['bank', 'cash'], description: 'Default bank.' },
        dateIso: { type: 'STRING', description: 'YYYY-MM-DD (default today).' },
        note: { type: 'STRING' },
        skipBalanceChange: { type: 'BOOLEAN' },
      },
    },
  },
  {
    name: 'propose_budget_update',
    description: 'Stage updating the monthly overall budget or a category budget for confirmation.',
    parameters: {
      type: 'OBJECT',
      required: ['limitMajor'],
      properties: {
        limitMajor: { type: 'NUMBER', description: 'Positive budget amount in major units.' },
        category: { type: 'STRING', description: 'Category name/id, or "overall" for monthly budget.' },
        month: { type: 'STRING', description: 'YYYY-MM (default current month).' },
      },
    },
  },
  {
    name: 'propose_balance_update',
    description: 'Stage setting the Bank and/or Cash balance for confirmation.',
    parameters: {
      type: 'OBJECT',
      properties: {
        bankMajor: { type: 'NUMBER', description: 'New bank balance.' },
        cashMajor: { type: 'NUMBER', description: 'New cash balance.' },
      },
    },
  },
  {
    name: 'propose_recurring_action',
    description: 'Stage adding, updating, marking paid, or skipping a recurring bill/income for confirmation.',
    parameters: {
      type: 'OBJECT',
      required: ['action', 'name'],
      properties: {
        action: { type: 'STRING', enum: ['add', 'update', 'mark_paid', 'skip'] },
        name: { type: 'STRING', description: 'Bill or income name (e.g. "Electricity bill").' },
        amountMajor: { type: 'NUMBER' },
        type: { type: 'STRING', enum: ['expense', 'income'] },
        category: { type: 'STRING' },
        account: { type: 'STRING', enum: ['bank', 'cash'] },
        frequency: { type: 'STRING', enum: ['weekly', 'monthly', 'yearly'] },
        nextDueIso: { type: 'STRING', description: 'YYYY-MM-DD next due date.' },
        active: { type: 'BOOLEAN' },
      },
    },
  },
  {
    name: 'propose_goal_action',
    description: 'Stage creating a savings goal or adding money to an existing goal for confirmation.',
    parameters: {
      type: 'OBJECT',
      required: ['action', 'name'],
      properties: {
        action: { type: 'STRING', enum: ['create', 'contribute'] },
        name: { type: 'STRING', description: 'Goal name.' },
        amountMajor: { type: 'NUMBER', description: 'Target amount (create) or contribution (contribute).' },
        savedMajor: { type: 'NUMBER', description: 'Initial saved amount (create).' },
        emoji: { type: 'STRING' },
        deadlineIso: { type: 'STRING', description: 'Optional YYYY-MM-DD deadline.' },
      },
    },
  },
  {
    name: 'propose_event_add',
    description: 'Stage adding an upcoming season event / expected expense for confirmation.',
    parameters: {
      type: 'OBJECT',
      required: ['name', 'expectedCostMajor', 'dateIso'],
      properties: {
        name: { type: 'STRING' },
        expectedCostMajor: { type: 'NUMBER' },
        alreadySavedMajor: { type: 'NUMBER' },
        dateIso: { type: 'STRING', description: 'YYYY-MM-DD event date.' },
      },
    },
  },
  {
    name: 'confirm_pending_action',
    description:
      'Execute the currently staged action ONLY AFTER the user explicitly confirms (yes, add it, do it, go ahead, confirm, haan).',
    parameters: { type: 'OBJECT', properties: {} },
  },
  {
    name: 'cancel_pending_action',
    description: 'Discard the currently staged action when the user declines or cancels.',
    parameters: { type: 'OBJECT', properties: {} },
  },
  {
    name: 'get_budget_summary',
    description:
      'Deterministic 30-day budget summary: monthly budget, daily base allowance, prior/today spending, carryover/overspend adjustment, today available, remaining budget, unpaid bills, and category spend.',
    parameters: { type: 'OBJECT', properties: {} },
  },
  {
    name: 'get_account_balances',
    description: 'Current Bank, Cash, and total balances.',
    parameters: { type: 'OBJECT', properties: {} },
  },
  {
    name: 'get_recent_spending',
    description: 'Transaction history, monthly totals, category breakdown, and top merchants with optional search/filter.',
    parameters: {
      type: 'OBJECT',
      properties: {
        search: { type: 'STRING', description: 'Filter by merchant or note.' },
        category: { type: 'STRING', description: 'Filter by category name or id.' },
        type: { type: 'STRING', enum: ['expense', 'income', 'transfer'] },
        month: { type: 'STRING', description: 'YYYY-MM month (default current month).' },
        limit: { type: 'NUMBER', description: 'Max transactions to return (1-20, default 8).' },
      },
    },
  },
  {
    name: 'get_udhaar_summary',
    description: 'Udhaar/debts totals (lent/borrowed/net) and individual contact balances.',
    parameters: {
      type: 'OBJECT',
      properties: {
        person: { type: 'STRING', description: 'Optional contact name filter.' },
      },
    },
  },
  {
    name: 'get_recurring_bills',
    description: 'Recurring bills and income with due dates, frequencies, overdue flags, and month-end unpaid total.',
    parameters: { type: 'OBJECT', properties: {} },
  },
  {
    name: 'get_savings_goals',
    description: 'Savings goals with target, saved, remaining, progress percent, and deadline.',
    parameters: { type: 'OBJECT', properties: {} },
  },
  {
    name: 'get_upcoming_events',
    description: 'Upcoming season events with expected cost, already saved, and shortfall.',
    parameters: { type: 'OBJECT', properties: {} },
  },
  {
    name: 'get_price_book',
    description: 'Tracked item prices, cheapest merchant, and month-over-month price comparison.',
    parameters: {
      type: 'OBJECT',
      properties: {
        item: { type: 'STRING', description: 'Optional item or merchant filter.' },
      },
    },
  },
  {
    name: 'get_categories',
    description: 'Available spending categories and payment methods (bank, cash).',
    parameters: { type: 'OBJECT', properties: {} },
  },
  {
    name: 'check_purchase_affordability',
    description: 'Deterministic affordability check ("Can I buy X?") using budget, bills, balances, and optional goal.',
    parameters: {
      type: 'OBJECT',
      required: ['itemName', 'priceMajor'],
      properties: {
        itemName: { type: 'STRING' },
        priceMajor: { type: 'NUMBER' },
        goalName: { type: 'STRING' },
      },
    },
  },
];

let pendingCounter = 0;
const ACTION_DEDUPE_TTL_MS = 5 * 60 * 1000;
const persistedRequestKeys = new Map<
  string,
  { status: TransactionWriteStatus; message: string; recordedAtMs: number }
>();

export function clearLumaActionDedupeCache(): void {
  persistedRequestKeys.clear();
}

function getDedupedActionResult(requestKey: string, nowMs = Date.now()) {
  for (const [k, v] of persistedRequestKeys.entries()) {
    if (nowMs - v.recordedAtMs > ACTION_DEDUPE_TTL_MS) {
      persistedRequestKeys.delete(k);
    }
  }
  return persistedRequestKeys.get(requestKey) ?? null;
}

function nextPendingIds(amountMinor: number): { id: string; requestKey: string } {
  pendingCounter += 1;
  return {
    id: `luma_pending_${pendingCounter}`,
    requestKey: `luma_live_${Date.now()}_${pendingCounter}_${amountMinor}`,
  };
}

function formatMajor(amountMinor: number, currency: CurrencyMeta): string {
  if (amountMinor < 0) {
    return `-${formatCurrencyAmount(Math.abs(amountMinor), currency.symbol, currency.minorMultiplier)}`;
  }
  return formatCurrencyAmount(amountMinor, currency.symbol, currency.minorMultiplier);
}

function safeDayKey(ts: unknown): string {
  if (ts && typeof (ts as { toDate?: unknown }).toDate === 'function') {
    return getDayKey((ts as { toDate: () => Date }).toDate());
  }
  if (ts instanceof Date) {
    return getDayKey(ts);
  }
  return getDayKey(new Date());
}

function parsePositiveAmount(raw: unknown): number | null {
  const value = typeof raw === 'number' ? raw : Number(raw);
  return Number.isFinite(value) && value > 0 ? value : null;
}

function parseNonNegativeAmount(raw: unknown): number | null {
  const value = typeof raw === 'number' ? raw : Number(raw);
  return Number.isFinite(value) && value >= 0 ? value : null;
}

function parseIsoDateOrDefault(raw: unknown, now: Date): string {
  if (typeof raw === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.trim())) {
    return raw.trim();
  }
  return getDayKey(now);
}

export function buildPendingConfirmationPrompt(action: {
  amountMinor: number;
  merchant: string;
  type: 'expense' | 'income' | 'transfer';
  account: AccountType;
  currency: CurrencyMeta;
}): string {
  const formatted = formatMajor(action.amountMinor, action.currency);
  const label = action.merchant.trim().toLowerCase();
  if (action.type === 'transfer') {
    const dir = action.account === 'cash' ? 'Cash to Bank' : 'Bank to Cash';
    return `I'll move ${formatted} from ${dir}. Should I record it?`;
  }
  const accountHint = action.account === 'cash' ? ' from Cash' : '';
  if (action.type === 'income') {
    return `I found a ${formatted} ${label} income${accountHint}. Should I add it?`;
  }
  return `I found a ${formatted} ${label} expense${accountHint}. Should I add it?`;
}

const CONFIRM_INTENT_PHRASES = new Set([
  'yes',
  'yeah',
  'yep',
  'yup',
  'sure',
  'ok',
  'okay',
  'haan',
  'han',
  'ha',
  'yes please',
  'yes add it',
  'yes add',
  'yeah add it',
  'add it',
  'add',
  'confirm',
  'confirm it',
  'yes confirm',
  'yes confirm it',
  'please add it',
  'please confirm',
  'go ahead',
  'yes go ahead',
  'sure go ahead',
  'save it',
  'yes save it',
  'log it',
  'yes log it',
  'do it',
  'yes do it',
  'ok do it',
  'okay do it',
  'ok add it',
  'okay add it',
  'update it',
  'yes update it',
  'delete it',
  'yes delete it',
  'record it',
  'yes record it',
  'pay it',
  'yes pay it',
  'mark it paid',
  'haan add kar do',
  'add kar do',
  'haan kar do',
]);

const CANCEL_INTENT_PHRASES = new Set([
  'no',
  'nope',
  'nah',
  'nahi',
  'cancel',
  'cancel it',
  'no cancel',
  'no cancel it',
  'dont add it',
  'do not add it',
  'dont add',
  'do not add',
  'dont update',
  'dont update it',
  'do not update',
  'do not update it',
  'dont delete',
  'dont delete it',
  'do not delete',
  'do not delete it',
  'leave it',
  'forget it',
  'no thanks',
  'no thank you',
  'never mind',
  'nevermind',
  'discard',
  'discard it',
  'skip',
  'skip it',
  'stop',
  'mat add karo',
  'nahi mat karo',
]);

const AMBIGUOUS_MODIFIER_PATTERN = /\b(\d+|change|edit|instead|actually|wait|but|make it|fix)\b/i;

/**
 * Deterministic voice matcher for explicit confirmation/cancellation when any
 * financial action is staged. Rejects ambiguous phrases containing numbers or
 * edit modifiers so corrections always flow to Gemini.
 */
export function matchVoiceConfirmationIntent(
  transcript: string
): 'confirm' | 'cancel' | null {
  const normalized = transcript
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!normalized || AMBIGUOUS_MODIFIER_PATTERN.test(normalized)) {
    return null;
  }
  if (CONFIRM_INTENT_PHRASES.has(normalized)) {
    return 'confirm';
  }
  if (CANCEL_INTENT_PHRASES.has(normalized)) {
    return 'cancel';
  }
  return null;
}

async function fetchUserDebts(uid: string | undefined): Promise<DebtEntry[]> {
  const services = getFirebaseServices();
  if (!uid || !services) return [];
  const snap = await getDocs(
    query(collection(services.firestore, 'users', uid, 'debts'), orderBy('date', 'desc'))
  ).catch(() => null);
  return (snap?.docs ?? []).map((d) => mapDebtDoc(d as QueryDocumentSnapshot));
}

async function fetchUserRecurring(uid: string | undefined): Promise<RecurringItem[]> {
  const services = getFirebaseServices();
  if (!uid || !services) return [];
  const snap = await getDocs(
    query(collection(services.firestore, 'users', uid, 'recurring'), orderBy('nextDueDate', 'asc'))
  ).catch(() => null);
  return (snap?.docs ?? []).map((d) => mapRecurringDoc(d as QueryDocumentSnapshot));
}

async function fetchUserGoals(uid: string | undefined): Promise<Goal[]> {
  const services = getFirebaseServices();
  if (!uid || !services) return [];
  const snap = await getDocs(
    query(
      collection(services.firestore, 'users', uid, 'goals'),
      orderBy('target', 'desc'),
      limit(25)
    )
  ).catch(() => null);
  return (snap?.docs ?? []).map((docSnap) => {
    const data = docSnap.data() as Partial<Goal>;
    return {
      id: docSnap.id,
      name: typeof data.name === 'string' ? data.name : 'Goal',
      emoji: typeof data.emoji === 'string' && data.emoji.length > 0 ? data.emoji : '🎯',
      target: typeof data.target === 'number' ? Math.round(data.target) : 0,
      saved: typeof data.saved === 'number' ? Math.round(data.saved) : 0,
      deadline:
        data.deadline && typeof (data.deadline as Timestamp).toDate === 'function'
          ? (data.deadline as Timestamp)
          : null,
      hasPendingWrites: docSnap.metadata?.hasPendingWrites ?? false,
    };
  });
}

async function fetchUserEvents(uid: string | undefined): Promise<SeasonEvent[]> {
  const services = getFirebaseServices();
  if (!uid || !services) return [];
  const snap = await getDocs(
    query(collection(services.firestore, 'users', uid, 'events'), orderBy('date', 'asc'))
  ).catch(() => null);
  return (snap?.docs ?? []).map((d) => mapSeasonEventDoc(d as QueryDocumentSnapshot));
}

async function fetchRecentTransactions(
  uid: string | undefined,
  maxItems = 40
): Promise<ExpenseTransaction[]> {
  const services = getFirebaseServices();
  if (!uid || !services) return [];
  const snap = await getDocs(
    query(
      collection(services.firestore, 'users', uid, 'transactions'),
      orderBy('createdAt', 'desc'),
      limit(maxItems)
    )
  ).catch(() => null);
  return (snap?.docs ?? []).map((d) => mapTransactionDoc(d as QueryDocumentSnapshot));
}

async function computeBudgetSnapshot(
  ctx: LumaToolRuntimeContext,
  now: Date
): Promise<{
  currency: CurrencyMeta;
  metrics: ReturnType<typeof computeThirtyDayBudgetMetrics>;
  unpaidBillsMinor: number;
  safeMetrics: ReturnType<typeof computeSafeToSpendMetrics>;
}> {
  const currency = CURRENCY_MAP[ctx.profile?.currency ?? 'INR'];
  const uid = useAuthStore.getState().user?.uid;
  const services = getFirebaseServices();
  const overallBudget = ctx.budgets.find((b) => b.categoryId === 'overall');
  const cachedLimit = uid ? getCachedMonthlyBudgetMinor(uid) : 0;
  const monthlyBudgetMinor =
    overallBudget?.limit ??
    ctx.profile?.monthlyBudgetLimit ??
    (cachedLimit > 0 ? cachedLimit : ctx.profile?.monthlyIncome ?? 0);

  const cycleWindow = resolveBudgetCycle({
    storedStartKey:
      ctx.profile?.budgetCycleStartKey ?? (uid ? getCachedBudgetCycleStartKey(uid) : undefined),
    now,
  });

  let cycleTxs: BudgetTransactionLike[] = [];
  if (uid && services) {
    const snap = await getDocs(
      query(
        collection(services.firestore, 'users', uid, 'transactions'),
        where('date', '>=', Timestamp.fromDate(cycleWindow.startDate)),
        where('date', '<', Timestamp.fromDate(cycleWindow.endDate)),
        orderBy('date', 'desc')
      )
    ).catch(() => null);
    cycleTxs = (snap?.docs ?? []).map((d) => {
      const data = d.data() as {
        amount?: unknown;
        type?: unknown;
        categoryId?: unknown;
        date?: unknown;
      };
      const t: TransactionType =
        data.type === 'income' || data.type === 'transfer' ? data.type : 'expense';
      return {
        amount: typeof data.amount === 'number' ? data.amount : 0,
        type: t,
        categoryId: typeof data.categoryId === 'string' ? data.categoryId : undefined,
        date: (data.date as Timestamp | undefined) ?? Timestamp.fromDate(now),
      };
    });
  }

  const metrics = computeThirtyDayBudgetMetrics({
    monthlyBudgetMinor,
    cycleStartKey: cycleWindow.startKey,
    transactions: cycleTxs,
    now,
  });
  const recurring = await fetchUserRecurring(uid);
  const unpaidBillsMinor = computeUnpaidBillsBeforeMonthEnd(recurring, now);
  const safeMetrics = computeSafeToSpendMetrics({
    budgetMinor: metrics.monthlyBudgetMinor,
    spentMinor: metrics.cycleSpentMinor,
    unpaidBillsMinor,
    daysLeft: metrics.cycle.daysRemaining,
    minorMultiplier: currency.minorMultiplier,
  });

  return { currency, metrics, unpaidBillsMinor, safeMetrics };
}

function statusPrefix(status: TransactionWriteStatus, savedVerb: string, queuedVerb: string): string {
  return status === 'queued' ? queuedVerb : savedVerb;
}

export async function persistPendingLumaAction(
  ctx: LumaToolRuntimeContext
): Promise<
  | { ok: true; status: TransactionWriteStatus; message: string }
  | { ok: false; message: string }
> {
  const pending = ctx.getPendingAction();
  if (!pending) {
    return { ok: false, message: 'There is no pending action to confirm right now.' };
  }

  const deduped = getDedupedActionResult(pending.requestKey);
  if (deduped) {
    ctx.setPendingAction(null);
    return { ok: true, status: deduped.status, message: deduped.message };
  }

  const currency = CURRENCY_MAP[ctx.profile?.currency ?? 'INR'];
  const payload = pending.payload;

  const finalize = (status: TransactionWriteStatus, message: string) => {
    persistedRequestKeys.set(pending.requestKey, {
      status,
      message,
      recordedAtMs: Date.now(),
    });
    ctx.setPendingAction(null);
    ctx.onActionPersisted?.(message);
    return { ok: true as const, status, message };
  };

  try {
    if (!payload) {
      const result = await commitExtractedTransactions({
        items: [
          {
            amountMajor: pending.amountMajor,
            type: pending.type,
            account: pending.account,
            categoryId: pending.categoryId,
            merchant: pending.merchant,
            dateIso: pending.dateIso,
            note: pending.note,
          },
        ],
        categories: ctx.categories,
        currency,
        source: 'voice',
        requestKey: pending.requestKey,
      });
      return finalize(result.status, result.confirmationMessage);
    }

    if (payload.kind === 'transaction_edit') {
      const res = await executeAiEditCommand({
        command: {
          toAmountMajor: payload.toAmountMajor,
          toMerchant: payload.toMerchant,
          toCategoryId: payload.toCategoryId,
          toAccount: payload.toAccount,
          toDateIso: payload.toDateIso,
          useLast: true,
        },
        recentTransactions: [payload.targetTx],
        categories: ctx.categories,
        currency,
        requestKey: pending.requestKey,
      });
      if (res.status === 'clarify') {
        return { ok: false, message: res.question };
      }
      return finalize(res.writeStatus, res.message);
    }

    if (payload.kind === 'transaction_delete') {
      const res = await executeAiDeleteCommand({
        command: { onlyLast: true },
        recentTransactions: [payload.targetTx],
        currency,
        requestKey: pending.requestKey,
      });
      if (res.status === 'clarify') {
        return { ok: false, message: res.question };
      }
      return finalize(res.writeStatus, res.message);
    }

    if (payload.kind === 'udhaar_add') {
      const { status } = await addDebtAsync({
        person: payload.person,
        amount: payload.amountMinor,
        direction: payload.direction,
        account: payload.account,
        date: isoDateToNoonLocalDate(payload.dateIso),
        note: payload.note,
        skipBalanceChange: payload.skipBalanceChange,
      });
      const fmt = formatMajor(payload.amountMinor, currency);
      const relation =
        payload.direction === 'theyOwe'
          ? `${payload.person} owes you ${fmt}`
          : `you owe ${payload.person} ${fmt}`;
      const msg = `${statusPrefix(status, 'Added', 'Queued')} Udhaar entry: ${relation}${status === 'queued' ? ' — will sync when online.' : '.'}`;
      return finalize(status, msg);
    }

    if (payload.kind === 'udhaar_payment') {
      const status = await addDebtPaymentAsync(payload.debt, {
        amount: payload.amountMinor,
        account: payload.account,
        date: isoDateToNoonLocalDate(payload.dateIso),
        note: payload.note,
        skipBalanceChange: payload.skipBalanceChange,
      });
      const fmt = formatMajor(payload.amountMinor, currency);
      const dirText =
        payload.debt.direction === 'theyOwe'
          ? `from ${payload.debt.person}`
          : `to ${payload.debt.person}`;
      const msg = `${statusPrefix(status, 'Recorded', 'Queued')} ${fmt} repayment ${dirText}${status === 'queued' ? ' — will sync when online.' : '.'}`;
      return finalize(status, msg);
    }

    if (payload.kind === 'udhaar_delete') {
      const status = await deleteDebtAsync(payload.debt);
      const fmt = formatMajor(payload.debt.amount, currency);
      const msg = `${statusPrefix(status, 'Deleted', 'Queued deletion of')} ${fmt} Udhaar entry for ${payload.debt.person}${status === 'queued' ? ' — will sync when online.' : '.'}`;
      return finalize(status, msg);
    }

    if (payload.kind === 'budget_update') {
      const status = await setCategoryBudgetAsync(
        payload.month,
        payload.categoryId,
        payload.limitMinor
      );
      const fmt = formatMajor(payload.limitMinor, currency);
      const label =
        payload.categoryId === 'overall' ? 'monthly budget' : `${payload.categoryName} budget`;
      const msg = `${statusPrefix(status, 'Updated', 'Queued update for')} ${label} to ${fmt}${status === 'queued' ? ' — will sync when online.' : '.'}`;
      return finalize(status, msg);
    }

    if (payload.kind === 'balance_update') {
      const status = await saveUserBalancesAsync(payload.bankMinor, payload.cashMinor);
      const parts: string[] = [];
      if (payload.changedBank) parts.push(`Bank ${formatMajor(payload.bankMinor, currency)}`);
      if (payload.changedCash) parts.push(`Cash ${formatMajor(payload.cashMinor, currency)}`);
      const msg = `${statusPrefix(status, 'Updated', 'Queued update for')} ${parts.join(' and ')}${status === 'queued' ? ' — will sync when online.' : '.'}`;
      return finalize(status, msg);
    }

    if (payload.kind === 'recurring_add') {
      const { status } = await addRecurringItemAsync(
        {
          name: payload.name,
          amount: payload.amountMinor,
          type: payload.txType,
          categoryId: payload.categoryId,
          account: payload.account,
          frequency: payload.frequency,
          nextDueDate: isoDateToNoonLocalDate(payload.nextDueIso),
          active: true,
        },
        currency.code
      );
      const fmt = formatMajor(payload.amountMinor, currency);
      const msg = `${statusPrefix(status, 'Added', 'Queued')} ${payload.frequency} recurring ${payload.txType} ${payload.name} (${fmt})${status === 'queued' ? ' — will sync when online.' : '.'}`;
      return finalize(status, msg);
    }

    if (payload.kind === 'recurring_update') {
      const status = await updateRecurringItemAsync(
        payload.existingId,
        {
          name: payload.name,
          amount: payload.amountMinor,
          type: payload.txType,
          categoryId: payload.categoryId,
          account: payload.account,
          frequency: payload.frequency,
          nextDueDate: isoDateToNoonLocalDate(payload.nextDueIso),
          active: payload.active,
        },
        currency.code
      );
      const fmt = formatMajor(payload.amountMinor, currency);
      const msg = `${statusPrefix(status, 'Updated', 'Queued update for')} recurring ${payload.name} (${fmt}, ${payload.frequency})${status === 'queued' ? ' — will sync when online.' : '.'}`;
      return finalize(status, msg);
    }

    if (payload.kind === 'recurring_mark_paid') {
      const res = await markRecurringPaidAsync(payload.item, currency.code);
      const fmt = formatMajor(payload.item.amount, currency);
      const msg = res.skippedDuplicate
        ? `${payload.item.name} (${fmt}) is already being recorded.`
        : `${statusPrefix(res.status, 'Marked', 'Queued')} ${payload.item.name} (${fmt}) as paid${res.status === 'queued' ? ' — will sync when online.' : '.'}`;
      return finalize(res.status, msg);
    }

    if (payload.kind === 'recurring_skip') {
      const status = await skipRecurringOccurrenceAsync(payload.item, currency.code);
      const msg = `${statusPrefix(status, 'Skipped', 'Queued skip for')} this occurrence of ${payload.item.name}${status === 'queued' ? ' — will sync when online.' : '.'}`;
      return finalize(status, msg);
    }

    if (payload.kind === 'goal_create') {
      const { status } = await saveGoalAsync({
        name: payload.name,
        emoji: payload.emoji,
        targetMinor: payload.targetMinor,
        savedMinor: payload.savedMinor,
        deadline: payload.deadlineIso ? isoDateToNoonLocalDate(payload.deadlineIso) : null,
      });
      const fmt = formatMajor(payload.targetMinor, currency);
      const msg = `${statusPrefix(status, 'Created', 'Queued')} savings goal "${payload.name}" (${fmt})${status === 'queued' ? ' — will sync when online.' : '.'}`;
      return finalize(status, msg);
    }

    if (payload.kind === 'goal_contribute') {
      const status = await addGoalContributionAsync(payload.goal, payload.addMinor);
      const fmt = formatMajor(payload.addMinor, currency);
      const msg = `${statusPrefix(status, 'Added', 'Queued')} ${fmt} to your "${payload.goal.name}" goal${status === 'queued' ? ' — will sync when online.' : '.'}`;
      return finalize(status, msg);
    }

    if (payload.kind === 'event_add') {
      const { status } = await addSeasonEventAsync(
        {
          name: payload.name,
          expectedCost: payload.expectedCostMinor,
          alreadySaved: payload.alreadySavedMinor,
          date: isoDateToNoonLocalDate(payload.dateIso),
        },
        currency.code
      );
      const fmt = formatMajor(payload.expectedCostMinor, currency);
      const msg = `${statusPrefix(status, 'Added', 'Queued')} upcoming event "${payload.name}" (${fmt})${status === 'queued' ? ' — will sync when online.' : '.'}`;
      return finalize(status, msg);
    }

    return { ok: false, message: 'Unsupported pending action.' };
  } catch (error: unknown) {
    return {
      ok: false,
      message:
        error instanceof Error
          ? error.message
          : 'Could not save that change right now. Nothing was changed.',
    };
  }
}

export async function executeLumaToolCall(
  name: string,
  rawArgs: Record<string, unknown> | undefined,
  ctx: LumaToolRuntimeContext,
  now: Date = new Date()
): Promise<Record<string, unknown>> {
  const args = rawArgs ?? {};
  const currency = CURRENCY_MAP[ctx.profile?.currency ?? 'INR'];
  const uid = useAuthStore.getState().user?.uid;

  if (name === 'propose_transaction') {
    const amountRaw = parsePositiveAmount(args.amountMajor);
    if (amountRaw === null) {
      return {
        status: 'needs_clarification',
        message: 'Ask the user for the exact positive amount before staging a transaction.',
      };
    }

    const txType: 'expense' | 'income' | 'transfer' =
      args.type === 'income' || args.type === 'transfer' ? args.type : 'expense';
    const account: AccountType = args.account === 'cash' ? 'cash' : 'bank';
    const description =
      typeof args.description === 'string' && args.description.trim().length > 0
        ? args.description.trim()
        : txType === 'transfer'
          ? account === 'cash'
            ? 'Cash → Bank'
            : 'Bank → Cash'
          : '';
    if (!description) {
      return {
        status: 'needs_clarification',
        message: 'Ask the user what the transaction was for before staging it.',
      };
    }

    const requestedCat =
      typeof args.category === 'string' && args.category.trim().length > 0
        ? args.category.trim()
        : txType === 'income'
          ? 'income'
          : txType === 'transfer'
            ? 'transfer'
            : 'other';
    const categoryId = resolveCategoryForTransaction(requestedCat, txType, ctx.categories);
    const categoryName = ctx.categories.find((c) => c.id === categoryId)?.name ?? categoryId;
    const dateIso = parseIsoDateOrDefault(args.dateIso, now);
    const note = typeof args.note === 'string' ? args.note.trim() : description;
    const amountMinor = Math.round(amountRaw * currency.minorMultiplier);
    const { id, requestKey } = nextPendingIds(amountMinor);

    const pending: LumaPendingAction = {
      id,
      requestKey,
      kind: 'transaction',
      type: txType,
      amountMajor: amountMinor / currency.minorMultiplier,
      amountMinor,
      merchant: description,
      categoryId,
      categoryName,
      account,
      dateIso,
      note,
      prompt: buildPendingConfirmationPrompt({
        amountMinor,
        merchant: description,
        type: txType,
        account,
        currency,
      }),
    };
    ctx.setPendingAction(pending);
    return {
      status: 'awaiting_confirmation',
      prompt: pending.prompt,
      amount: formatMajor(pending.amountMinor, currency),
      merchant: pending.merchant,
      category: pending.categoryName,
      account: pending.account,
      dateIso: pending.dateIso,
    };
  }

  if (name === 'propose_transaction_action') {
    const action = args.action === 'delete' ? 'delete' : args.action === 'edit' ? 'edit' : null;
    if (!action) {
      return { status: 'needs_clarification', message: 'Specify whether to edit or delete a transaction.' };
    }
    const recent = await fetchRecentTransactions(uid, 40);
    if (recent.length === 0) {
      return { status: 'needs_clarification', message: 'No recent transactions found.' };
    }

    const filterType =
      args.targetType === 'expense' || args.targetType === 'income' || args.targetType === 'transfer'
        ? args.targetType
        : undefined;
    let candidates = recent.filter((t) => (filterType ? t.type === filterType : true));
    const fromAmt = parsePositiveAmount(args.fromAmountMajor);
    if (fromAmt !== null) {
      const targetMinor = Math.round(fromAmt * currency.minorMultiplier);
      candidates = candidates.filter((t) => t.amount === targetMinor);
    }
    const targetDesc = typeof args.targetDescription === 'string' ? args.targetDescription.trim().toLowerCase() : '';
    if (targetDesc) {
      candidates = candidates.filter(
        (t) => t.merchant.toLowerCase().includes(targetDesc) || t.note.toLowerCase().includes(targetDesc)
      );
    }
    if (candidates.length === 0) {
      return { status: 'needs_clarification', message: 'Could not find a matching recent transaction.' };
    }
    if (candidates.length > 1 && args.useLast !== true) {
      return {
        status: 'needs_clarification',
        message: `Found ${candidates.length} matching transactions. Ask which one (for example, "${candidates[0]!.merchant}" or "the last one").`,
      };
    }

    const targetTx = candidates[0]!;
    if (action === 'delete') {
      const { id, requestKey } = nextPendingIds(targetTx.amount);
      const prompt = `Delete the ${formatMajor(targetTx.amount, currency)} ${targetTx.merchant} ${targetTx.type}?`;
      const pending: LumaPendingAction = {
        id,
        requestKey,
        kind: 'transaction_delete',
        type: targetTx.type,
        amountMajor: targetTx.amount / currency.minorMultiplier,
        amountMinor: targetTx.amount,
        merchant: targetTx.merchant,
        categoryId: targetTx.categoryId,
        categoryName: ctx.categories.find((c) => c.id === targetTx.categoryId)?.name ?? targetTx.categoryId,
        account: targetTx.account === 'cash' ? 'cash' : 'bank',
        dateIso: safeDayKey(targetTx.date),
        note: targetTx.note,
        prompt,
        payload: { kind: 'transaction_delete', targetTx },
      };
      ctx.setPendingAction(pending);
      return { status: 'awaiting_confirmation', prompt };
    }

    const toAmountMajor = parsePositiveAmount(args.toAmountMajor) ?? undefined;
    const toMerchant = typeof args.toMerchant === 'string' && args.toMerchant.trim() ? args.toMerchant.trim() : undefined;
    const toCategoryId =
      typeof args.toCategory === 'string' && args.toCategory.trim()
        ? resolveCategoryForTransaction(args.toCategory.trim(), targetTx.type, ctx.categories)
        : undefined;
    const toAccount: AccountType | undefined =
      args.toAccount === 'cash' || args.toAccount === 'bank' ? args.toAccount : undefined;
    const toDateIso =
      typeof args.toDateIso === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(args.toDateIso.trim())
        ? args.toDateIso.trim()
        : undefined;

    if (toAmountMajor === undefined && !toMerchant && !toCategoryId && !toAccount && !toDateIso) {
      return { status: 'needs_clarification', message: 'Ask what should be changed on that transaction.' };
    }

    const nextMinor = toAmountMajor !== undefined ? Math.round(toAmountMajor * currency.minorMultiplier) : targetTx.amount;
    const changes: string[] = [];
    if (toAmountMajor !== undefined) changes.push(`amount to ${formatMajor(nextMinor, currency)}`);
    if (toMerchant) changes.push(`name to ${toMerchant}`);
    if (toAccount) changes.push(`account to ${toAccount}`);
    if (toCategoryId) {
      const catName = ctx.categories.find((c) => c.id === toCategoryId)?.name ?? toCategoryId;
      changes.push(`category to ${catName}`);
    }
    if (toDateIso) changes.push(`date to ${toDateIso}`);

    const { id, requestKey } = nextPendingIds(nextMinor);
    const prompt = `Update ${targetTx.merchant} (${formatMajor(targetTx.amount, currency)}): set ${changes.join(', ')}?`;
    const pending: LumaPendingAction = {
      id,
      requestKey,
      kind: 'transaction_edit',
      type: targetTx.type,
      amountMajor: nextMinor / currency.minorMultiplier,
      amountMinor: nextMinor,
      merchant: toMerchant ?? targetTx.merchant,
      categoryId: toCategoryId ?? targetTx.categoryId,
      categoryName: ctx.categories.find((c) => c.id === (toCategoryId ?? targetTx.categoryId))?.name ?? targetTx.categoryId,
      account: toAccount ?? (targetTx.account === 'cash' ? 'cash' : 'bank'),
      dateIso: toDateIso ?? safeDayKey(targetTx.date),
      note: targetTx.note,
      prompt,
      payload: {
        kind: 'transaction_edit',
        targetTx,
        toAmountMajor,
        toMerchant,
        toCategoryId,
        toAccount,
        toDateIso,
      },
    };
    ctx.setPendingAction(pending);
    return { status: 'awaiting_confirmation', prompt };
  }

  if (name === 'propose_udhaar_action') {
    const action =
      args.action === 'add' || args.action === 'payment' || args.action === 'delete'
        ? args.action
        : null;
    const person = typeof args.person === 'string' ? args.person.trim() : '';
    if (!action || !person) {
      return {
        status: 'needs_clarification',
        message: 'Ask for the person’s name and whether you lent, borrowed, or received a repayment.',
      };
    }

    const account: AccountType = args.account === 'cash' ? 'cash' : 'bank';
    const dateIso = parseIsoDateOrDefault(args.dateIso, now);
    const note = typeof args.note === 'string' ? args.note.trim() : '';
    const skipBalanceChange = args.skipBalanceChange === true;

    if (action === 'add') {
      const amountRaw = parsePositiveAmount(args.amountMajor);
      if (amountRaw === null) {
        return { status: 'needs_clarification', message: `Ask how much to record for ${person}.` };
      }
      if (args.direction !== 'theyOwe' && args.direction !== 'iOwe') {
        return {
          status: 'needs_clarification',
          message: `Ask whether you lent money to ${person} or borrowed from ${person}.`,
        };
      }
      const direction: DebtDirection = args.direction;
      const amountMinor = Math.round(amountRaw * currency.minorMultiplier);
      const { id, requestKey } = nextPendingIds(amountMinor);
      const fmt = formatMajor(amountMinor, currency);
      const prompt =
        direction === 'theyOwe'
          ? `Add Udhaar: ${person} owes you ${fmt}${account === 'cash' ? ' (Cash)' : ''}?`
          : `Add Udhaar: you owe ${person} ${fmt}${account === 'cash' ? ' (Cash)' : ''}?`;
      const pending: LumaPendingAction = {
        id,
        requestKey,
        kind: 'udhaar_add',
        type: direction === 'theyOwe' ? 'expense' : 'income',
        amountMajor: amountMinor / currency.minorMultiplier,
        amountMinor,
        merchant: person,
        categoryId: 'udhaar',
        categoryName: 'Udhaar',
        account,
        dateIso,
        note,
        prompt,
        payload: {
          kind: 'udhaar_add',
          person,
          direction,
          amountMinor,
          account,
          dateIso,
          note,
          skipBalanceChange,
        },
      };
      ctx.setPendingAction(pending);
      return { status: 'awaiting_confirmation', prompt };
    }

    const debts = await fetchUserDebts(uid);
    const personKey = person.toLowerCase();
    let matching = debts.filter((d) => d.person.trim().toLowerCase().includes(personKey));
    if (args.direction === 'theyOwe' || args.direction === 'iOwe') {
      matching = matching.filter((d) => d.direction === args.direction);
    }
    if (action === 'payment') {
      matching = matching.filter((d) => getDebtPendingMinor(d) > 0);
    }
    if (matching.length === 0) {
      return {
        status: 'needs_clarification',
        message: `No ${action === 'payment' ? 'open ' : ''}Udhaar entry found for ${person}.`,
      };
    }

    const distinctDirections = new Set(matching.map((d) => d.direction));
    if (distinctDirections.size > 1) {
      return {
        status: 'needs_clarification',
        message: `You have both lent and borrowed Udhaar entries with ${person}. Ask which one this applies to.`,
      };
    }

    const targetDebt = matching[0]!;
    if (action === 'delete') {
      const { id, requestKey } = nextPendingIds(targetDebt.amount);
      const prompt = `Delete the ${formatMajor(targetDebt.amount, currency)} Udhaar entry for ${targetDebt.person}?`;
      const pending: LumaPendingAction = {
        id,
        requestKey,
        kind: 'udhaar_delete',
        type: 'expense',
        amountMajor: targetDebt.amount / currency.minorMultiplier,
        amountMinor: targetDebt.amount,
        merchant: targetDebt.person,
        categoryId: 'udhaar',
        categoryName: 'Udhaar',
        account: targetDebt.account === 'cash' ? 'cash' : 'bank',
        dateIso: safeDayKey(targetDebt.date),
        note: targetDebt.note,
        prompt,
        payload: { kind: 'udhaar_delete', debt: targetDebt },
      };
      ctx.setPendingAction(pending);
      return { status: 'awaiting_confirmation', prompt };
    }

    const amountRaw = parsePositiveAmount(args.amountMajor);
    if (amountRaw === null) {
      return { status: 'needs_clarification', message: `Ask for the repayment amount with ${targetDebt.person}.` };
    }
    const amountMinor = Math.round(amountRaw * currency.minorMultiplier);
    const pendingMinor = getDebtPendingMinor(targetDebt);
    if (amountMinor > pendingMinor) {
      return {
        status: 'needs_clarification',
        message: `The open balance for ${targetDebt.person} is ${formatMajor(pendingMinor, currency)}. Ask if they meant that amount.`,
      };
    }

    const { id, requestKey } = nextPendingIds(amountMinor);
    const fmt = formatMajor(amountMinor, currency);
    const prompt =
      targetDebt.direction === 'theyOwe'
        ? `Record ${fmt} repayment received from ${targetDebt.person}?`
        : `Record ${fmt} repayment paid to ${targetDebt.person}?`;
    const pending: LumaPendingAction = {
      id,
      requestKey,
      kind: 'udhaar_payment',
      type: targetDebt.direction === 'theyOwe' ? 'income' : 'expense',
      amountMajor: amountMinor / currency.minorMultiplier,
      amountMinor,
      merchant: targetDebt.person,
      categoryId: 'udhaar',
      categoryName: 'Udhaar',
      account,
      dateIso,
      note,
      prompt,
      payload: {
        kind: 'udhaar_payment',
        debt: targetDebt,
        amountMinor,
        account,
        dateIso,
        note,
        skipBalanceChange,
      },
    };
    ctx.setPendingAction(pending);
    return { status: 'awaiting_confirmation', prompt };
  }

  if (name === 'propose_budget_update') {
    const limitRaw = parsePositiveAmount(args.limitMajor);
    if (limitRaw === null) {
      return { status: 'needs_clarification', message: 'Ask for the new positive budget amount.' };
    }
    const month =
      typeof args.month === 'string' && /^\d{4}-\d{2}$/.test(args.month.trim())
        ? args.month.trim()
        : getMonthKey(now);
    const rawCat = typeof args.category === 'string' ? args.category.trim() : '';
    const isOverall = !rawCat || rawCat.toLowerCase() === 'overall' || rawCat.toLowerCase() === 'monthly';
    const categoryId = isOverall
      ? 'overall'
      : resolveCategoryForTransaction(rawCat, 'expense', ctx.categories);
    const categoryName = isOverall
      ? 'Monthly budget'
      : ctx.categories.find((c) => c.id === categoryId)?.name ?? categoryId;
    const limitMinor = Math.round(limitRaw * currency.minorMultiplier);
    const { id, requestKey } = nextPendingIds(limitMinor);
    const prompt = isOverall
      ? `Set your monthly budget to ${formatMajor(limitMinor, currency)}?`
      : `Set your ${categoryName} budget to ${formatMajor(limitMinor, currency)} for ${month}?`;
    const pending: LumaPendingAction = {
      id,
      requestKey,
      kind: 'budget_update',
      type: 'expense',
      amountMajor: limitMinor / currency.minorMultiplier,
      amountMinor: limitMinor,
      merchant: categoryName,
      categoryId,
      categoryName,
      account: 'bank',
      dateIso: getDayKey(now),
      note: month,
      prompt,
      payload: { kind: 'budget_update', month, categoryId, categoryName, limitMinor },
    };
    ctx.setPendingAction(pending);
    return { status: 'awaiting_confirmation', prompt };
  }

  if (name === 'propose_balance_update') {
    const bankRaw = args.bankMajor !== undefined ? parseNonNegativeAmount(args.bankMajor) : null;
    const cashRaw = args.cashMajor !== undefined ? parseNonNegativeAmount(args.cashMajor) : null;
    if (bankRaw === null && cashRaw === null) {
      return {
        status: 'needs_clarification',
        message: 'Ask whether to update Bank or Cash balance and the new amount.',
      };
    }
    const currentBank = ctx.profile?.balances?.bank ?? 0;
    const currentCash = ctx.profile?.balances?.cash ?? 0;
    const bankMinor = bankRaw !== null ? Math.round(bankRaw * currency.minorMultiplier) : currentBank;
    const cashMinor = cashRaw !== null ? Math.round(cashRaw * currency.minorMultiplier) : currentCash;
    const parts: string[] = [];
    if (bankRaw !== null) parts.push(`Bank balance to ${formatMajor(bankMinor, currency)}`);
    if (cashRaw !== null) parts.push(`Cash balance to ${formatMajor(cashMinor, currency)}`);
    const { id, requestKey } = nextPendingIds(bankMinor + cashMinor);
    const prompt = `Update your ${parts.join(' and ')}?`;
    const pending: LumaPendingAction = {
      id,
      requestKey,
      kind: 'balance_update',
      type: 'transfer',
      amountMajor: (bankMinor + cashMinor) / currency.minorMultiplier,
      amountMinor: bankMinor + cashMinor,
      merchant: 'Balances',
      categoryId: 'balance',
      categoryName: 'Balances',
      account: cashRaw !== null && bankRaw === null ? 'cash' : 'bank',
      dateIso: getDayKey(now),
      note: '',
      prompt,
      payload: {
        kind: 'balance_update',
        bankMinor,
        cashMinor,
        changedBank: bankRaw !== null,
        changedCash: cashRaw !== null,
      },
    };
    ctx.setPendingAction(pending);
    return { status: 'awaiting_confirmation', prompt };
  }

  if (name === 'propose_recurring_action') {
    const action =
      args.action === 'add' ||
      args.action === 'update' ||
      args.action === 'mark_paid' ||
      args.action === 'skip'
        ? args.action
        : null;
    const recName = typeof args.name === 'string' ? args.name.trim() : '';
    if (!action || !recName) {
      return { status: 'needs_clarification', message: 'Ask for the recurring bill name and action.' };
    }

    if (action === 'add') {
      const amountRaw = parsePositiveAmount(args.amountMajor);
      if (amountRaw === null) {
        return { status: 'needs_clarification', message: `Ask how much the ${recName} recurring amount is.` };
      }
      const txType: 'expense' | 'income' = args.type === 'income' ? 'income' : 'expense';
      const frequency: RecurringFrequency =
        args.frequency === 'weekly' || args.frequency === 'yearly' ? args.frequency : 'monthly';
      const account: AccountType = args.account === 'cash' ? 'cash' : 'bank';
      const categoryId = resolveCategoryForTransaction(
        typeof args.category === 'string' && args.category.trim() ? args.category.trim() : txType === 'income' ? 'income' : 'bills',
        txType,
        ctx.categories
      );
      const nextDueIso = parseIsoDateOrDefault(args.nextDueIso, now);
      const amountMinor = Math.round(amountRaw * currency.minorMultiplier);
      const { id, requestKey } = nextPendingIds(amountMinor);
      const prompt = `Add ${frequency} recurring ${txType}: ${recName} for ${formatMajor(amountMinor, currency)} (next due ${nextDueIso})?`;
      const pending: LumaPendingAction = {
        id,
        requestKey,
        kind: 'recurring_add',
        type: txType,
        amountMajor: amountMinor / currency.minorMultiplier,
        amountMinor,
        merchant: recName,
        categoryId,
        categoryName: ctx.categories.find((c) => c.id === categoryId)?.name ?? categoryId,
        account,
        dateIso: nextDueIso,
        note: frequency,
        prompt,
        payload: {
          kind: 'recurring_add',
          name: recName,
          amountMinor,
          txType,
          categoryId,
          account,
          frequency,
          nextDueIso,
        },
      };
      ctx.setPendingAction(pending);
      return { status: 'awaiting_confirmation', prompt };
    }

    const items = await fetchUserRecurring(uid);
    const needle = recName.toLowerCase();
    const matches = items.filter((item) => item.name.trim().toLowerCase().includes(needle));
    if (matches.length === 0) {
      return { status: 'needs_clarification', message: `No recurring bill found matching "${recName}".` };
    }
    if (matches.length > 1) {
      return {
        status: 'needs_clarification',
        message: `Found ${matches.length} recurring items matching "${recName}". Ask which one they meant.`,
      };
    }
    const item = matches[0]!;

    if (action === 'mark_paid') {
      const { id, requestKey } = nextPendingIds(item.amount);
      const prompt = `Mark ${item.name} (${formatMajor(item.amount, currency)}) as paid and log the transaction?`;
      const pending: LumaPendingAction = {
        id,
        requestKey,
        kind: 'recurring_mark_paid',
        type: item.type,
        amountMajor: item.amount / currency.minorMultiplier,
        amountMinor: item.amount,
        merchant: item.name,
        categoryId: item.categoryId,
        categoryName: item.categoryId,
        account: item.account === 'cash' ? 'cash' : 'bank',
        dateIso: getDayKey(now),
        note: item.frequency,
        prompt,
        payload: { kind: 'recurring_mark_paid', item },
      };
      ctx.setPendingAction(pending);
      return { status: 'awaiting_confirmation', prompt };
    }

    if (action === 'skip') {
      const { id, requestKey } = nextPendingIds(item.amount);
      const prompt = `Skip this due date for ${item.name} without recording a payment?`;
      const pending: LumaPendingAction = {
        id,
        requestKey,
        kind: 'recurring_skip',
        type: item.type,
        amountMajor: item.amount / currency.minorMultiplier,
        amountMinor: item.amount,
        merchant: item.name,
        categoryId: item.categoryId,
        categoryName: item.categoryId,
        account: item.account === 'cash' ? 'cash' : 'bank',
        dateIso: safeDayKey(item.nextDueDate),
        note: item.frequency,
        prompt,
        payload: { kind: 'recurring_skip', item },
      };
      ctx.setPendingAction(pending);
      return { status: 'awaiting_confirmation', prompt };
    }

    const nextAmountMinor =
      parsePositiveAmount(args.amountMajor) !== null
        ? Math.round(parsePositiveAmount(args.amountMajor)! * currency.minorMultiplier)
        : item.amount;
    const nextFreq: RecurringFrequency =
      args.frequency === 'weekly' || args.frequency === 'monthly' || args.frequency === 'yearly'
        ? args.frequency
        : item.frequency;
    const nextType: 'expense' | 'income' =
      args.type === 'income' || args.type === 'expense' ? args.type : item.type;
    const nextAccount: AccountType =
      args.account === 'cash' || args.account === 'bank'
        ? args.account
        : item.account === 'cash'
          ? 'cash'
          : 'bank';
    const nextDueIso =
      typeof args.nextDueIso === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(args.nextDueIso.trim())
        ? args.nextDueIso.trim()
        : safeDayKey(item.nextDueDate);
    const nextCategoryId =
      typeof args.category === 'string' && args.category.trim()
        ? resolveCategoryForTransaction(args.category.trim(), nextType, ctx.categories)
        : item.categoryId;
    const nextActive = typeof args.active === 'boolean' ? args.active : item.active;
    const { id, requestKey } = nextPendingIds(nextAmountMinor);
    const prompt = `Update recurring ${item.name} to ${formatMajor(nextAmountMinor, currency)} (${nextFreq}, next due ${nextDueIso})?`;
    const pending: LumaPendingAction = {
      id,
      requestKey,
      kind: 'recurring_update',
      type: nextType,
      amountMajor: nextAmountMinor / currency.minorMultiplier,
      amountMinor: nextAmountMinor,
      merchant: item.name,
      categoryId: nextCategoryId,
      categoryName: nextCategoryId,
      account: nextAccount,
      dateIso: nextDueIso,
      note: nextFreq,
      prompt,
      payload: {
        kind: 'recurring_update',
        existingId: item.id,
        name: item.name,
        amountMinor: nextAmountMinor,
        txType: nextType,
        categoryId: nextCategoryId,
        account: nextAccount,
        frequency: nextFreq,
        nextDueIso,
        active: nextActive,
      },
    };
    ctx.setPendingAction(pending);
    return { status: 'awaiting_confirmation', prompt };
  }

  if (name === 'propose_goal_action') {
    const action = args.action === 'create' || args.action === 'contribute' ? args.action : null;
    const goalName = typeof args.name === 'string' ? args.name.trim() : '';
    const amountRaw = parsePositiveAmount(args.amountMajor);
    if (!action || !goalName || amountRaw === null) {
      return {
        status: 'needs_clarification',
        message: 'Ask for the goal name and positive amount.',
      };
    }

    const amountMinor = Math.round(amountRaw * currency.minorMultiplier);
    if (action === 'create') {
      const savedRaw = parseNonNegativeAmount(args.savedMajor) ?? 0;
      const savedMinor = Math.round(savedRaw * currency.minorMultiplier);
      const emoji = typeof args.emoji === 'string' && args.emoji.trim() ? args.emoji.trim() : '🎯';
      const deadlineIso =
        typeof args.deadlineIso === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(args.deadlineIso.trim())
          ? args.deadlineIso.trim()
          : undefined;
      const { id, requestKey } = nextPendingIds(amountMinor);
      const prompt = `Create savings goal "${goalName}" with a target of ${formatMajor(amountMinor, currency)}?`;
      const pending: LumaPendingAction = {
        id,
        requestKey,
        kind: 'goal_create',
        type: 'transfer',
        amountMajor: amountMinor / currency.minorMultiplier,
        amountMinor,
        merchant: goalName,
        categoryId: 'goal',
        categoryName: 'Savings Goal',
        account: 'bank',
        dateIso: deadlineIso ?? getDayKey(now),
        note: '',
        prompt,
        payload: { kind: 'goal_create', name: goalName, emoji, targetMinor: amountMinor, savedMinor, deadlineIso },
      };
      ctx.setPendingAction(pending);
      return { status: 'awaiting_confirmation', prompt };
    }

    const goals = await fetchUserGoals(uid);
    const needle = goalName.toLowerCase();
    const matches = goals.filter((g) => g.name.trim().toLowerCase().includes(needle));
    if (matches.length === 0) {
      return { status: 'needs_clarification', message: `No savings goal found matching "${goalName}".` };
    }
    if (matches.length > 1) {
      return { status: 'needs_clarification', message: `Found ${matches.length} goals matching "${goalName}". Ask which one.` };
    }
    const goal = matches[0]!;
    const { id, requestKey } = nextPendingIds(amountMinor);
    const prompt = `Add ${formatMajor(amountMinor, currency)} to your "${goal.name}" savings goal?`;
    const pending: LumaPendingAction = {
      id,
      requestKey,
      kind: 'goal_contribute',
      type: 'transfer',
      amountMajor: amountMinor / currency.minorMultiplier,
      amountMinor,
      merchant: goal.name,
      categoryId: 'goal',
      categoryName: 'Savings Goal',
      account: 'bank',
      dateIso: getDayKey(now),
      note: '',
      prompt,
      payload: { kind: 'goal_contribute', goal, addMinor: amountMinor },
    };
    ctx.setPendingAction(pending);
    return { status: 'awaiting_confirmation', prompt };
  }

  if (name === 'propose_event_add') {
    const eventName = typeof args.name === 'string' ? args.name.trim() : '';
    const costRaw = parsePositiveAmount(args.expectedCostMajor);
    const dateIso =
      typeof args.dateIso === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(args.dateIso.trim())
        ? args.dateIso.trim()
        : null;
    if (!eventName || costRaw === null || !dateIso) {
      return {
        status: 'needs_clarification',
        message: 'Ask for the event name, expected cost, and date.',
      };
    }
    const savedRaw = parseNonNegativeAmount(args.alreadySavedMajor) ?? 0;
    const expectedCostMinor = Math.round(costRaw * currency.minorMultiplier);
    const alreadySavedMinor = Math.round(savedRaw * currency.minorMultiplier);
    const { id, requestKey } = nextPendingIds(expectedCostMinor);
    const prompt = `Add upcoming event "${eventName}" on ${dateIso} with expected cost ${formatMajor(expectedCostMinor, currency)}?`;
    const pending: LumaPendingAction = {
      id,
      requestKey,
      kind: 'event_add',
      type: 'expense',
      amountMajor: expectedCostMinor / currency.minorMultiplier,
      amountMinor: expectedCostMinor,
      merchant: eventName,
      categoryId: 'event',
      categoryName: 'Event',
      account: 'bank',
      dateIso,
      note: '',
      prompt,
      payload: { kind: 'event_add', name: eventName, expectedCostMinor, alreadySavedMinor, dateIso },
    };
    ctx.setPendingAction(pending);
    return { status: 'awaiting_confirmation', prompt };
  }

  if (name === 'confirm_pending_action') {
    const outcome = await persistPendingLumaAction(ctx);
    return outcome.ok
      ? { status: outcome.status, confirmation: outcome.message }
      : { status: 'error', message: outcome.message };
  }

  if (name === 'cancel_pending_action') {
    ctx.setPendingAction(null);
    return { status: 'cancelled', message: 'Okay, I cancelled that — nothing was changed.' };
  }

  if (name === 'get_account_balances') {
    const bankMinor = ctx.profile?.balances?.bank ?? 0;
    const cashMinor = ctx.profile?.balances?.cash ?? 0;
    return {
      currency: currency.code,
      bankBalance: formatMajor(bankMinor, currency),
      cashBalance: formatMajor(cashMinor, currency),
      totalBalance: formatMajor(bankMinor + cashMinor, currency),
      balancesConfigured: Boolean(ctx.profile?.balances),
    };
  }

  if (name === 'get_budget_summary') {
    const { currency: curr, metrics, unpaidBillsMinor, safeMetrics } =
      await computeBudgetSnapshot(ctx, now);
    const byCategory: Record<string, string> = {};
    for (const [catId, minor] of Object.entries(metrics.byCategoryMinor)) {
      const label = ctx.categories.find((c) => c.id === catId)?.name ?? catId;
      byCategory[label] = formatMajor(minor, curr);
    }
    return {
      monthlyBudget: formatMajor(metrics.monthlyBudgetMinor, curr),
      baseDailyAllowance: formatMajor(metrics.baseDailyAllowanceMinor, curr),
      todayBaseAllocation: formatMajor(metrics.todayBaseAllocationMinor, curr),
      priorSpent: formatMajor(metrics.priorSpentMinor, curr),
      todaySpent: formatMajor(metrics.todaySpentMinor, curr),
      todayOpeningAllowance: formatMajor(metrics.todayOpeningAllowanceMinor, curr),
      todayAvailable: formatMajor(metrics.todayAvailableMinor, curr),
      carryoverFromPriorDays: formatMajor(metrics.carryoverFromPriorDaysMinor, curr),
      deficitCarriedForward: formatMajor(metrics.deficitCarriedForwardMinor, curr),
      surplusCarriedForward: formatMajor(metrics.surplusCarriedForwardMinor, curr),
      cycleSpent: formatMajor(metrics.cycleSpentMinor, curr),
      remainingMonthlyBudget: formatMajor(metrics.remainingMonthlyBudgetMinor, curr),
      isOverMonthlyBudget: metrics.isOverMonthlyBudget,
      daysRemainingInCycle: metrics.cycle.daysRemaining,
      cycleStart: metrics.cycle.startKey,
      cycleEnd: metrics.cycle.inclusiveEndKey,
      unpaidBillsBeforeMonthEnd: formatMajor(unpaidBillsMinor, curr),
      safeDailyAfterBills: formatMajor(
        safeMetrics.safeDailyMajor * curr.minorMultiplier,
        curr
      ),
      byCategory,
    };
  }

  if (name === 'get_udhaar_summary') {
    const debts = await fetchUserDebts(uid);
    const totals = computeUdhaarTotals(debts);
    const groups = groupDebtsByPerson(debts);
    const personFilter =
      typeof args.person === 'string' && args.person.trim().length > 0
        ? args.person.trim().toLowerCase()
        : null;
    const filteredGroups = personFilter
      ? groups.filter((g) => g.person.toLowerCase().includes(personFilter))
      : groups;

    return {
      currency: currency.code,
      youWillGet: formatMajor(totals.youWillGetMinor, currency),
      youOwe: formatMajor(totals.youOweMinor, currency),
      netBalance: formatMajor(totals.youWillGetMinor - totals.youOweMinor, currency),
      contacts: filteredGroups.slice(0, 15).map((g) => ({
        person: g.person,
        theyOweYou: formatMajor(g.theyOwePendingMinor, currency),
        youOweThem: formatMajor(g.iOwePendingMinor, currency),
        net: formatMajor(g.netPendingMinor, currency),
        openEntries: g.entries
          .filter((e) => getDebtPendingMinor(e) > 0)
          .slice(0, 5)
          .map((e) => ({
            direction: e.direction,
            total: formatMajor(e.amount, currency),
            paid: formatMajor(getDebtPaidMinor(e), currency),
            pending: formatMajor(getDebtPendingMinor(e), currency),
            dateIso: safeDayKey(e.date),
            note: e.note,
          })),
      })),
    };
  }

  if (name === 'get_recurring_bills') {
    const items = await fetchUserRecurring(uid);
    const unpaidMinor = computeUnpaidBillsBeforeMonthEnd(items, now);
    return {
      currency: currency.code,
      unpaidBillsBeforeMonthEnd: formatMajor(unpaidMinor, currency),
      items: items.map((item) => ({
        name: item.name,
        amount: formatMajor(item.amount, currency),
        type: item.type,
        frequency: item.frequency,
        account: item.account,
        nextDueIso: safeDayKey(item.nextDueDate),
        active: item.active,
        isDue: isRecurringDue(item, now),
      })),
    };
  }

  if (name === 'get_upcoming_events') {
    const events = await fetchUserEvents(uid);
    return {
      currency: currency.code,
      events: events.map((ev) => ({
        name: ev.name,
        dateIso: safeDayKey(ev.date),
        expectedCost: formatMajor(ev.expectedCost, currency),
        alreadySaved: formatMajor(ev.alreadySaved, currency),
        remaining: formatMajor(Math.max(0, ev.expectedCost - ev.alreadySaved), currency),
      })),
    };
  }

  if (name === 'get_price_book') {
    const allItems = await loadExistingTrackedItems(uid);
    const search = typeof args.item === 'string' ? args.item : '';
    const filtered = sortAndFilterTrackedItems(allItems, search).slice(0, 12);
    return {
      currency: currency.code,
      items: filtered.map((item) => {
        const summary = getItemPriceSummary(item);
        return {
          name: item.displayName,
          unit: item.unit,
          latestPrice: summary.latestEntry
            ? formatMajor(summary.latestEntry.unitPrice, currency)
            : null,
          latestMerchant: summary.latestEntry?.merchant ?? null,
          cheapestPrice: summary.cheapestEntry
            ? formatMajor(summary.cheapestEntry.unitPrice, currency)
            : null,
          cheapestMerchant: summary.cheapestEntry?.merchant ?? null,
          comparison: buildMonthOverMonthComparison(item, currency),
        };
      }),
    };
  }

  if (name === 'get_categories') {
    return {
      categories: ctx.categories.map((c) => ({ id: c.id, name: c.name })),
      paymentMethods: ['bank', 'cash'],
    };
  }

  if (name === 'check_purchase_affordability') {
    const itemName = typeof args.itemName === 'string' && args.itemName.trim() ? args.itemName.trim() : 'this item';
    const priceRaw = parsePositiveAmount(args.priceMajor);
    if (priceRaw === null) {
      return { status: 'needs_clarification', message: 'Ask for the price of the item to check affordability.' };
    }
    const { currency: curr, metrics, unpaidBillsMinor } = await computeBudgetSnapshot(ctx, now);
    const goals = args.goalName ? await fetchUserGoals(uid) : [];
    const selectedGoal =
      typeof args.goalName === 'string' && args.goalName.trim()
        ? goals.find((g) => g.name.toLowerCase().includes(args.goalName!.toString().toLowerCase())) ?? null
        : null;
    const result = evaluatePurchaseCheck({
      itemName,
      priceMinor: Math.round(priceRaw * curr.minorMultiplier),
      budgetMinor: metrics.monthlyBudgetMinor,
      spentMinor: metrics.cycleSpentMinor,
      unpaidBillsMinor,
      daysLeft: metrics.cycle.daysRemaining,
      currency: curr,
      balances: ctx.profile?.balances,
      monthlyIncomeMinor: ctx.profile?.monthlyIncome ?? 0,
      selectedGoal,
    });
    return {
      itemName,
      price: formatMajor(Math.round(priceRaw * curr.minorMultiplier), curr),
      verdict: result.verdict,
      reason: result.reason,
      beforeSafeDaily: formatMajor(result.beforeSafeDailyMajor * curr.minorMultiplier, curr),
      afterSafeDaily: formatMajor(result.afterSafeDailyMajor * curr.minorMultiplier, curr),
      workHours: result.workHours,
      goalDelayDays: result.goalDelayDays,
    };
  }

  if (name === 'get_savings_goals') {
    const goals = await fetchUserGoals(uid);
    if (goals.length > 0) {
      return {
        currency: currency.code,
        goals: goals.map((g) => ({
          name: g.name,
          target: formatMajor(g.target, currency),
          saved: formatMajor(g.saved, currency),
          remaining: formatMajor(Math.max(0, g.target - g.saved), currency),
          progressPercent: g.target > 0 ? Math.min(100, Math.round((g.saved / g.target) * 100)) : 0,
          deadlineIso: g.deadline ? safeDayKey(g.deadline) : null,
        })),
      };
    }
    const context = await loadCompactCoachContext(ctx.profile, ctx.categories, ctx.budgets);
    return { currency: context.currencyCode, goals: context.goals };
  }

  if (name === 'get_recent_spending') {
    const context = await loadCompactCoachContext(ctx.profile, ctx.categories, ctx.budgets);
    const targetMonth =
      typeof args.month === 'string' && /^\d{4}-\d{2}$/.test(args.month.trim())
        ? args.month.trim()
        : getMonthKey(now);
    const currentMonth = context.months.find((m) => m.month === targetMonth);
    const maxItems = Math.max(
      1,
      Math.min(20, typeof args.limit === 'number' && Number.isFinite(args.limit) ? Math.round(args.limit) : 8)
    );
    const allRecent = await fetchRecentTransactions(uid, 60);
    const search = typeof args.search === 'string' ? args.search.trim().toLowerCase() : '';
    const catFilter = typeof args.category === 'string' ? args.category.trim().toLowerCase() : '';
    const typeFilter =
      args.type === 'expense' || args.type === 'income' || args.type === 'transfer'
        ? args.type
        : null;

    const filtered = allRecent
      .filter((tx) => {
        if (typeFilter && tx.type !== typeFilter) return false;
        if (search && !tx.merchant.toLowerCase().includes(search) && !tx.note.toLowerCase().includes(search)) {
          return false;
        }
        if (catFilter) {
          const catName = ctx.categories.find((c) => c.id === tx.categoryId)?.name.toLowerCase() ?? '';
          if (!tx.categoryId.toLowerCase().includes(catFilter) && !catName.includes(catFilter)) {
            return false;
          }
        }
        return true;
      })
      .slice(0, maxItems);

    return {
      month: targetMonth,
      spentThisMonth: currentMonth
        ? `${context.currencySymbol}${currentMonth.spent}`
        : `${context.currencySymbol}0`,
      incomeThisMonth: currentMonth
        ? `${context.currencySymbol}${currentMonth.income}`
        : `${context.currencySymbol}0`,
      byCategory: currentMonth?.byCategory ?? {},
      topMerchants: context.topMerchants,
      recentTransactions: filtered.map((tx) => ({
        merchant: tx.merchant || 'Transaction',
        amount: formatMajor(tx.amount, currency),
        type: tx.type,
        account: tx.account,
        category: ctx.categories.find((c) => c.id === tx.categoryId)?.name ?? tx.categoryId,
        dateIso: safeDayKey(tx.date),
      })),
    };
  }

  return { status: 'error', message: `Unknown tool: ${name}` };
}
