import { useEffect, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  increment,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  writeBatch,
  type QueryDocumentSnapshot,
} from '@react-native-firebase/firestore';

import { useAuthStore } from '@/features/auth/authStore';
import { useStreakStore } from '@/features/home/streak';
import { getActiveBalancesSetAt } from '@/features/profile/api';
import {
  computeTransactionBalanceDelta,
  normalizeAccount,
  shouldAffectBalances,
} from '@/features/transactions/balanceMath';
import { type MutationBalanceOptions } from '@/features/transactions/mutations';
import { getFirebaseServices, requireFirebaseServices } from '@/lib/firebase';
import {
  commitBatchWithStatus,
  setDocWithStatus,
  type FirestoreWriteStatus,
} from '@/lib/firebase/writeStatus';
import {
  cancelRecurringBillReminder,
  syncRecurringBillReminder,
} from '@/lib/notifications/dailyPulse';
import { getMonthKey, normalizeMerchantKey } from '@/lib/utils/date';
import {
  CURRENCY_MAP,
  type CurrencyCode,
  type NewRecurringInput,
  type RecurringFrequency,
  type RecurringItem,
} from '@/types/finance';
import { advanceDueDate, buildRecurringTransactionId } from './recurringMath';

const inFlightOccurrences = new Set<string>();

function parseTimestampField(value: unknown): Timestamp {
  if (value && typeof (value as Timestamp).toDate === 'function') {
    return value as Timestamp;
  }
  if (typeof Timestamp === 'function' && value instanceof Timestamp) {
    return value;
  }
  return Timestamp.now();
}

export function mapRecurringDoc(docSnap: QueryDocumentSnapshot): RecurringItem {
  const data = docSnap.data() as Partial<RecurringItem>;
  const frequency: RecurringFrequency =
    data.frequency === 'weekly' || data.frequency === 'yearly' ? data.frequency : 'monthly';
  return {
    id: docSnap.id,
    name: typeof data.name === 'string' ? data.name : 'Recurring',
    amount: typeof data.amount === 'number' ? Math.round(data.amount) : 0,
    type: data.type === 'income' ? 'income' : 'expense',
    categoryId: typeof data.categoryId === 'string' ? data.categoryId : 'bills',
    account: normalizeAccount(data.account),
    frequency,
    nextDueDate: parseTimestampField(data.nextDueDate),
    active: data.active !== false,
    hasPendingWrites: docSnap.metadata.hasPendingWrites,
  };
}

export interface UseRecurringResult {
  items: RecurringItem[];
  loading: boolean;
  hasPendingWrites: boolean;
  error: string | null;
}

export function useRecurringItems(): UseRecurringResult {
  const uid = useAuthStore((state) => state.user?.uid);
  const [items, setItems] = useState<RecurringItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [hasPendingWrites, setHasPendingWrites] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const services = getFirebaseServices();
    if (!uid || !services) {
      return undefined;
    }

    const q = query(
      collection(services.firestore, 'users', uid, 'recurring'),
      orderBy('nextDueDate', 'asc')
    );

    const unsubscribe = onSnapshot(
      q,
      { includeMetadataChanges: true },
      (snapshot) => {
        setHasPendingWrites(snapshot.metadata.hasPendingWrites);
        setItems(snapshot.docs.map(mapRecurringDoc));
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
    return { items: [], loading: false, hasPendingWrites: false, error: null };
  }

  return { items, loading, hasPendingWrites, error };
}

export function addRecurringItem(
  input: NewRecurringInput,
  currencyCode: CurrencyCode = 'INR'
): string {
  const { firestore } = requireFirebaseServices();
  const uid = useAuthStore.getState().user?.uid;
  if (!uid) throw new Error('You must be signed in to add a recurring item.');

  const amount = Math.round(input.amount);
  if (amount <= 0) throw new Error('Amount must be greater than zero.');

  const trimmedName = input.name.trim();
  if (!trimmedName) throw new Error('Enter a name for this recurring item.');

  const ref = doc(collection(firestore, 'users', uid, 'recurring'));
  const dueDate = new Date(
    input.nextDueDate.getFullYear(),
    input.nextDueDate.getMonth(),
    input.nextDueDate.getDate(),
    12,
    0,
    0,
    0
  );
  const nextDueTs = Timestamp.fromDate(dueDate);
  const account = normalizeAccount(input.account);

  const payload = {
    name: trimmedName.slice(0, 80),
    amount,
    type: input.type,
    categoryId: input.categoryId,
    account,
    frequency: input.frequency,
    nextDueDate: nextDueTs,
    active: input.active,
  };

  void setDoc(ref, payload).catch(() => undefined);

  const item: RecurringItem = {
    id: ref.id,
    ...payload,
    hasPendingWrites: true,
  };
  void syncRecurringBillReminder(item, CURRENCY_MAP[currencyCode], { promptPermission: true }).catch(
    () => undefined
  );

  return ref.id;
}

export function updateRecurringItem(
  existingId: string,
  input: NewRecurringInput,
  currencyCode: CurrencyCode = 'INR'
): void {
  const { firestore } = requireFirebaseServices();
  const uid = useAuthStore.getState().user?.uid;
  if (!uid) throw new Error('You must be signed in to update a recurring item.');

  const amount = Math.round(input.amount);
  if (amount <= 0) throw new Error('Amount must be greater than zero.');

  const trimmedName = input.name.trim();
  if (!trimmedName) throw new Error('Enter a name for this recurring item.');

  const dueDate = new Date(
    input.nextDueDate.getFullYear(),
    input.nextDueDate.getMonth(),
    input.nextDueDate.getDate(),
    12,
    0,
    0,
    0
  );
  const nextDueTs = Timestamp.fromDate(dueDate);
  const account = normalizeAccount(input.account);
  const payload = {
    name: trimmedName.slice(0, 80),
    amount,
    type: input.type,
    categoryId: input.categoryId,
    account,
    frequency: input.frequency,
    nextDueDate: nextDueTs,
    active: input.active,
  };

  void setDoc(doc(firestore, 'users', uid, 'recurring', existingId), payload, { merge: true }).catch(
    () => undefined
  );

  void syncRecurringBillReminder(
    { id: existingId, ...payload, hasPendingWrites: true },
    CURRENCY_MAP[currencyCode],
    { promptPermission: true }
  ).catch(() => undefined);
}

export function toggleRecurringActive(
  item: RecurringItem,
  currencyCode: CurrencyCode = 'INR'
): void {
  const { firestore } = requireFirebaseServices();
  const uid = useAuthStore.getState().user?.uid;
  if (!uid) return;

  const nextActive = !item.active;
  void setDoc(
    doc(firestore, 'users', uid, 'recurring', item.id),
    { active: nextActive },
    { merge: true }
  ).catch(() => undefined);

  void syncRecurringBillReminder(
    { ...item, active: nextActive },
    CURRENCY_MAP[currencyCode],
    { promptPermission: false }
  ).catch(() => undefined);
}

export function deleteRecurringItem(recurringId: string): void {
  const { firestore } = requireFirebaseServices();
  const uid = useAuthStore.getState().user?.uid;
  if (!uid) return;

  void deleteDoc(doc(firestore, 'users', uid, 'recurring', recurringId)).catch(() => undefined);
  void cancelRecurringBillReminder(recurringId).catch(() => undefined);
}

/**
 * Confirms payment/receipt of a due recurring item:
 * writes transaction `{recurringId}_{YYYY-MM-DD}`, updates summary & balances in one batch,
 * and advances `nextDueDate` by one cycle.
 */
export function markRecurringPaid(
  item: RecurringItem,
  currencyCode: CurrencyCode = 'INR',
  options?: MutationBalanceOptions
): boolean {
  const { firestore } = requireFirebaseServices();
  const uid = useAuthStore.getState().user?.uid;
  if (!uid) throw new Error('You must be signed in to record recurring payment.');

  const dueDate = item.nextDueDate.toDate();
  const txId = buildRecurringTransactionId(item.id, dueDate);
  const lockKey = `${uid}:${txId}`;
  if (inFlightOccurrences.has(lockKey)) {
    return false;
  }
  inFlightOccurrences.add(lockKey);

  const amount = Math.round(item.amount);
  const account = normalizeAccount(item.account);
  const txDate = new Date();
  const createdTs = Timestamp.now();
  const month = getMonthKey(txDate);
  const nextDue = advanceDueDate(dueDate, item.frequency);
  const nextDueTs = Timestamp.fromDate(nextDue);

  const batch = writeBatch(firestore);
  const txRef = doc(firestore, 'users', uid, 'transactions', txId);
  const summaryRef = doc(firestore, 'users', uid, 'summaries', month);
  const recurringRef = doc(firestore, 'users', uid, 'recurring', item.id);

  batch.set(txRef, {
    amount,
    type: item.type,
    account,
    categoryId: item.categoryId,
    merchant: item.name.trim(),
    note: `Recurring (${item.frequency})`,
    date: Timestamp.fromDate(txDate),
    source: 'manual',
    createdAt: createdTs,
    updatedAt: serverTimestamp(),
  });

  batch.set(
    summaryRef,
    {
      totalSpent: increment(item.type === 'expense' ? amount : 0),
      totalIncome: increment(item.type === 'income' ? amount : 0),
      byCategory: item.type === 'expense' ? { [item.categoryId]: increment(amount) } : {},
    },
    { merge: true }
  );

  const merchantKey = normalizeMerchantKey(item.name);
  if (merchantKey.length > 0) {
    batch.set(
      doc(firestore, 'users', uid, 'merchantMemory', merchantKey),
      { categoryId: item.categoryId },
      { merge: true }
    );
  }

  const balancesSetAt =
    options && 'balancesSetAt' in options
      ? (options.balancesSetAt ?? null)
      : getActiveBalancesSetAt();

  if (shouldAffectBalances(createdTs, balancesSetAt)) {
    const delta = computeTransactionBalanceDelta(item.type, account, amount);
    const balancesPatch: Record<string, ReturnType<typeof increment>> = {};
    if (delta.bank !== 0) balancesPatch.bank = increment(delta.bank);
    if (delta.cash !== 0) balancesPatch.cash = increment(delta.cash);
    if (delta.bank !== 0 || delta.cash !== 0) {
      batch.set(doc(firestore, 'users', uid), { balances: balancesPatch }, { merge: true });
    }
  }

  batch.set(recurringRef, { nextDueDate: nextDueTs }, { merge: true });

  void batch
    .commit()
    .catch(() => undefined)
    .finally(() => {
      inFlightOccurrences.delete(lockKey);
    });

  useStreakStore.getState().recordLog(txDate);
  void syncRecurringBillReminder(
    { ...item, nextDueDate: nextDueTs },
    CURRENCY_MAP[currencyCode],
    { promptPermission: false }
  ).catch(() => undefined);

  return true;
}

/**
 * Advances `nextDueDate` by one cycle without creating a transaction or changing balances.
 */
export function skipRecurringOccurrence(
  item: RecurringItem,
  currencyCode: CurrencyCode = 'INR'
): void {
  const { firestore } = requireFirebaseServices();
  const uid = useAuthStore.getState().user?.uid;
  if (!uid) return;

  const nextDue = advanceDueDate(item.nextDueDate.toDate(), item.frequency);
  const nextDueTs = Timestamp.fromDate(nextDue);

  void setDoc(
    doc(firestore, 'users', uid, 'recurring', item.id),
    { nextDueDate: nextDueTs },
    { merge: true }
  ).catch(() => undefined);

  void syncRecurringBillReminder(
    { ...item, nextDueDate: nextDueTs },
    CURRENCY_MAP[currencyCode],
    { promptPermission: false }
  ).catch(() => undefined);
}

function buildRecurringPayload(input: NewRecurringInput) {
  const amount = Math.round(input.amount);
  if (amount <= 0) throw new Error('Amount must be greater than zero.');
  const trimmedName = input.name.trim();
  if (!trimmedName) throw new Error('Enter a name for this recurring item.');
  const dueDate = new Date(
    input.nextDueDate.getFullYear(),
    input.nextDueDate.getMonth(),
    input.nextDueDate.getDate(),
    12,
    0,
    0,
    0
  );
  return {
    name: trimmedName.slice(0, 80),
    amount,
    type: input.type,
    categoryId: input.categoryId,
    account: normalizeAccount(input.account),
    frequency: input.frequency,
    nextDueDate: Timestamp.fromDate(dueDate),
    active: input.active,
  };
}

export async function addRecurringItemAsync(
  input: NewRecurringInput,
  currencyCode: CurrencyCode = 'INR'
): Promise<{ recurringId: string; status: FirestoreWriteStatus }> {
  const { firestore } = requireFirebaseServices();
  const uid = useAuthStore.getState().user?.uid;
  if (!uid) throw new Error('You must be signed in to add a recurring item.');

  const ref = doc(collection(firestore, 'users', uid, 'recurring'));
  const recurringId = ref?.id ?? `rec_${Date.now()}`;
  const payload = buildRecurringPayload(input);
  const status = await setDocWithStatus(ref, payload);

  void syncRecurringBillReminder(
    { id: recurringId, ...payload, hasPendingWrites: status === 'queued' },
    CURRENCY_MAP[currencyCode],
    { promptPermission: true }
  ).catch(() => undefined);

  return { recurringId, status };
}

export async function updateRecurringItemAsync(
  existingId: string,
  input: NewRecurringInput,
  currencyCode: CurrencyCode = 'INR'
): Promise<FirestoreWriteStatus> {
  const { firestore } = requireFirebaseServices();
  const uid = useAuthStore.getState().user?.uid;
  if (!uid) throw new Error('You must be signed in to update a recurring item.');

  const payload = buildRecurringPayload(input);
  const status = await setDocWithStatus(
    doc(firestore, 'users', uid, 'recurring', existingId),
    payload,
    { merge: true }
  );

  void syncRecurringBillReminder(
    { id: existingId, ...payload, hasPendingWrites: status === 'queued' },
    CURRENCY_MAP[currencyCode],
    { promptPermission: true }
  ).catch(() => undefined);

  return status;
}

export async function markRecurringPaidAsync(
  item: RecurringItem,
  currencyCode: CurrencyCode = 'INR',
  options?: MutationBalanceOptions
): Promise<{ status: FirestoreWriteStatus; skippedDuplicate?: boolean }> {
  const { firestore } = requireFirebaseServices();
  const uid = useAuthStore.getState().user?.uid;
  if (!uid) throw new Error('You must be signed in to record recurring payment.');

  const dueDate = item.nextDueDate.toDate();
  const txId = buildRecurringTransactionId(item.id, dueDate);
  const lockKey = `${uid}:${txId}`;
  if (inFlightOccurrences.has(lockKey)) {
    return { status: 'saved', skippedDuplicate: true };
  }
  inFlightOccurrences.add(lockKey);

  try {
    const amount = Math.round(item.amount);
    const account = normalizeAccount(item.account);
    const txDate = new Date();
    const createdTs = Timestamp.now();
    const month = getMonthKey(txDate);
    const nextDue = advanceDueDate(dueDate, item.frequency);
    const nextDueTs = Timestamp.fromDate(nextDue);

    const batch = writeBatch(firestore);
    const txRef = doc(firestore, 'users', uid, 'transactions', txId);
    const summaryRef = doc(firestore, 'users', uid, 'summaries', month);
    const recurringRef = doc(firestore, 'users', uid, 'recurring', item.id);

    batch.set(txRef, {
      amount,
      type: item.type,
      account,
      categoryId: item.categoryId,
      merchant: item.name.trim(),
      note: `Recurring (${item.frequency})`,
      date: Timestamp.fromDate(txDate),
      source: 'manual',
      createdAt: createdTs,
      updatedAt: serverTimestamp(),
    });

    batch.set(
      summaryRef,
      {
        totalSpent: increment(item.type === 'expense' ? amount : 0),
        totalIncome: increment(item.type === 'income' ? amount : 0),
        byCategory: item.type === 'expense' ? { [item.categoryId]: increment(amount) } : {},
      },
      { merge: true }
    );

    const merchantKey = normalizeMerchantKey(item.name);
    if (merchantKey.length > 0) {
      batch.set(
        doc(firestore, 'users', uid, 'merchantMemory', merchantKey),
        { categoryId: item.categoryId },
        { merge: true }
      );
    }

    const balancesSetAt =
      options && 'balancesSetAt' in options
        ? (options.balancesSetAt ?? null)
        : getActiveBalancesSetAt();

    if (shouldAffectBalances(createdTs, balancesSetAt)) {
      const delta = computeTransactionBalanceDelta(item.type, account, amount);
      const balancesPatch: Record<string, ReturnType<typeof increment>> = {};
      if (delta.bank !== 0) balancesPatch.bank = increment(delta.bank);
      if (delta.cash !== 0) balancesPatch.cash = increment(delta.cash);
      if (delta.bank !== 0 || delta.cash !== 0) {
        batch.set(doc(firestore, 'users', uid), { balances: balancesPatch }, { merge: true });
      }
    }

    batch.set(recurringRef, { nextDueDate: nextDueTs }, { merge: true });
    const status = await commitBatchWithStatus(batch);

    useStreakStore.getState().recordLog(txDate);
    void syncRecurringBillReminder(
      { ...item, nextDueDate: nextDueTs },
      CURRENCY_MAP[currencyCode],
      { promptPermission: false }
    ).catch(() => undefined);

    return { status };
  } finally {
    inFlightOccurrences.delete(lockKey);
  }
}

export async function skipRecurringOccurrenceAsync(
  item: RecurringItem,
  currencyCode: CurrencyCode = 'INR'
): Promise<FirestoreWriteStatus> {
  const { firestore } = requireFirebaseServices();
  const uid = useAuthStore.getState().user?.uid;
  if (!uid) throw new Error('You must be signed in to skip a recurring bill.');

  const nextDue = advanceDueDate(item.nextDueDate.toDate(), item.frequency);
  const nextDueTs = Timestamp.fromDate(nextDue);
  const status = await setDocWithStatus(
    doc(firestore, 'users', uid, 'recurring', item.id),
    { nextDueDate: nextDueTs },
    { merge: true }
  );

  void syncRecurringBillReminder(
    { ...item, nextDueDate: nextDueTs },
    CURRENCY_MAP[currencyCode],
    { promptPermission: false }
  ).catch(() => undefined);

  return status;
}
