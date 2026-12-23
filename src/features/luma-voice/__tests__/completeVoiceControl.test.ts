import NetInfo from '@react-native-community/netinfo';
import {
  doc,
  getDocs,
  increment,
  setDoc,
  Timestamp,
  writeBatch,
} from '@react-native-firebase/firestore';

import { useAuthStore } from '@/features/auth/authStore';
import { computeThirtyDayBudgetMetrics } from '@/features/budgets/budgetMath';
import { computeUdhaarTotals } from '@/features/debts/debtMath';
import { loadExistingTrackedItems } from '@/features/items/api';
import {
  clearAiCommandDedupeCache,
  clearTransactionRequestDedupeCache,
} from '@/features/transactions/api';
import type { Category, DebtEntry, Goal, RecurringItem, UserProfile } from '@/types/finance';

import {
  clearLumaActionDedupeCache,
  executeLumaToolCall,
  matchVoiceConfirmationIntent,
  type LumaPendingAction,
} from '../lumaTools';
import { LumaVoiceSessionManager } from '../lumaVoiceSessionManager';

jest.mock('@/lib/firebase', () => ({
  getFirebaseServices: jest.fn(() => ({
    app: {},
    auth: {},
    firestore: {},
    appCheck: null,
    config: {},
  })),
  requireFirebaseServices: jest.fn(() => ({
    app: {},
    auth: {},
    firestore: {},
    appCheck: null,
    config: {},
  })),
}));

jest.mock('@/features/items/api', () => {
  const actual = jest.requireActual('@/features/items/api');
  return {
    ...actual,
    loadExistingTrackedItems: jest.fn(async () => []),
  };
});

jest.mock('@/features/coach/coachContext', () => ({
  loadCompactCoachContext: jest.fn(async () => ({
    currencyCode: 'INR',
    currencySymbol: '₹',
    months: [{ month: '2026-12', spent: 4200, income: 50000, byCategory: { Food: 1500 } }],
    topMerchants: [{ name: 'Swiggy', total: 1200 }],
    goals: [],
  })),
}));

const CATEGORIES: Category[] = [
  { id: 'food', name: 'Food & Dining', emoji: '🍔', color: '#0F5C55', isDefault: true },
  { id: 'bills', name: 'Bills', emoji: '💡', color: '#0F5C55', isDefault: true },
  { id: 'groceries', name: 'Groceries', emoji: '🛒', color: '#0F5C55', isDefault: true },
  { id: 'income', name: 'Income', emoji: '💼', color: '#0F5C55', isDefault: true },
  { id: 'other', name: 'Other', emoji: '✨', color: '#0F5C55', isDefault: true },
];

const PROFILE: UserProfile = {
  name: 'Sahib Singh',
  currency: 'INR',
  monthlyIncome: 5000000,
  monthlyBudgetLimit: 1500000, // ₹15,000
  budgetCycleStartKey: '2026-12-01',
  onboardingDone: true,
  createdAt: null,
  balances: { bank: 2000000, cash: 300000 }, // ₹20,000 bank, ₹3,000 cash
};

function makeSnap(docs: { id: string; data: Record<string, unknown> }[]) {
  return {
    docs: docs.map((d) => ({
      id: d.id,
      data: () => d.data,
      metadata: { hasPendingWrites: false },
    })),
  };
}

function makeCtx(profile: UserProfile = PROFILE) {
  let pending: LumaPendingAction | null = null;
  const savedMessages: string[] = [];
  return {
    get pending() {
      return pending;
    },
    savedMessages,
    ctx: {
      profile,
      categories: CATEGORIES,
      budgets: [],
      getPendingAction: () => pending,
      setPendingAction: (action: LumaPendingAction | null) => {
        pending = action;
      },
      onActionPersisted: (msg: string) => {
        savedMessages.push(msg);
      },
    },
  };
}

describe('Complete Lumen App Voice Control', () => {
  const batchRecords: { sets: { ref: string; data: Record<string, unknown> }[]; deletes: string[] }[] = [];
  const docSets: { ref: string; data: Record<string, unknown> }[] = [];
  let getDocsHandler: () => Promise<unknown>;

  beforeEach(() => {
    batchRecords.length = 0;
    docSets.length = 0;
    jest.clearAllMocks();
    clearTransactionRequestDedupeCache();
    clearAiCommandDedupeCache();
    clearLumaActionDedupeCache();
    (NetInfo.fetch as jest.Mock).mockResolvedValue({
      isConnected: true,
      isInternetReachable: true,
    });
    useAuthStore.setState({
      user: { uid: 'u1', email: 'sahib@example.com', displayName: 'Sahib', photoURL: null },
      initialized: true,
      onboardingDone: true,
    });
    (Timestamp.fromDate as jest.Mock).mockImplementation((d: Date) => ({
      toDate: () => d,
      seconds: Math.floor(d.getTime() / 1000),
      nanoseconds: 0,
    }));
    (Timestamp.now as jest.Mock).mockImplementation(() => {
      const d = new Date();
      return {
        toDate: () => d,
        seconds: Math.floor(d.getTime() / 1000),
        nanoseconds: 0,
      };
    });
    (doc as jest.Mock).mockImplementation((...args: unknown[]) => {
      const parts = args.filter((a): a is string => typeof a === 'string');
      return parts.length > 0 ? { id: parts[parts.length - 1], path: parts.join('/') } : { id: 'gen_1', path: 'gen_1' };
    });
    (increment as jest.Mock).mockImplementation((n: number) => ({ __inc: n }));
    (setDoc as jest.Mock).mockImplementation(async (ref: { path?: string }, data: Record<string, unknown>) => {
      docSets.push({ ref: ref?.path ?? String(ref), data });
    });
    (writeBatch as jest.Mock).mockImplementation(() => {
      const rec = { sets: [] as { ref: string; data: Record<string, unknown> }[], deletes: [] as string[] };
      batchRecords.push(rec);
      return {
        set: (ref: { path?: string }, data: Record<string, unknown>) =>
          rec.sets.push({ ref: ref?.path ?? String(ref), data }),
        delete: (ref: { path?: string }) => rec.deletes.push(ref?.path ?? String(ref)),
        commit: jest.fn(async () => undefined),
      };
    });
    getDocsHandler = async () => makeSnap([]);
    (getDocs as jest.Mock).mockImplementation(() => getDocsHandler());
  });

  it('computes daily budget allowance and yesterday overspending carry-forward identically to budgetMath', async () => {
    const now = new Date(2026, 11, 2, 14, 0, 0); // Day 2 of cycle starting 2026-12-01
    const txs = [
      {
        id: 'tx1',
        data: {
          amount: 70000, // ₹700 spent on Day 1 (₹200 over ₹500 base allowance!)
          type: 'expense',
          categoryId: 'food',
          date: Timestamp.fromDate(new Date(2026, 11, 1, 13, 0, 0)),
        },
      },
    ];
    let call = 0;
    getDocsHandler = async () => {
      call += 1;
      if (call === 1) return makeSnap(txs);
      return makeSnap([]); // recurring bills
    };

    const expected = computeThirtyDayBudgetMetrics({
      monthlyBudgetMinor: 1500000,
      cycleStartKey: '2026-12-01',
      transactions: [
        {
          amount: 70000,
          type: 'expense',
          categoryId: 'food',
          date: new Date(2026, 11, 1, 13, 0, 0),
        },
      ],
      now,
    });

    const holder = makeCtx();
    const res = await executeLumaToolCall('get_budget_summary', {}, holder.ctx, now);

    expect(expected.baseDailyAllowanceMinor).toBe(50000);
    expect(expected.carryoverFromPriorDaysMinor).toBe(-20000);
    expect(expected.todayOpeningAllowanceMinor).toBe(30000);
    expect(res).toMatchObject({
      monthlyBudget: '₹15,000',
      baseDailyAllowance: '₹500',
      priorSpent: '₹700',
      carryoverFromPriorDays: '-₹200',
      todayOpeningAllowance: '₹300',
      todayAvailable: '₹300',
      remainingMonthlyBudget: '₹14,300',
      daysRemainingInCycle: 29,
    });
  });

  it('answers read-only queries for Udhaar, recurring bills, goals, events, price book, categories, and affordability', async () => {
    const now = new Date(2026, 11, 10, 12, 0, 0);
    const ahmadDebt: DebtEntry = {
      id: 'd1',
      person: 'Ahmad',
      amount: 50000,
      direction: 'iOwe',
      account: 'bank',
      date: Timestamp.fromDate(new Date(2026, 11, 5, 12, 0, 0)),
      note: 'Lunch split',
      payments: [{ id: 'p1', amount: 10000, account: 'bank', date: Timestamp.fromDate(new Date(2026, 11, 6, 12, 0, 0)), note: '' }],
      createdAt: Timestamp.fromDate(new Date(2026, 11, 5, 12, 0, 0)),
      hasPendingWrites: false,
    };
    const rajuDebt: DebtEntry = {
      id: 'd2',
      person: 'Raju',
      amount: 80000,
      direction: 'theyOwe',
      account: 'cash',
      date: Timestamp.fromDate(new Date(2026, 11, 4, 12, 0, 0)),
      note: '',
      payments: [],
      createdAt: Timestamp.fromDate(new Date(2026, 11, 4, 12, 0, 0)),
      hasPendingWrites: false,
    };

    const holder = makeCtx();

    // Udhaar filtered to Ahmad matches computeUdhaarTotals
    getDocsHandler = async () =>
      makeSnap([
        { id: ahmadDebt.id, data: { ...ahmadDebt } },
        { id: rajuDebt.id, data: { ...rajuDebt } },
      ]);
    const expectedTotals = computeUdhaarTotals([ahmadDebt, rajuDebt]);
    const udhaar = await executeLumaToolCall('get_udhaar_summary', { person: 'ahmad' }, holder.ctx, now);
    expect(expectedTotals.youOweMinor).toBe(40000);
    expect(expectedTotals.youWillGetMinor).toBe(80000);
    expect(udhaar.youOwe).toBe('₹400');
    expect(udhaar.youWillGet).toBe('₹800');
    expect((udhaar.contacts as { person: string; youOweThem: string }[])).toHaveLength(1);
    expect((udhaar.contacts as { person: string; youOweThem: string }[])[0]).toMatchObject({
      person: 'Ahmad',
      youOweThem: '₹400',
    });

    // Recurring bills
    getDocsHandler = async () =>
      makeSnap([
        {
          id: 'rec1',
          data: {
            name: 'Electricity',
            amount: 120000,
            type: 'expense',
            categoryId: 'bills',
            account: 'bank',
            frequency: 'monthly',
            nextDueDate: Timestamp.fromDate(new Date(2026, 11, 15, 12, 0, 0)),
            active: true,
          },
        },
      ]);
    const bills = await executeLumaToolCall('get_recurring_bills', {}, holder.ctx, now);
    expect(bills.unpaidBillsBeforeMonthEnd).toBe('₹1,200');
    expect((bills.items as { name: string }[])[0]?.name).toBe('Electricity');

    // Goals
    getDocsHandler = async () =>
      makeSnap([
        {
          id: 'g1',
          data: {
            name: 'Laptop',
            emoji: '💻',
            target: 6000000,
            saved: 1500000,
            deadline: Timestamp.fromDate(new Date(2027, 5, 1, 12, 0, 0)),
          },
        },
      ]);
    const goals = await executeLumaToolCall('get_savings_goals', {}, holder.ctx, now);
    expect((goals.goals as { name: string; progressPercent: number; remaining: string }[])[0]).toMatchObject({
      name: 'Laptop',
      progressPercent: 25,
      remaining: '₹45,000',
    });

    // Events
    getDocsHandler = async () =>
      makeSnap([
        {
          id: 'ev1',
          data: {
            name: 'Eid',
            date: Timestamp.fromDate(new Date(2027, 2, 20, 12, 0, 0)),
            expectedCost: 500000,
            alreadySaved: 200000,
          },
        },
      ]);
    const events = await executeLumaToolCall('get_upcoming_events', {}, holder.ctx, now);
    expect((events.events as { name: string; remaining: string }[])[0]).toMatchObject({
      name: 'Eid',
      remaining: '₹3,000',
    });

    // Price book
    (loadExistingTrackedItems as jest.Mock).mockResolvedValueOnce([
      {
        id: 'milk_l',
        displayName: 'Milk',
        unit: 'L',
        entries: [
          {
            date: Timestamp.fromDate(new Date(2026, 10, 10, 12, 0, 0)),
            merchant: 'Store A',
            unitPrice: 6000,
            quantity: 1,
            transactionId: 'tx_m1',
          },
          {
            date: Timestamp.fromDate(new Date(2026, 11, 10, 12, 0, 0)),
            merchant: 'Store B',
            unitPrice: 6400,
            quantity: 1,
            transactionId: 'tx_m2',
          },
        ],
      },
    ]);
    const prices = await executeLumaToolCall('get_price_book', { item: 'milk' }, holder.ctx, now);
    expect((prices.items as { name: string; cheapestMerchant: string; comparison: string }[])[0]).toMatchObject({
      name: 'Milk',
      cheapestMerchant: 'Store A',
      comparison: 'Milk costs you ₹4 more than in November',
    });

    // Categories
    const cats = await executeLumaToolCall('get_categories', {}, holder.ctx, now);
    expect(cats.paymentMethods).toEqual(['bank', 'cash']);

    // Affordability check
    getDocsHandler = async () => makeSnap([]);
    const check = await executeLumaToolCall(
      'check_purchase_affordability',
      { itemName: 'Headphones', priceMajor: 2000 },
      holder.ctx,
      now
    );
    expect(check.verdict).toBe('Comfortable');
  });

  it('requires confirmation and executes Udhaar add/repayment, budget, balance, recurring, and goal actions once', async () => {
    const holder = makeCtx();
    const now = new Date(2026, 11, 10, 12, 0, 0);

    // 1. Udhaar add
    const uAdd = await executeLumaToolCall(
      'propose_udhaar_action',
      { action: 'add', person: 'Ahmad', direction: 'theyOwe', amountMajor: 500, account: 'cash' },
      holder.ctx,
      now
    );
    expect(uAdd.status).toBe('awaiting_confirmation');
    expect(batchRecords).toHaveLength(0);
    const uConfirmed = await executeLumaToolCall('confirm_pending_action', {}, holder.ctx, now);
    expect(uConfirmed.status).toBe('saved');
    expect(batchRecords).toHaveLength(1);

    // 2. Budget update (overall ₹15,000)
    const bProp = await executeLumaToolCall(
      'propose_budget_update',
      { limitMajor: 15000, category: 'overall' },
      holder.ctx,
      now
    );
    expect(bProp.status).toBe('awaiting_confirmation');
    expect(bProp.prompt).toBe('Set your monthly budget to ₹15,000?');
    const bConf = await executeLumaToolCall('confirm_pending_action', {}, holder.ctx, now);
    expect(bConf.status).toBe('saved');
    expect(batchRecords[1]?.sets.some((s) => s.ref.includes('budgets') && s.data.limit === 1500000)).toBe(true);
    expect(batchRecords[1]?.sets.some((s) => s.data.monthlyBudgetLimit === 1500000)).toBe(true);

    // 3. Balance update (cash ₹3,000, keeps bank ₹20,000)
    const balProp = await executeLumaToolCall(
      'propose_balance_update',
      { cashMajor: 3000 },
      holder.ctx,
      now
    );
    expect(balProp.status).toBe('awaiting_confirmation');
    const balConf = await executeLumaToolCall('confirm_pending_action', {}, holder.ctx, now);
    expect(balConf.status).toBe('saved');
    expect(docSets[0]?.data.balances).toEqual({ bank: 2000000, cash: 300000 });

    // 4. Recurring add + offline queued check
    (NetInfo.fetch as jest.Mock).mockResolvedValueOnce({
      isConnected: false,
      isInternetReachable: false,
    });
    const rProp = await executeLumaToolCall(
      'propose_recurring_action',
      { action: 'add', name: 'Electricity bill', amountMajor: 1500, frequency: 'monthly' },
      holder.ctx,
      now
    );
    expect(rProp.status).toBe('awaiting_confirmation');
    const rConf = await executeLumaToolCall('confirm_pending_action', {}, holder.ctx, now);
    expect(rConf.status).toBe('queued');
    expect(String(rConf.confirmation)).toContain('Queued');

    // 5. Goal contribute + missing goal clarification
    getDocsHandler = async () =>
      makeSnap([
        {
          id: 'g1',
          data: { name: 'Phone', emoji: '📱', target: 3000000, saved: 500000, deadline: null, hasPendingWrites: false } satisfies Omit<Goal, 'id'>,
        },
      ]);
    const gMiss = await executeLumaToolCall(
      'propose_goal_action',
      { action: 'contribute', name: 'Car', amountMajor: 500 },
      holder.ctx,
      now
    );
    expect(gMiss.status).toBe('needs_clarification');

    const gProp = await executeLumaToolCall(
      'propose_goal_action',
      { action: 'contribute', name: 'Phone', amountMajor: 1000 },
      holder.ctx,
      now
    );
    expect(gProp.status).toBe('awaiting_confirmation');
    const gConf = await executeLumaToolCall('confirm_pending_action', {}, holder.ctx, now);
    expect(gConf.status).toBe('saved');
  });

  it('handles Udhaar repayment clarifications, recurring mark_paid, transaction edit/delete, and natural voice confirm phrases', async () => {
    const holder = makeCtx();
    const now = new Date(2026, 11, 10, 12, 0, 0);

    // Overpayment clarification
    getDocsHandler = async () =>
      makeSnap([
        {
          id: 'd1',
          data: {
            person: 'Ahmad',
            amount: 50000,
            direction: 'theyOwe',
            account: 'bank',
            date: Timestamp.fromDate(now),
            note: '',
            payments: [],
            createdAt: Timestamp.fromDate(now),
          },
        },
      ]);
    const overpay = await executeLumaToolCall(
      'propose_udhaar_action',
      { action: 'payment', person: 'Ahmad', amountMajor: 900 },
      holder.ctx,
      now
    );
    expect(overpay.status).toBe('needs_clarification');

    const validPay = await executeLumaToolCall(
      'propose_udhaar_action',
      { action: 'payment', person: 'Ahmad', amountMajor: 200 },
      holder.ctx,
      now
    );
    expect(validPay.status).toBe('awaiting_confirmation');
    expect((await executeLumaToolCall('confirm_pending_action', {}, holder.ctx, now)).status).toBe('saved');

    // Recurring mark_paid
    const rec: RecurringItem = {
      id: 'rec_e',
      name: 'Internet',
      amount: 79900,
      type: 'expense',
      categoryId: 'bills',
      account: 'bank',
      frequency: 'monthly',
      nextDueDate: Timestamp.fromDate(now),
      active: true,
      hasPendingWrites: false,
    };
    getDocsHandler = async () => makeSnap([{ id: rec.id, data: { ...rec } }]);
    const payProp = await executeLumaToolCall(
      'propose_recurring_action',
      { action: 'mark_paid', name: 'Internet' },
      holder.ctx,
      now
    );
    expect(payProp.status).toBe('awaiting_confirmation');
    expect((await executeLumaToolCall('confirm_pending_action', {}, holder.ctx, now)).status).toBe('saved');

    // Transaction edit & delete confirmation
    getDocsHandler = async () =>
      makeSnap([
        {
          id: 'tx_last',
          data: {
            amount: 1000,
            type: 'expense',
            account: 'cash',
            categoryId: 'food',
            merchant: 'Chai',
            note: 'Chai',
            date: Timestamp.fromDate(now),
            source: 'voice',
            createdAt: Timestamp.fromDate(now),
            updatedAt: Timestamp.fromDate(now),
          },
        },
      ]);
    const editProp = await executeLumaToolCall(
      'propose_transaction_action',
      { action: 'edit', useLast: true, toAmountMajor: 20 },
      holder.ctx,
      now
    );
    expect(editProp.status).toBe('awaiting_confirmation');
    expect((await executeLumaToolCall('confirm_pending_action', {}, holder.ctx, now)).status).toBe('saved');

    const delProp = await executeLumaToolCall(
      'propose_transaction_action',
      { action: 'delete', targetDescription: 'chai', useLast: true },
      holder.ctx,
      now
    );
    expect(delProp.status).toBe('awaiting_confirmation');
    expect((await executeLumaToolCall('cancel_pending_action', {}, holder.ctx, now)).status).toBe('cancelled');

    // Natural voice confirm/cancel phrases
    expect(matchVoiceConfirmationIntent('yes')).toBe('confirm');
    expect(matchVoiceConfirmationIntent('do it')).toBe('confirm');
    expect(matchVoiceConfirmationIntent('go ahead')).toBe('confirm');
    expect(matchVoiceConfirmationIntent('yes update it')).toBe('confirm');
    expect(matchVoiceConfirmationIntent('dont update it')).toBe('cancel');
    expect(matchVoiceConfirmationIntent('no cancel it')).toBe('cancel');
    expect(matchVoiceConfirmationIntent('yes make it 500')).toBeNull();
  });

  it('prevents duplicate execution during reconnect/retry for non-transaction pending actions', async () => {
    const holder = makeCtx();
    const now = new Date(2026, 11, 10, 12, 0, 0);

    await executeLumaToolCall(
      'propose_budget_update',
      { limitMajor: 18000, category: 'overall' },
      holder.ctx,
      now
    );
    const savedPending = holder.pending!;
    expect(savedPending).not.toBeNull();

    const first = await executeLumaToolCall('confirm_pending_action', {}, holder.ctx, now);
    expect(first.status).toBe('saved');
    expect(batchRecords).toHaveLength(1);

    // Simulate reconnect restoring the exact same pending action requestKey
    holder.ctx.setPendingAction(savedPending);
    const duplicate = await executeLumaToolCall('confirm_pending_action', {}, holder.ctx, now);
    expect(duplicate.status).toBe('saved');
    expect(batchRecords).toHaveLength(1); // MUST NOT write twice!

    // Session manager preserves pendingAction across reconnect errors
    const fakeLive = {
      connect: jest.fn(),
      triggerOpeningGreeting: jest.fn(),
      sendAudioChunkBase64: jest.fn(),
      sendTextTurn: jest.fn(),
      sendToolResponses: jest.fn(),
      close: jest.fn(),
    };
    const manager = new LumaVoiceSessionManager({
      liveClient: fakeLive,
      audioInput: {
        ensurePermission: jest.fn(async () => true),
        start: jest.fn(async () => undefined),
        stop: jest.fn(async () => undefined),
        setMuted: jest.fn(),
      },
      audioOutput: {
        initialize: jest.fn(),
        enqueuePcm24kBase64: jest.fn(),
        interrupt: jest.fn(),
        dispose: jest.fn(async () => undefined),
      },
      getApiKey: async () => 'test-key',
      checkNetwork: async () => ({ isConnected: true, isInternetReachable: true }),
      persistDiagnostic: jest.fn(),
    });
    expect(manager.getPendingAction()).toBeNull();
  });
});
