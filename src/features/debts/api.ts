import { useEffect, useState } from 'react';
import {
  collection,
  doc,
  increment,
  onSnapshot,
  orderBy,
  query,
  Timestamp,
  writeBatch,
  type Firestore,
  type QueryDocumentSnapshot,
  type WriteBatch,
} from '@react-native-firebase/firestore';

import { useAuthStore } from '@/features/auth/authStore';
import { getActiveBalancesSetAt } from '@/features/profile/api';
import {
  diffBalanceDeltas,
  invertBalanceDelta,
  normalizeAccount,
  shouldAffectBalances,
} from '@/features/transactions/balanceMath';
import { type MutationBalanceOptions } from '@/features/transactions/mutations';
import { getFirebaseServices, requireFirebaseServices } from '@/lib/firebase';
import {
  commitBatchWithStatus,
  type FirestoreWriteStatus,
} from '@/lib/firebase/writeStatus';
import type {
  AccountBalances,
  DebtDirection,
  DebtEntry,
  DebtPayment,
  NewDebtInput,
  NewDebtPaymentInput,
} from '@/types/finance';
import {
  computeDebtNetBalanceDelta,
  computeDebtPaymentBalanceDelta,
  computeDebtPrincipalBalanceDelta,
} from './debtMath';

function parseTs(value: unknown, fallback: Timestamp): Timestamp {
  if (value && typeof (value as Timestamp).toDate === 'function') {
    return value as Timestamp;
  }
  if (typeof Timestamp === 'function' && value instanceof Timestamp) {
    return value;
  }
  return fallback;
}

function parsePayments(raw: unknown): DebtPayment[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw
    .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
    .map((item, idx) => ({
      id: typeof item.id === 'string' ? item.id : `pay_${idx}`,
      amount: typeof item.amount === 'number' ? Math.round(item.amount) : 0,
      account: normalizeAccount(item.account as DebtPayment['account']),
      date: parseTs(item.date, Timestamp.fromDate(new Date(0))),
      note: typeof item.note === 'string' ? item.note : '',
      skipBalanceChange: item.skipBalanceChange === true,
      createdAt: parseTs(item.createdAt, parseTs(item.date, Timestamp.fromDate(new Date(0)))),
    }))
    .filter((p) => p.amount > 0);
}

export function mapDebtDoc(docSnap: QueryDocumentSnapshot): DebtEntry {
  const data = docSnap.data() as Partial<DebtEntry>;
  const direction: DebtDirection = data.direction === 'iOwe' ? 'iOwe' : 'theyOwe';
  return {
    id: docSnap.id,
    person: typeof data.person === 'string' ? data.person : 'Person',
    amount: typeof data.amount === 'number' ? Math.round(data.amount) : 0,
    direction,
    account: normalizeAccount(data.account),
    date: parseTs(data.date, Timestamp.now()),
    note: typeof data.note === 'string' ? data.note : '',
    payments: parsePayments(data.payments),
    skipBalanceChange: data.skipBalanceChange === true,
    createdAt: parseTs(data.createdAt, Timestamp.fromDate(new Date(0))),
    hasPendingWrites: docSnap.metadata.hasPendingWrites,
  };
}

export interface UseDebtsResult {
  debts: DebtEntry[];
  loading: boolean;
  hasPendingWrites: boolean;
  error: string | null;
}

export function useDebts(): UseDebtsResult {
  const uid = useAuthStore((state) => state.user?.uid);
  const [debts, setDebts] = useState<DebtEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [hasPendingWrites, setHasPendingWrites] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const services = getFirebaseServices();
    if (!uid || !services) {
      return undefined;
    }

    const q = query(
      collection(services.firestore, 'users', uid, 'debts'),
      orderBy('date', 'desc')
    );

    const unsubscribe = onSnapshot(
      q,
      { includeMetadataChanges: true },
      (snapshot) => {
        setHasPendingWrites(snapshot.metadata.hasPendingWrites);
        setDebts(snapshot.docs.map(mapDebtDoc));
        setLoading(false);
        setError(null);
      },
      (err) => {
        setError(err.message);
        setLoading(false);
      }
    );

    return unsubscribe;
  }, [uid]);

  if (!uid) {
    return { debts: [], loading: false, hasPendingWrites: false, error: null };
  }

  return { debts, loading, hasPendingWrites, error };
}

function applyDebtBalanceDelta(
  batch: WriteBatch,
  firestore: Firestore,
  uid: string,
  delta: AccountBalances
): void {
  if (delta.bank === 0 && delta.cash === 0) {
    return;
  }
  const balancesPatch: Record<string, ReturnType<typeof increment>> = {};
  if (delta.bank !== 0) balancesPatch.bank = increment(delta.bank);
  if (delta.cash !== 0) balancesPatch.cash = increment(delta.cash);
  batch.set(doc(firestore, 'users', uid), { balances: balancesPatch }, { merge: true });
}

function resolveBalancesSetAt(options?: MutationBalanceOptions): Timestamp | null {
  return options && 'balancesSetAt' in options
    ? (options.balancesSetAt ?? null)
    : getActiveBalancesSetAt();
}

export function addDebt(
  input: NewDebtInput,
  options?: MutationBalanceOptions
): string {
  const { firestore } = requireFirebaseServices();
  const uid = useAuthStore.getState().user?.uid;
  if (!uid) throw new Error('You must be signed in to add an Udhaar entry.');

  const person = input.person.trim().slice(0, 80);
  if (!person) throw new Error('Enter the person’s name.');

  const amount = Math.round(input.amount);
  if (amount <= 0) throw new Error('Amount must be greater than zero.');

  const account = normalizeAccount(input.account);
  const createdTs = Timestamp.now();
  const skipBalanceChange = input.skipBalanceChange === true;

  const batch = writeBatch(firestore);
  const debtRef = doc(collection(firestore, 'users', uid, 'debts'));

  batch.set(debtRef, {
    person,
    amount,
    direction: input.direction,
    account,
    date: Timestamp.fromDate(input.date),
    note: input.note.trim().slice(0, 500),
    payments: [],
    skipBalanceChange,
    createdAt: createdTs,
  });

  const balancesSetAt = resolveBalancesSetAt(options);
  if (!skipBalanceChange && shouldAffectBalances(createdTs, balancesSetAt)) {
    applyDebtBalanceDelta(
      batch,
      firestore,
      uid,
      computeDebtPrincipalBalanceDelta(input.direction, account, amount, false)
    );
  }

  void batch.commit().catch(() => undefined);
  return debtRef.id;
}

export function addDebtPayment(
  debt: DebtEntry,
  paymentInput: NewDebtPaymentInput,
  options?: MutationBalanceOptions
): void {
  const { firestore } = requireFirebaseServices();
  const uid = useAuthStore.getState().user?.uid;
  if (!uid) throw new Error('You must be signed in to record a payment.');

  const amount = Math.round(paymentInput.amount);
  if (amount <= 0) throw new Error('Payment amount must be greater than zero.');

  const account = normalizeAccount(paymentInput.account);
  const paymentTs = Timestamp.now();
  const skipBalanceChange = paymentInput.skipBalanceChange === true;

  const nextPayment: DebtPayment = {
    id: `pay_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    amount,
    account,
    date: Timestamp.fromDate(paymentInput.date),
    note: paymentInput.note.trim().slice(0, 200),
    skipBalanceChange,
    createdAt: paymentTs,
  };

  const nextPayments = [...debt.payments, nextPayment];
  const batch = writeBatch(firestore);

  batch.set(
    doc(firestore, 'users', uid, 'debts', debt.id),
    {
      payments: nextPayments.map((p) => ({
        id: p.id,
        amount: p.amount,
        account: p.account,
        date: p.date,
        note: p.note,
        skipBalanceChange: p.skipBalanceChange === true,
        createdAt: p.createdAt ?? p.date,
      })),
    },
    { merge: true }
  );

  const balancesSetAt = resolveBalancesSetAt(options);
  if (!skipBalanceChange && shouldAffectBalances(paymentTs, balancesSetAt)) {
    applyDebtBalanceDelta(
      batch,
      firestore,
      uid,
      computeDebtPaymentBalanceDelta(debt.direction, account, amount, false)
    );
  }

  void batch.commit().catch(() => undefined);
}

export function updateDebt(
  existing: DebtEntry,
  next: NewDebtInput,
  options?: MutationBalanceOptions
): void {
  const { firestore } = requireFirebaseServices();
  const uid = useAuthStore.getState().user?.uid;
  if (!uid) throw new Error('You must be signed in to update this entry.');

  const person = next.person.trim().slice(0, 80);
  if (!person) throw new Error('Enter the person’s name.');

  const nextAmount = Math.round(next.amount);
  if (nextAmount <= 0) throw new Error('Amount must be greater than zero.');

  const nextAccount = normalizeAccount(next.account);
  const nextSkip = next.skipBalanceChange === true;
  const batch = writeBatch(firestore);

  batch.set(
    doc(firestore, 'users', uid, 'debts', existing.id),
    {
      person,
      amount: nextAmount,
      direction: next.direction,
      account: nextAccount,
      date: Timestamp.fromDate(next.date),
      note: next.note.trim().slice(0, 500),
      skipBalanceChange: nextSkip,
    },
    { merge: true }
  );

  const balancesSetAt = resolveBalancesSetAt(options);
  const oldNet = computeDebtNetBalanceDelta(existing, balancesSetAt);
  const newNet = computeDebtNetBalanceDelta(
    {
      ...existing,
      amount: nextAmount,
      direction: next.direction,
      account: nextAccount,
      skipBalanceChange: nextSkip,
    },
    balancesSetAt,
    next.direction
  );
  applyDebtBalanceDelta(batch, firestore, uid, diffBalanceDeltas(newNet, oldNet));

  void batch.commit().catch(() => undefined);
}

export function deleteDebt(
  existing: DebtEntry,
  options?: MutationBalanceOptions
): void {
  const { firestore } = requireFirebaseServices();
  const uid = useAuthStore.getState().user?.uid;
  if (!uid) return;

  const batch = writeBatch(firestore);
  batch.delete(doc(firestore, 'users', uid, 'debts', existing.id));

  const balancesSetAt = resolveBalancesSetAt(options);
  const netDelta = computeDebtNetBalanceDelta(existing, balancesSetAt);
  applyDebtBalanceDelta(batch, firestore, uid, invertBalanceDelta(netDelta));

  void batch.commit().catch(() => undefined);
}

export function restoreDebt(
  existing: DebtEntry,
  options?: MutationBalanceOptions
): void {
  const { firestore } = requireFirebaseServices();
  const uid = useAuthStore.getState().user?.uid;
  if (!uid) return;

  const batch = writeBatch(firestore);
  batch.set(doc(firestore, 'users', uid, 'debts', existing.id), {
    person: existing.person,
    amount: existing.amount,
    direction: existing.direction,
    account: normalizeAccount(existing.account),
    date: existing.date,
    note: existing.note,
    payments: existing.payments.map((p) => ({
      id: p.id,
      amount: p.amount,
      account: p.account,
      date: p.date,
      note: p.note,
      skipBalanceChange: p.skipBalanceChange === true,
      createdAt: p.createdAt ?? p.date,
    })),
    skipBalanceChange: existing.skipBalanceChange === true,
    createdAt: existing.createdAt,
  });

  const balancesSetAt = resolveBalancesSetAt(options);
  const netDelta = computeDebtNetBalanceDelta(existing, balancesSetAt);
  applyDebtBalanceDelta(batch, firestore, uid, netDelta);

  void batch.commit().catch(() => undefined);
}

/**
 * Awaited offline-aware Udhaar creation adapter for Luma Voice.
 * Reuses exact debt & balance delta math and reports `'saved' | 'queued'`.
 */
export async function addDebtAsync(
  input: NewDebtInput,
  options?: MutationBalanceOptions
): Promise<{ debtId: string; status: FirestoreWriteStatus }> {
  const { firestore } = requireFirebaseServices();
  const uid = useAuthStore.getState().user?.uid;
  if (!uid) throw new Error('You must be signed in to add an Udhaar entry.');

  const person = input.person.trim().slice(0, 80);
  if (!person) throw new Error('Enter the person’s name.');

  const amount = Math.round(input.amount);
  if (amount <= 0) throw new Error('Amount must be greater than zero.');

  const account = normalizeAccount(input.account);
  const createdTs = Timestamp.now();
  const skipBalanceChange = input.skipBalanceChange === true;

  const batch = writeBatch(firestore);
  const debtRef = doc(collection(firestore, 'users', uid, 'debts'));
  const debtId = debtRef?.id ?? `debt_${Date.now()}`;

  batch.set(debtRef, {
    person,
    amount,
    direction: input.direction,
    account,
    date: Timestamp.fromDate(input.date),
    note: input.note.trim().slice(0, 500),
    payments: [],
    skipBalanceChange,
    createdAt: createdTs,
  });

  const balancesSetAt = resolveBalancesSetAt(options);
  if (!skipBalanceChange && shouldAffectBalances(createdTs, balancesSetAt)) {
    applyDebtBalanceDelta(
      batch,
      firestore,
      uid,
      computeDebtPrincipalBalanceDelta(input.direction, account, amount, false)
    );
  }

  const status = await commitBatchWithStatus(batch);
  return { debtId, status };
}

/**
 * Awaited offline-aware Udhaar repayment adapter for Luma Voice.
 */
export async function addDebtPaymentAsync(
  debt: DebtEntry,
  paymentInput: NewDebtPaymentInput,
  options?: MutationBalanceOptions
): Promise<FirestoreWriteStatus> {
  const { firestore } = requireFirebaseServices();
  const uid = useAuthStore.getState().user?.uid;
  if (!uid) throw new Error('You must be signed in to record a payment.');

  const amount = Math.round(paymentInput.amount);
  if (amount <= 0) throw new Error('Payment amount must be greater than zero.');

  const account = normalizeAccount(paymentInput.account);
  const paymentTs = Timestamp.now();
  const skipBalanceChange = paymentInput.skipBalanceChange === true;

  const nextPayment: DebtPayment = {
    id: `pay_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    amount,
    account,
    date: Timestamp.fromDate(paymentInput.date),
    note: paymentInput.note.trim().slice(0, 200),
    skipBalanceChange,
    createdAt: paymentTs,
  };

  const nextPayments = [...debt.payments, nextPayment];
  const batch = writeBatch(firestore);

  batch.set(
    doc(firestore, 'users', uid, 'debts', debt.id),
    {
      payments: nextPayments.map((p) => ({
        id: p.id,
        amount: p.amount,
        account: p.account,
        date: p.date,
        note: p.note,
        skipBalanceChange: p.skipBalanceChange === true,
        createdAt: p.createdAt ?? p.date,
      })),
    },
    { merge: true }
  );

  const balancesSetAt = resolveBalancesSetAt(options);
  if (!skipBalanceChange && shouldAffectBalances(paymentTs, balancesSetAt)) {
    applyDebtBalanceDelta(
      batch,
      firestore,
      uid,
      computeDebtPaymentBalanceDelta(debt.direction, account, amount, false)
    );
  }

  return commitBatchWithStatus(batch);
}

/**
 * Awaited offline-aware Udhaar delete adapter for Luma Voice.
 */
export async function deleteDebtAsync(
  existing: DebtEntry,
  options?: MutationBalanceOptions
): Promise<FirestoreWriteStatus> {
  const { firestore } = requireFirebaseServices();
  const uid = useAuthStore.getState().user?.uid;
  if (!uid) throw new Error('You must be signed in to delete an Udhaar entry.');

  const batch = writeBatch(firestore);
  batch.delete(doc(firestore, 'users', uid, 'debts', existing.id));

  const balancesSetAt = resolveBalancesSetAt(options);
  const netDelta = computeDebtNetBalanceDelta(existing, balancesSetAt);
  applyDebtBalanceDelta(batch, firestore, uid, invertBalanceDelta(netDelta));

  return commitBatchWithStatus(batch);
}
