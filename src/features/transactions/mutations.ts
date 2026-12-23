import NetInfo from '@react-native-community/netinfo';
import {
  collection,
  doc,
  increment,
  serverTimestamp,
  Timestamp,
  writeBatch,
  type Firestore,
  type QueryDocumentSnapshot,
  type WriteBatch,
} from '@react-native-firebase/firestore';

import { useAuthStore } from '@/features/auth/authStore';
import { useStreakStore } from '@/features/home/streak';
import {
  removeItemEntriesForTransaction,
  restoreItemEntriesForTransaction,
} from '@/features/items/api';
import { getActiveBalancesSetAt } from '@/features/profile/api';
import { requireFirebaseServices } from '@/lib/firebase';
import { getMonthKey, normalizeMerchantKey } from '@/lib/utils/date';
import type {
  AccountBalances,
  ExpenseTransaction,
  NewTransactionInput,
  TransactionSource,
  TransactionType,
} from '@/types/finance';
import {
  computeTransactionBalanceDelta,
  diffBalanceDeltas,
  invertBalanceDelta,
  normalizeAccount,
  shouldAffectBalances,
  toDateValue,
} from './balanceMath';

export interface MutationBalanceOptions {
  balancesSetAt?: Timestamp | null;
  requestKey?: string;
}

export type TransactionWriteStatus = 'saved' | 'queued';

export interface TransactionMutationResult {
  txId: string;
  status: TransactionWriteStatus;
}

const REQUEST_DEDUPE_TTL_MS = 2 * 60 * 1000;
const NETINFO_CHECK_TIMEOUT_MS = 2_000;

const recentCreateRequests = new Map<
  string,
  { txId: string; status: TransactionWriteStatus; recordedAtMs: number }
>();
const inFlightCreateRequests = new Map<string, Promise<TransactionMutationResult>>();

export function clearTransactionRequestDedupeCache(): void {
  recentCreateRequests.clear();
  inFlightCreateRequests.clear();
}

function resolveDedupedCreate(
  requestKey: string | undefined,
  nowMs: number
): TransactionMutationResult | null {
  if (!requestKey) return null;
  for (const [key, entry] of recentCreateRequests.entries()) {
    if (nowMs - entry.recordedAtMs > REQUEST_DEDUPE_TTL_MS) {
      recentCreateRequests.delete(key);
    }
  }
  const existing = recentCreateRequests.get(requestKey);
  return existing ? { txId: existing.txId, status: existing.status } : null;
}

async function isExplicitlyOffline(): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    const state = await Promise.race([
      NetInfo.fetch(),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), NETINFO_CHECK_TIMEOUT_MS);
      }),
    ]);
    return Boolean(state && (state.isConnected === false || state.isInternetReachable === false));
  } catch {
    return false;
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}

/**
 * Awaits Firestore batch commit when online so errors propagate honestly.
 * When NetInfo explicitly reports offline, lets Firestore's offline persistence
 * queue the batch and reports `'queued'` instead of falsely claiming `'saved'`.
 */
async function commitBatchWithStatus(batch: WriteBatch): Promise<TransactionWriteStatus> {
  const offline = await isExplicitlyOffline();
  if (offline) {
    // Firestore offline writes stay pending until reconnection; avoid hanging the UI
    // and avoid unhandled rejection while accurately reporting 'queued'.
    void batch.commit().catch(() => undefined);
    return 'queued';
  }
  await batch.commit();
  return 'saved';
}

function parseDocTimestamp(value: unknown, fallback: Timestamp): Timestamp {
  if (value && typeof (value as Timestamp).toDate === 'function') {
    return value as Timestamp;
  }
  if (typeof Timestamp === 'function' && value instanceof Timestamp) {
    return value;
  }
  return fallback;
}

export function mapTransactionDoc(docSnap: QueryDocumentSnapshot): ExpenseTransaction {
  const data = docSnap.data() as Partial<ExpenseTransaction>;
  const resolvedType: TransactionType =
    data.type === 'income' || data.type === 'transfer' ? data.type : 'expense';
  return {
    id: docSnap.id,
    amount: typeof data.amount === 'number' ? data.amount : 0,
    type: resolvedType,
    account: normalizeAccount(data.account),
    categoryId: typeof data.categoryId === 'string' ? data.categoryId : 'other',
    merchant: typeof data.merchant === 'string' ? data.merchant : '',
    note: typeof data.note === 'string' ? data.note : '',
    date: parseDocTimestamp(data.date, Timestamp.now()),
    source: (data.source as TransactionSource | undefined) ?? 'manual',
    mood: typeof data.mood === 'string' ? data.mood : undefined,
    upiRef: typeof data.upiRef === 'string' && data.upiRef.trim().length > 0 ? data.upiRef.trim() : undefined,
    createdAt: parseDocTimestamp(data.createdAt, Timestamp.fromDate(new Date(0))),
    updatedAt: parseDocTimestamp(data.updatedAt, Timestamp.now()),
    hasPendingWrites: docSnap.metadata.hasPendingWrites,
  };
}

function buildSummaryPayload(type: TransactionType, categoryId: string, signedAmount: number) {
  return {
    totalSpent: increment(type === 'expense' ? signedAmount : 0),
    totalIncome: increment(type === 'income' ? signedAmount : 0),
    byCategory: type === 'expense' ? { [categoryId]: increment(signedAmount) } : {},
  };
}

function applyBalanceDeltaToBatch(
  batch: WriteBatch,
  firestore: Firestore,
  uid: string,
  delta: AccountBalances
): void {
  if (delta.bank === 0 && delta.cash === 0) {
    return;
  }
  const balancesPatch: Record<string, ReturnType<typeof increment>> = {};
  if (delta.bank !== 0) {
    balancesPatch.bank = increment(delta.bank);
  }
  if (delta.cash !== 0) {
    balancesPatch.cash = increment(delta.cash);
  }
  batch.set(doc(firestore, 'users', uid), { balances: balancesPatch }, { merge: true });
}

function resolveBalancesSetAt(options?: MutationBalanceOptions): Timestamp | null {
  return options && 'balancesSetAt' in options
    ? (options.balancesSetAt ?? null)
    : getActiveBalancesSetAt();
}

export async function addTransaction(
  input: NewTransactionInput,
  options?: MutationBalanceOptions
): Promise<TransactionMutationResult> {
  const { firestore } = requireFirebaseServices();
  const uid = useAuthStore.getState().user?.uid;
  if (!uid) throw new Error('You must be signed in to add a transaction.');

  const normalizedRequestKey = options?.requestKey?.trim();
  const nowMs = Date.now();
  const dedupeKey = normalizedRequestKey ? `${uid}:${normalizedRequestKey}` : undefined;
  const existing = resolveDedupedCreate(dedupeKey, nowMs);
  if (existing !== null) {
    return existing;
  }
  if (dedupeKey) {
    const inFlight = inFlightCreateRequests.get(dedupeKey);
    if (inFlight) {
      return inFlight;
    }
  }

  const amount = Math.round(input.amount);
  if (amount <= 0) throw new Error('Transaction amount must be greater than zero.');

  const account = normalizeAccount(input.account);
  const createdTs = Timestamp.now();
  const month = getMonthKey(input.date);
  const batch = writeBatch(firestore);
  const txRef = doc(collection(firestore, 'users', uid, 'transactions'));
  const txId = txRef?.id ?? (typeof txRef === 'string' ? txRef : `tx_${nowMs}`);
  const summaryRef = doc(firestore, 'users', uid, 'summaries', month);

  const payload: Record<string, unknown> = {
    amount,
    type: input.type,
    account,
    categoryId: input.type === 'transfer' ? 'transfer' : input.categoryId,
    merchant: input.merchant.trim(),
    note: input.note.trim(),
    date: Timestamp.fromDate(input.date),
    source: input.source,
    createdAt: createdTs,
    updatedAt: serverTimestamp(),
  };
  if (input.mood && input.type === 'expense') payload.mood = input.mood;
  const trimmedUpiRef = input.upiRef?.trim().slice(0, 80);
  if (trimmedUpiRef) payload.upiRef = trimmedUpiRef;

  batch.set(txRef, payload);

  if (input.type !== 'transfer') {
    batch.set(summaryRef, buildSummaryPayload(input.type, input.categoryId, amount), { merge: true });

    const merchantKey = normalizeMerchantKey(input.merchant);
    if (merchantKey.length > 0) {
      batch.set(
        doc(firestore, 'users', uid, 'merchantMemory', merchantKey),
        { categoryId: input.categoryId },
        { merge: true }
      );
    }
  }

  const balancesSetAt = resolveBalancesSetAt(options);
  if (shouldAffectBalances(createdTs, balancesSetAt)) {
    applyBalanceDeltaToBatch(
      batch,
      firestore,
      uid,
      computeTransactionBalanceDelta(input.type, account, amount)
    );
  }

  const runCommit = async (): Promise<TransactionMutationResult> => {
    const status = await commitBatchWithStatus(batch);
    if (dedupeKey) {
      recentCreateRequests.set(dedupeKey, {
        txId,
        status,
        recordedAtMs: nowMs,
      });
    }
    if (input.type !== 'transfer') {
      useStreakStore.getState().recordLog(input.date);
    }
    return { txId, status };
  };

  if (!dedupeKey) {
    return runCommit();
  }

  const commitPromise = runCommit().finally(() => {
    inFlightCreateRequests.delete(dedupeKey);
  });
  inFlightCreateRequests.set(dedupeKey, commitPromise);
  return commitPromise;
}

export async function updateTransaction(
  existing: ExpenseTransaction,
  next: NewTransactionInput,
  options?: MutationBalanceOptions
): Promise<TransactionWriteStatus> {
  const { firestore } = requireFirebaseServices();
  const uid = useAuthStore.getState().user?.uid;
  if (!uid) throw new Error('You must be signed in to update a transaction.');

  const nextAmount = Math.round(next.amount);
  if (nextAmount <= 0) throw new Error('Transaction amount must be greater than zero.');

  const nextAccount = normalizeAccount(next.account);
  const nextCategoryId = next.type === 'transfer' ? 'transfer' : next.categoryId;
  const oldMonth = getMonthKey(toDateValue(existing.date));
  const newMonth = getMonthKey(next.date);
  const batch = writeBatch(firestore);

  const txPatch: Record<string, unknown> = {
    amount: nextAmount,
    type: next.type,
    account: nextAccount,
    categoryId: nextCategoryId,
    merchant: next.merchant.trim(),
    note: next.note.trim(),
    date: Timestamp.fromDate(next.date),
    source: next.source,
    updatedAt: serverTimestamp(),
  };
  const nextUpiRef = next.upiRef !== undefined ? next.upiRef.trim().slice(0, 80) : existing.upiRef;
  if (nextUpiRef) txPatch.upiRef = nextUpiRef;

  batch.set(
    doc(firestore, 'users', uid, 'transactions', existing.id),
    txPatch,
    { merge: true }
  );

  if (oldMonth === newMonth) {
    const oldSpent = existing.type === 'expense' ? existing.amount : 0;
    const newSpent = next.type === 'expense' ? nextAmount : 0;
    const oldIncome = existing.type === 'income' ? existing.amount : 0;
    const newIncome = next.type === 'income' ? nextAmount : 0;
    const byCategory: Record<string, ReturnType<typeof increment>> = {};
    if (existing.type === 'expense' && next.type === 'expense' && existing.categoryId === nextCategoryId) {
      if (newSpent !== oldSpent) byCategory[nextCategoryId] = increment(newSpent - oldSpent);
    } else {
      if (existing.type === 'expense') byCategory[existing.categoryId] = increment(-existing.amount);
      if (next.type === 'expense') byCategory[nextCategoryId] = increment(nextAmount);
    }
    if (existing.type !== 'transfer' || next.type !== 'transfer') {
      batch.set(
        doc(firestore, 'users', uid, 'summaries', oldMonth),
        { totalSpent: increment(newSpent - oldSpent), totalIncome: increment(newIncome - oldIncome), byCategory },
        { merge: true }
      );
    }
  } else {
    if (existing.type !== 'transfer') {
      batch.set(
        doc(firestore, 'users', uid, 'summaries', oldMonth),
        buildSummaryPayload(existing.type, existing.categoryId, -existing.amount),
        { merge: true }
      );
    }
    if (next.type !== 'transfer') {
      batch.set(
        doc(firestore, 'users', uid, 'summaries', newMonth),
        buildSummaryPayload(next.type, nextCategoryId, nextAmount),
        { merge: true }
      );
    }
  }

  const balancesSetAt = resolveBalancesSetAt(options);
  if (shouldAffectBalances(existing.createdAt, balancesSetAt)) {
    const oldDelta = computeTransactionBalanceDelta(existing.type, existing.account, existing.amount);
    const newDelta = computeTransactionBalanceDelta(next.type, nextAccount, nextAmount);
    applyBalanceDeltaToBatch(batch, firestore, uid, diffBalanceDeltas(newDelta, oldDelta));
  }

  return commitBatchWithStatus(batch);
}

export async function deleteTransaction(
  existing: ExpenseTransaction,
  options?: MutationBalanceOptions
): Promise<TransactionWriteStatus> {
  const { firestore } = requireFirebaseServices();
  const uid = useAuthStore.getState().user?.uid;
  if (!uid) throw new Error('You must be signed in to delete a transaction.');

  const month = getMonthKey(toDateValue(existing.date));
  const batch = writeBatch(firestore);
  batch.delete(doc(firestore, 'users', uid, 'transactions', existing.id));
  if (existing.type !== 'transfer') {
    batch.set(
      doc(firestore, 'users', uid, 'summaries', month),
      buildSummaryPayload(existing.type, existing.categoryId, -existing.amount),
      { merge: true }
    );
  }

  const balancesSetAt = resolveBalancesSetAt(options);
  if (shouldAffectBalances(existing.createdAt, balancesSetAt)) {
    const delta = computeTransactionBalanceDelta(existing.type, existing.account, existing.amount);
    applyBalanceDeltaToBatch(batch, firestore, uid, invertBalanceDelta(delta));
  }

  const status = await commitBatchWithStatus(batch);
  if (existing.source === 'receipt') {
    await removeItemEntriesForTransaction(existing.id, uid).catch(() => undefined);
  }
  return status;
}

export async function restoreTransaction(
  existing: ExpenseTransaction,
  options?: MutationBalanceOptions
): Promise<TransactionWriteStatus> {
  const { firestore } = requireFirebaseServices();
  const uid = useAuthStore.getState().user?.uid;
  if (!uid) throw new Error('You must be signed in to restore a transaction.');

  const account = normalizeAccount(existing.account);
  const month = getMonthKey(toDateValue(existing.date));
  const batch = writeBatch(firestore);
  const payload: Record<string, unknown> = {
    amount: existing.amount,
    type: existing.type,
    account,
    categoryId: existing.categoryId,
    merchant: existing.merchant,
    note: existing.note,
    date: existing.date,
    source: existing.source,
    createdAt: existing.createdAt,
    updatedAt: serverTimestamp(),
  };
  if (existing.mood && existing.type === 'expense') payload.mood = existing.mood;
  if (existing.upiRef) payload.upiRef = existing.upiRef;

  batch.set(doc(firestore, 'users', uid, 'transactions', existing.id), payload);
  if (existing.type !== 'transfer') {
    batch.set(
      doc(firestore, 'users', uid, 'summaries', month),
      buildSummaryPayload(existing.type, existing.categoryId, existing.amount),
      { merge: true }
    );
  }

  const balancesSetAt = resolveBalancesSetAt(options);
  if (shouldAffectBalances(existing.createdAt, balancesSetAt)) {
    const delta = computeTransactionBalanceDelta(existing.type, account, existing.amount);
    applyBalanceDeltaToBatch(batch, firestore, uid, delta);
  }

  const status = await commitBatchWithStatus(batch);
  if (existing.source === 'receipt') {
    await restoreItemEntriesForTransaction(existing.id, uid).catch(() => undefined);
  }
  return status;
}
