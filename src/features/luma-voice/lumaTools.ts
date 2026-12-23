import {
  collection,
  getDocs,
  limit,
  orderBy,
  query,
  Timestamp,
  where,
} from '@react-native-firebase/firestore';

import { useAuthStore } from '@/features/auth/authStore';
import {
  computeThirtyDayBudgetMetrics,
  resolveBudgetCycle,
  type BudgetTransactionLike,
} from '@/features/budgets/budgetMath';
import { loadCompactCoachContext } from '@/features/coach/coachContext';
import { getCachedBudgetCycleStartKey, getCachedMonthlyBudgetMinor } from '@/features/profile/api';
import {
  commitExtractedTransactions,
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
  type TransactionType,
  type UserProfile,
} from '@/types/finance';

export interface LumaPendingAction {
  id: string;
  requestKey: string;
  type: 'expense' | 'income';
  amountMajor: number;
  amountMinor: number;
  merchant: string;
  categoryId: string;
  categoryName: string;
  account: AccountType;
  dateIso: string;
  note: string;
  prompt: string;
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

export const LUMA_LIVE_TOOL_DECLARATIONS: readonly GeminiFunctionDeclaration[] = [
  {
    name: 'propose_transaction',
    description:
      'Stage an expense or income transaction for explicit user confirmation. NEVER claims it is already saved; always ask the user to confirm before calling confirm_pending_action.',
    parameters: {
      type: 'OBJECT',
      required: ['amountMajor', 'type', 'description'],
      properties: {
        amountMajor: {
          type: 'NUMBER',
          description: 'Positive amount in major currency units (e.g. 250 for ₹250).',
        },
        type: {
          type: 'STRING',
          enum: ['expense', 'income'],
          description: 'Use income for salary/refund/money received; expense otherwise.',
        },
        description: {
          type: 'STRING',
          description: 'Short merchant or item description (e.g. "Hair comb", "Lunch", "Salary").',
        },
        category: {
          type: 'STRING',
          description: 'Best matching category name or id (e.g. "Personal Care", "Food", "Groceries").',
        },
        account: {
          type: 'STRING',
          enum: ['bank', 'cash'],
          description: 'Default bank unless user explicitly said cash.',
        },
        dateIso: {
          type: 'STRING',
          description: 'YYYY-MM-DD local date (defaults to today).',
        },
        note: {
          type: 'STRING',
          description: 'Optional brief note.',
        },
      },
    },
  },
  {
    name: 'confirm_pending_action',
    description:
      'Persist the currently staged transaction ONLY AFTER the user explicitly confirms (e.g. "yes", "add it", "confirm", "haan").',
    parameters: {
      type: 'OBJECT',
      properties: {},
    },
  },
  {
    name: 'cancel_pending_action',
    description: 'Discard the currently staged transaction if the user declines or wants to start over.',
    parameters: {
      type: 'OBJECT',
      properties: {},
    },
  },
  {
    name: 'get_budget_summary',
    description:
      'Returns the user’s deterministic fixed 30-day budget summary (today’s available allowance, carryover, spent so far, remaining budget).',
    parameters: {
      type: 'OBJECT',
      properties: {},
    },
  },
  {
    name: 'get_account_balances',
    description: 'Returns the user’s current Bank and Cash balances.',
    parameters: {
      type: 'OBJECT',
      properties: {},
    },
  },
  {
    name: 'get_recent_spending',
    description: 'Returns the user’s recent transactions and top categories this month.',
    parameters: {
      type: 'OBJECT',
      properties: {},
    },
  },
  {
    name: 'get_savings_goals',
    description: 'Returns the user’s savings goals and progress.',
    parameters: {
      type: 'OBJECT',
      properties: {},
    },
  },
];

let pendingCounter = 0;

function formatMajor(amountMinor: number, currency: CurrencyMeta): string {
  return formatCurrencyAmount(amountMinor, currency.symbol, currency.minorMultiplier);
}

export function buildPendingConfirmationPrompt(action: {
  amountMinor: number;
  merchant: string;
  type: 'expense' | 'income';
  account: AccountType;
  currency: CurrencyMeta;
}): string {
  const formatted = formatMajor(action.amountMinor, action.currency);
  const label = action.merchant.trim().toLowerCase();
  const accountHint = action.account === 'cash' ? ' from Cash' : '';
  if (action.type === 'income') {
    return `I found a ${formatted} ${label} income${accountHint}. Should I add it?`;
  }
  return `I found a ${formatted} ${label} expense${accountHint}. Should I add it?`;
}

export async function persistPendingLumaAction(
  ctx: LumaToolRuntimeContext
): Promise<
  | { ok: true; status: TransactionWriteStatus; message: string }
  | { ok: false; message: string }
> {
  const pending = ctx.getPendingAction();
  if (!pending) {
    return { ok: false, message: 'There is no pending transaction to confirm right now.' };
  }

  const currency = CURRENCY_MAP[ctx.profile?.currency ?? 'INR'];
  try {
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
    ctx.setPendingAction(null);
    ctx.onActionPersisted?.(result.confirmationMessage);
    return { ok: true, status: result.status, message: result.confirmationMessage };
  } catch (error: unknown) {
    return {
      ok: false,
      message:
        error instanceof Error
          ? error.message
          : 'Could not save the transaction right now. Nothing was changed.',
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

  if (name === 'propose_transaction') {
    const amountRaw = typeof args.amountMajor === 'number' ? args.amountMajor : Number(args.amountMajor);
    if (!Number.isFinite(amountRaw) || amountRaw <= 0) {
      return {
        status: 'needs_clarification',
        message: 'Ask the user for the exact positive amount before staging a transaction.',
      };
    }

    const description =
      typeof args.description === 'string' && args.description.trim().length > 0
        ? args.description.trim()
        : '';
    if (!description) {
      return {
        status: 'needs_clarification',
        message: 'Ask the user what the transaction was for before staging it.',
      };
    }

    const txType: 'expense' | 'income' = args.type === 'income' ? 'income' : 'expense';
    const account: AccountType = args.account === 'cash' ? 'cash' : 'bank';
    const requestedCat =
      typeof args.category === 'string' && args.category.trim().length > 0
        ? args.category.trim()
        : txType === 'income'
          ? 'income'
          : 'other';
    const categoryId = resolveCategoryForTransaction(requestedCat, txType, ctx.categories);
    const categoryName = ctx.categories.find((c) => c.id === categoryId)?.name ?? categoryId;
    const dateIso =
      typeof args.dateIso === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(args.dateIso.trim())
        ? args.dateIso.trim()
        : getDayKey(now);
    const note = typeof args.note === 'string' ? args.note.trim() : description;
    const amountMinor = Math.round(amountRaw * currency.minorMultiplier);

    pendingCounter += 1;
    const pending: LumaPendingAction = {
      id: `luma_pending_${pendingCounter}`,
      requestKey: `luma_live_${Date.now()}_${pendingCounter}_${amountMinor}`,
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

  if (name === 'confirm_pending_action') {
    const outcome = await persistPendingLumaAction(ctx);
    return outcome.ok
      ? { status: outcome.status, confirmation: outcome.message }
      : { status: 'error', message: outcome.message };
  }

  if (name === 'cancel_pending_action') {
    ctx.setPendingAction(null);
    return { status: 'cancelled', message: 'Okay, I did not add that transaction.' };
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

    return {
      monthlyBudget: formatMajor(metrics.monthlyBudgetMinor, currency),
      baseDailyAllowance: formatMajor(metrics.baseDailyAllowanceMinor, currency),
      todayAvailable: formatMajor(metrics.todayAvailableMinor, currency),
      carryoverFromPriorDays: formatMajor(metrics.carryoverFromPriorDaysMinor, currency),
      cycleSpent: formatMajor(metrics.cycleSpentMinor, currency),
      remainingMonthlyBudget: formatMajor(metrics.remainingMonthlyBudgetMinor, currency),
      daysRemainingInCycle: metrics.cycle.daysRemaining,
      cycleStart: metrics.cycle.startKey,
      cycleEnd: metrics.cycle.inclusiveEndKey,
    };
  }

  if (name === 'get_recent_spending' || name === 'get_savings_goals') {
    const context = await loadCompactCoachContext(
      ctx.profile,
      ctx.categories,
      ctx.budgets
    );
    if (name === 'get_savings_goals') {
      return {
        currency: context.currencyCode,
        goals: context.goals,
      };
    }
    const currentMonthKey = getMonthKey(now);
    const currentMonth = context.months.find((m) => m.month === currentMonthKey);
    const uid = useAuthStore.getState().user?.uid;
    const services = getFirebaseServices();
    let recentItems: { merchant: string; amount: string; type: string }[] = [];
    if (uid && services) {
      const snap = await getDocs(
        query(
          collection(services.firestore, 'users', uid, 'transactions'),
          orderBy('createdAt', 'desc'),
          limit(5)
        )
      ).catch(() => null);
      recentItems = (snap?.docs ?? []).map((d) => {
        const data = d.data() as { merchant?: unknown; amount?: unknown; type?: unknown };
        const minor = typeof data.amount === 'number' ? data.amount : 0;
        return {
          merchant: typeof data.merchant === 'string' ? data.merchant : 'Transaction',
          amount: formatMajor(minor, currency),
          type: typeof data.type === 'string' ? data.type : 'expense',
        };
      });
    }
    return {
      month: currentMonthKey,
      spentThisMonth: currentMonth ? `${context.currencySymbol}${currentMonth.spent}` : `${context.currencySymbol}0`,
      incomeThisMonth: currentMonth ? `${context.currencySymbol}${currentMonth.income}` : `${context.currencySymbol}0`,
      byCategory: currentMonth?.byCategory ?? {},
      topMerchants: context.topMerchants,
      recentTransactions: recentItems,
    };
  }

  return { status: 'error', message: `Unknown tool: ${name}` };
}
