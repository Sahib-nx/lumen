import {
  collection,
  getDocs,
  limit,
  query,
  Timestamp,
  where,
} from '@react-native-firebase/firestore';

import { useAuthStore } from '@/features/auth/authStore';
import { mapTransactionDoc } from '@/features/transactions/mutations';
import { getFirebaseServices } from '@/lib/firebase';
import { normalizeMerchantKey } from '@/lib/utils/date';
import type { ExpenseTransaction } from '@/types/finance';

export const DUPLICATE_WINDOW_MS = 10 * 60 * 1000;

export interface DuplicateCheckTarget {
  amountMinor: number;
  payee: string;
  date: Date;
  upiRef?: string;
}

export interface DuplicateCheckMatch {
  reason: 'upiRef' | 'amountAndPayee';
  existingTx: ExpenseTransaction;
}

export function findMatchingDuplicate(
  candidates: readonly ExpenseTransaction[],
  target: DuplicateCheckTarget
): DuplicateCheckMatch | null {
  const cleanRef = target.upiRef?.trim().toLowerCase() ?? '';
  if (cleanRef.length > 0) {
    const refMatch = candidates.find(
      (tx) => tx.upiRef && tx.upiRef.trim().toLowerCase() === cleanRef
    );
    if (refMatch) {
      return { reason: 'upiRef', existingTx: refMatch };
    }
  }

  const targetPayeeKey = normalizeMerchantKey(target.payee);
  if (!targetPayeeKey || target.amountMinor <= 0) {
    return null;
  }
  const targetMs = target.date.getTime();

  const windowMatch = candidates.find((tx) => {
    if (tx.amount !== target.amountMinor) {
      return false;
    }
    const txPayeeKey = normalizeMerchantKey(tx.merchant);
    if (!txPayeeKey || txPayeeKey !== targetPayeeKey) {
      return false;
    }
    const diffMs = Math.abs(tx.date.toDate().getTime() - targetMs);
    return diffMs <= DUPLICATE_WINDOW_MS;
  });

  return windowMatch ? { reason: 'amountAndPayee', existingTx: windowMatch } : null;
}

/**
 * Checks Firestore (and local offline cache) for an existing transaction with the same upiRef
 * or the same amount + payee within +/- 10 minutes.
 */
export async function checkPotentialDuplicatePayment(
  target: DuplicateCheckTarget
): Promise<DuplicateCheckMatch | null> {
  const uid = useAuthStore.getState().user?.uid;
  const services = getFirebaseServices();
  if (!uid || !services) {
    return null;
  }

  const txCol = collection(services.firestore, 'users', uid, 'transactions');
  const candidates: ExpenseTransaction[] = [];
  const cleanRef = target.upiRef?.trim() ?? '';

  if (cleanRef.length > 0) {
    const refSnap = await getDocs(
      query(txCol, where('upiRef', '==', cleanRef), limit(2))
    ).catch(() => null);
    refSnap?.docs.forEach((docSnap) => candidates.push(mapTransactionDoc(docSnap)));
  }

  const startBound = new Date(target.date.getTime() - DUPLICATE_WINDOW_MS);
  const endBound = new Date(target.date.getTime() + DUPLICATE_WINDOW_MS);
  const windowSnap = await getDocs(
    query(
      txCol,
      where('date', '>=', Timestamp.fromDate(startBound)),
      where('date', '<=', Timestamp.fromDate(endBound)),
      limit(25)
    )
  ).catch(() => null);
  windowSnap?.docs.forEach((docSnap) => candidates.push(mapTransactionDoc(docSnap)));

  return findMatchingDuplicate(candidates, target);
}
