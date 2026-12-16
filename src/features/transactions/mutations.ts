import {
  collection,
  doc,
  increment,
  serverTimestamp,
  Timestamp,
  writeBatch,
  type QueryDocumentSnapshot,
} from '@react-native-firebase/firestore';

import { useAuthStore } from '@/features/auth/authStore';
import { useStreakStore } from '@/features/home/streak';
import { requireFirebaseServices } from '@/lib/firebase';
import { getMonthKey, normalizeMerchantKey } from '@/lib/utils/date';
import type {
  ExpenseTransaction,
  NewTransactionInput,
  TransactionSource,
  TransactionType,
} from '@/types/finance';

export function mapTransactionDoc(docSnap: QueryDocumentSnapshot): ExpenseTransaction {
  const data = docSnap.data() as Partial<ExpenseTransaction>;
  return {
    id: docSnap.id,
    amount: typeof data.amount === 'number' ? data.amount : 0,
    type: (data.type as TransactionType | undefined) ?? 'expense',
    categoryId: typeof data.categoryId === 'string' ? data.categoryId : 'other',
    merchant: typeof data.merchant === 'string' ? data.merchant : '',
    note: typeof data.note === 'string' ? data.note : '',
    date: data.date instanceof Timestamp ? data.date : Timestamp.now(),
    source: (data.source as TransactionSource | undefined) ?? 'manual',
    mood: typeof data.mood === 'string' ? data.mood : undefined,
    createdAt: data.createdAt instanceof Timestamp ? data.createdAt : Timestamp.now(),
    updatedAt: data.updatedAt instanceof Timestamp ? data.updatedAt : Timestamp.now(),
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

export function addTransaction(input: NewTransactionInput): string {
  const { firestore } = requireFirebaseServices();
  const uid = useAuthStore.getState().user?.uid;
  if (!uid) throw new Error('You must be signed in to add a transaction.');

  const amount = Math.round(input.amount);
  if (amount <= 0) throw new Error('Transaction amount must be greater than zero.');

  const month = getMonthKey(input.date);
  const batch = writeBatch(firestore);
  const txRef = doc(collection(firestore, 'users', uid, 'transactions'));
  const summaryRef = doc(firestore, 'users', uid, 'summaries', month);

  const payload: Record<string, unknown> = {
    amount,
    type: input.type,
    categoryId: input.categoryId,
    merchant: input.merchant.trim(),
    note: input.note.trim(),
    date: Timestamp.fromDate(input.date),
    source: input.source,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (input.mood) payload.mood = input.mood;

  batch.set(txRef, payload);
  batch.set(summaryRef, buildSummaryPayload(input.type, input.categoryId, amount), { merge: true });

  const merchantKey = normalizeMerchantKey(input.merchant);
  if (merchantKey.length > 0) {
    batch.set(
      doc(firestore, 'users', uid, 'merchantMemory', merchantKey),
      { categoryId: input.categoryId },
      { merge: true }
    );
  }

  void batch.commit().catch(() => undefined);
  useStreakStore.getState().recordLog(input.date);
  return txRef.id;
}

export function updateTransaction(existing: ExpenseTransaction, next: NewTransactionInput): void {
  const { firestore } = requireFirebaseServices();
  const uid = useAuthStore.getState().user?.uid;
  if (!uid) throw new Error('You must be signed in to update a transaction.');

  const nextAmount = Math.round(next.amount);
  if (nextAmount <= 0) throw new Error('Transaction amount must be greater than zero.');

  const oldMonth = getMonthKey(existing.date.toDate());
  const newMonth = getMonthKey(next.date);
  const batch = writeBatch(firestore);

  batch.set(
    doc(firestore, 'users', uid, 'transactions', existing.id),
    {
      amount: nextAmount,
      type: next.type,
      categoryId: next.categoryId,
      merchant: next.merchant.trim(),
      note: next.note.trim(),
      date: Timestamp.fromDate(next.date),
      source: next.source,
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );

  if (oldMonth === newMonth) {
    const oldSpent = existing.type === 'expense' ? existing.amount : 0;
    const newSpent = next.type === 'expense' ? nextAmount : 0;
    const oldIncome = existing.type === 'income' ? existing.amount : 0;
    const newIncome = next.type === 'income' ? nextAmount : 0;
    const byCategory: Record<string, ReturnType<typeof increment>> = {};
    if (existing.type === 'expense' && next.type === 'expense' && existing.categoryId === next.categoryId) {
      if (newSpent !== oldSpent) byCategory[next.categoryId] = increment(newSpent - oldSpent);
    } else {
      if (existing.type === 'expense') byCategory[existing.categoryId] = increment(-existing.amount);
      if (next.type === 'expense') byCategory[next.categoryId] = increment(nextAmount);
    }
    batch.set(
      doc(firestore, 'users', uid, 'summaries', oldMonth),
      { totalSpent: increment(newSpent - oldSpent), totalIncome: increment(newIncome - oldIncome), byCategory },
      { merge: true }
    );
  } else {
    batch.set(
      doc(firestore, 'users', uid, 'summaries', oldMonth),
      buildSummaryPayload(existing.type, existing.categoryId, -existing.amount),
      { merge: true }
    );
    batch.set(
      doc(firestore, 'users', uid, 'summaries', newMonth),
      buildSummaryPayload(next.type, next.categoryId, nextAmount),
      { merge: true }
    );
  }

  void batch.commit().catch(() => undefined);
}

export function deleteTransaction(existing: ExpenseTransaction): void {
  const { firestore } = requireFirebaseServices();
  const uid = useAuthStore.getState().user?.uid;
  if (!uid) return;

  const month = getMonthKey(existing.date.toDate());
  const batch = writeBatch(firestore);
  batch.delete(doc(firestore, 'users', uid, 'transactions', existing.id));
  batch.set(
    doc(firestore, 'users', uid, 'summaries', month),
    buildSummaryPayload(existing.type, existing.categoryId, -existing.amount),
    { merge: true }
  );
  void batch.commit().catch(() => undefined);
}

export function restoreTransaction(existing: ExpenseTransaction): void {
  const { firestore } = requireFirebaseServices();
  const uid = useAuthStore.getState().user?.uid;
  if (!uid) return;

  const month = getMonthKey(existing.date.toDate());
  const batch = writeBatch(firestore);
  const payload: Record<string, unknown> = {
    amount: existing.amount,
    type: existing.type,
    categoryId: existing.categoryId,
    merchant: existing.merchant,
    note: existing.note,
    date: existing.date,
    source: existing.source,
    createdAt: existing.createdAt,
    updatedAt: serverTimestamp(),
  };
  if (existing.mood) payload.mood = existing.mood;

  batch.set(doc(firestore, 'users', uid, 'transactions', existing.id), payload);
  batch.set(
    doc(firestore, 'users', uid, 'summaries', month),
    buildSummaryPayload(existing.type, existing.categoryId, existing.amount),
    { merge: true }
  );
  void batch.commit().catch(() => undefined);
}
