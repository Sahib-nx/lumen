import { useEffect, useState } from 'react';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  setDoc,
  where,
  writeBatch,
} from '@react-native-firebase/firestore';

import { useAuthStore } from '@/features/auth/authStore';
import { cacheMonthlyBudgetMinor } from '@/features/profile/api';
import { getFirebaseServices, requireFirebaseServices } from '@/lib/firebase';
import {
  commitBatchWithStatus,
  type FirestoreWriteStatus,
} from '@/lib/firebase/writeStatus';
import type { Budget } from '@/types/finance';

export interface UseBudgetsResult {
  budgets: Budget[];
  loading: boolean;
  hasPendingWrites: boolean;
  error: string | null;
}

export function useBudgets(month: string): UseBudgetsResult {
  const uid = useAuthStore((state) => state.user?.uid);
  const [budgets, setBudgets] = useState<Budget[]>([]);
  const [loading, setLoading] = useState(true);
  const [hasPendingWrites, setHasPendingWrites] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const services = getFirebaseServices();
    if (!uid || !services) {
      return undefined;
    }

    const q = query(
      collection(services.firestore, 'users', uid, 'budgets'),
      where('month', '==', month),
      limit(30)
    );

    const unsubscribe = onSnapshot(
      q,
      { includeMetadataChanges: true },
      (snapshot) => {
        setHasPendingWrites(snapshot.metadata.hasPendingWrites);
        const items: Budget[] = snapshot.docs.map((docSnap) => {
          const data = docSnap.data() as Partial<Budget>;
          return {
            id: docSnap.id,
            categoryId: typeof data.categoryId === 'string' ? data.categoryId : 'overall',
            month: typeof data.month === 'string' ? data.month : month,
            limit: typeof data.limit === 'number' ? data.limit : 0,
            hasPendingWrites: docSnap.metadata.hasPendingWrites,
          };
        });
        setBudgets(items);
        setLoading(false);
        setError(null);
      },
      (err) => {
        setError(err.message);
        setLoading(false);
      }
    );

    return unsubscribe;
  }, [month, uid]);

  if (!uid) {
    return { budgets: [], loading: false, hasPendingWrites: false, error: null };
  }

  return { budgets, loading, hasPendingWrites, error };
}

export function setCategoryBudget(month: string, categoryId: string, limitMinor: number): void {
  const { firestore } = requireFirebaseServices();
  const uid = useAuthStore.getState().user?.uid;
  if (!uid || limitMinor <= 0) {
    return;
  }

  const roundedLimit = Math.round(limitMinor);
  const budgetRef = doc(firestore, 'users', uid, 'budgets', `${month}_${categoryId}`);
  void setDoc(
    budgetRef,
    {
      categoryId,
      month,
      limit: roundedLimit,
    },
    { merge: true }
  ).catch(() => undefined);

  if (categoryId === 'overall') {
    cacheMonthlyBudgetMinor(uid, roundedLimit);
    void setDoc(
      doc(firestore, 'users', uid),
      { monthlyBudgetLimit: roundedLimit },
      { merge: true }
    ).catch(() => undefined);
  }
}

export async function setCategoryBudgetAsync(
  month: string,
  categoryId: string,
  limitMinor: number
): Promise<FirestoreWriteStatus> {
  const { firestore } = requireFirebaseServices();
  const uid = useAuthStore.getState().user?.uid;
  if (!uid) {
    throw new Error('You must be signed in to update a budget.');
  }
  const roundedLimit = Math.round(limitMinor);
  if (!Number.isFinite(roundedLimit) || roundedLimit <= 0) {
    throw new Error('Budget limit must be greater than zero.');
  }

  const batch = writeBatch(firestore);
  batch.set(
    doc(firestore, 'users', uid, 'budgets', `${month}_${categoryId}`),
    { categoryId, month, limit: roundedLimit },
    { merge: true }
  );
  if (categoryId === 'overall') {
    batch.set(
      doc(firestore, 'users', uid),
      { monthlyBudgetLimit: roundedLimit },
      { merge: true }
    );
  }

  const status = await commitBatchWithStatus(batch);
  if (categoryId === 'overall') {
    cacheMonthlyBudgetMinor(uid, roundedLimit);
  }
  return status;
}
