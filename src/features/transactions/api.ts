import { useCallback, useEffect, useRef, useState } from 'react';
import {
  collection,
  doc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  startAfter,
  Timestamp,
  where,
  type QueryDocumentSnapshot,
} from '@react-native-firebase/firestore';

import { useAuthStore } from '@/features/auth/authStore';
import { getFirebaseServices } from '@/lib/firebase';
import { getMonthBounds } from '@/lib/utils/date';
import type { ExpenseTransaction, MonthlySummary } from '@/types/finance';
import { mapTransactionDoc } from './mutations';

export { addTransaction, deleteTransaction } from './mutations';

export interface UseTransactionsResult {
  transactions: ExpenseTransaction[];
  loading: boolean;
  loadingMore: boolean;
  hasMore: boolean;
  hasPendingWrites: boolean;
  error: string | null;
  loadMore: () => Promise<void>;
}

export function useTransactions(month: string, pageSize = 25): UseTransactionsResult {
  const uid = useAuthStore((state) => state.user?.uid);
  const [liveItems, setLiveItems] = useState<ExpenseTransaction[]>([]);
  const [extraState, setExtraState] = useState<{ month: string; items: ExpenseTransaction[] }>({
    month,
    items: [],
  });
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [hasPendingWrites, setHasPendingWrites] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cursorRef = useRef<QueryDocumentSnapshot | null>(null);

  useEffect(() => {
    const services = getFirebaseServices();
    if (!uid || !services) {
      return undefined;
    }

    const { start, end } = getMonthBounds(month);
    const colRef = collection(services.firestore, 'users', uid, 'transactions');
    const q = query(
      colRef,
      where('date', '>=', Timestamp.fromDate(start)),
      where('date', '<', Timestamp.fromDate(end)),
      orderBy('date', 'desc'),
      limit(pageSize)
    );

    const unsubscribe = onSnapshot(
      q,
      { includeMetadataChanges: true },
      (snapshot) => {
        setHasPendingWrites(snapshot.metadata.hasPendingWrites);
        setLiveItems(snapshot.docs.map(mapTransactionDoc));
        cursorRef.current = snapshot.docs[snapshot.docs.length - 1] ?? null;
        setHasMore(snapshot.docs.length >= pageSize);
        setLoading(false);
        setError(null);
      },
      (err) => {
        setError(err.message);
        setLoading(false);
      }
    );

    return unsubscribe;
  }, [month, pageSize, uid]);

  const loadMore = useCallback(async () => {
    const services = getFirebaseServices();
    if (!uid || !services || !cursorRef.current || loadingMore || !hasMore) {
      return;
    }

    setLoadingMore(true);
    try {
      const { start, end } = getMonthBounds(month);
      const colRef = collection(services.firestore, 'users', uid, 'transactions');
      const nextQuery = query(
        colRef,
        where('date', '>=', Timestamp.fromDate(start)),
        where('date', '<', Timestamp.fromDate(end)),
        orderBy('date', 'desc'),
        startAfter(cursorRef.current),
        limit(pageSize)
      );
      const snapshot = await getDocs(nextQuery);
      const nextItems = snapshot.docs.map(mapTransactionDoc);
      cursorRef.current = snapshot.docs[snapshot.docs.length - 1] ?? cursorRef.current;
      setHasMore(snapshot.docs.length >= pageSize);
      setExtraState((prev) => ({
        month,
        items: prev.month === month ? [...prev.items, ...nextItems] : nextItems,
      }));
    } finally {
      setLoadingMore(false);
    }
  }, [hasMore, loadingMore, month, pageSize, uid]);

  if (!uid) {
    return {
      transactions: [],
      loading: false,
      loadingMore: false,
      hasMore: false,
      hasPendingWrites: false,
      error: null,
      loadMore,
    };
  }

  const activeExtra = extraState.month === month ? extraState.items : [];
  const transactions = activeExtra.length > 0 ? [...liveItems, ...activeExtra] : liveItems;

  return { transactions, loading, loadingMore, hasMore, hasPendingWrites, error, loadMore };
}

export interface UseSummaryResult {
  summary: MonthlySummary;
  loading: boolean;
  hasPendingWrites: boolean;
  error: string | null;
}

export function useSummary(month: string): UseSummaryResult {
  const uid = useAuthStore((state) => state.user?.uid);
  const [summary, setSummary] = useState<MonthlySummary>({
    id: month,
    totalSpent: 0,
    totalIncome: 0,
    byCategory: {},
    hasPendingWrites: false,
  });
  const [loading, setLoading] = useState(true);
  const [hasPendingWrites, setHasPendingWrites] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const services = getFirebaseServices();
    if (!uid || !services) {
      return undefined;
    }

    const summaryRef = doc(services.firestore, 'users', uid, 'summaries', month);
    const unsubscribe = onSnapshot(
      summaryRef,
      { includeMetadataChanges: true },
      (snapshot) => {
        setHasPendingWrites(snapshot.metadata.hasPendingWrites);
        if (snapshot.exists()) {
          const data = snapshot.data() as Partial<MonthlySummary>;
          setSummary({
            id: snapshot.id,
            totalSpent: typeof data.totalSpent === 'number' ? data.totalSpent : 0,
            totalIncome: typeof data.totalIncome === 'number' ? data.totalIncome : 0,
            byCategory: data.byCategory && typeof data.byCategory === 'object' ? data.byCategory : {},
            hasPendingWrites: snapshot.metadata.hasPendingWrites,
          });
        } else {
          setSummary({
            id: month,
            totalSpent: 0,
            totalIncome: 0,
            byCategory: {},
            hasPendingWrites: false,
          });
        }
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
    return {
      summary: { id: month, totalSpent: 0, totalIncome: 0, byCategory: {}, hasPendingWrites: false },
      loading: false,
      hasPendingWrites: false,
      error: null,
    };
  }

  return { summary, loading, hasPendingWrites, error };
}
