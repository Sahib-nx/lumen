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

/**
 * Adds a transaction and atomically updates summaries/{YYYY-MM} and merchantMemory in a batch write.
 * Writes straight to Firestore offline cache without blocking on server confirmation.
 */
export function addTransaction(input: NewTransactionInput): string {
  const { firestore } = requireFirebaseServices();
  const uid = useAuthStore.getState().user?.uid;
  if (!uid) {
    throw new Error('You must be signed in to add a transaction.');
  }

  const amount = Math.round(input.amount);
  if (amount <= 0) {
    throw new Error('Transaction amount must be greater than zero.');
  }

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
  if (input.mood) {
    payload.mood = input.mood;
  }

  batch.set(txRef, payload);
  batch.set(
    summaryRef,
    {
      totalSpent: increment(input.type === 'expense' ? amount : 0),
      totalIncome: increment(input.type === 'income' ? amount : 0),
      byCategory: input.type === 'expense' ? { [input.categoryId]: increment(amount) } : {},
    },
    { merge: true }
  );

  const merchantKey = normalizeMerchantKey(input.merchant);
  if (merchantKey.length > 0) {
    const memoryRef = doc(firestore, 'users', uid, 'merchantMemory', merchantKey);
    batch.set(memoryRef, { categoryId: input.categoryId }, { merge: true });
  }

  void batch.commit().catch(() => undefined);
  return txRef.id;
}

/**
 * Deletes a transaction and atomically reverses its contribution to summaries/{YYYY-MM}.
 */
export function deleteTransaction(existing: ExpenseTransaction): void {
  const { firestore } = requireFirebaseServices();
  const uid = useAuthStore.getState().user?.uid;
  if (!uid) {
    return;
  }

  const month = getMonthKey(existing.date.toDate());
  const batch = writeBatch(firestore);
  const txRef = doc(firestore, 'users', uid, 'transactions', existing.id);
  const summaryRef = doc(firestore, 'users', uid, 'summaries', month);

  batch.delete(txRef);
  batch.set(
    summaryRef,
    {
      totalSpent: increment(existing.type === 'expense' ? -existing.amount : 0),
      totalIncome: increment(existing.type === 'income' ? -existing.amount : 0),
      byCategory:
        existing.type === 'expense' ? { [existing.categoryId]: increment(-existing.amount) } : {},
    },
    { merge: true }
  );

  void batch.commit().catch(() => undefined);
}
