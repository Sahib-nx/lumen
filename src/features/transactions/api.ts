import { useCallback, useEffect, useRef, useState } from 'react';
import {
  collection,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  startAfter,
  Timestamp,
  where,
  type QueryConstraint,
  type QueryDocumentSnapshot,
} from '@react-native-firebase/firestore';

import { useAuthStore } from '@/features/auth/authStore';
import { getFirebaseServices } from '@/lib/firebase';
import { getMonthBounds } from '@/lib/utils/date';
import type { ExpenseTransaction, TransactionType } from '@/types/finance';
import { mapTransactionDoc } from './mutations';

export {
  addTransaction,
  clearTransactionRequestDedupeCache,
  deleteTransaction,
  mapTransactionDoc,
  restoreTransaction,
  updateTransaction,
  type TransactionMutationResult,
  type TransactionWriteStatus,
} from './mutations';
export {
  clearAiCommandDedupeCache,
  commitExtractedTransactions,
  executeAiDeleteCommand,
  executeAiEditCommand,
  formatTransactionConfirmation,
  isoDateToNoonLocalDate,
  resolveCategoryForTransaction,
  type AiDeleteCommandSpec,
  type AiEditCommandSpec,
  type AiMutationExecutionResult,
  type CommitExtractedTransactionsParams,
  type CommitExtractedTransactionsResult,
} from './transactionActions';
export { useSummary, type UseSummaryResult } from './useSummary';

export interface TransactionFilterOptions {
  month: string;
  categoryId?: string;
  type?: TransactionType | 'all';
  startDate?: Date;
  endDate?: Date;
  pageSize?: number;
}

export interface UseTransactionsResult {
  transactions: ExpenseTransaction[];
  loading: boolean;
  loadingMore: boolean;
  hasMore: boolean;
  hasPendingWrites: boolean;
  error: string | null;
  loadMore: () => Promise<void>;
}

function buildTransactionConstraints(
  options: TransactionFilterOptions,
  afterDoc?: QueryDocumentSnapshot | null
): QueryConstraint[] {
  const { start, end } = getMonthBounds(options.month);
  const startBound = options.startDate ?? start;
  const endBound = options.endDate ?? end;
  const pageSize = options.pageSize ?? 25;

  const constraints: QueryConstraint[] = [];
  if (options.categoryId) {
    constraints.push(where('categoryId', '==', options.categoryId));
  }
  if (options.type && options.type !== 'all') {
    constraints.push(where('type', '==', options.type));
  }
  constraints.push(where('date', '>=', Timestamp.fromDate(startBound)));
  constraints.push(where('date', '<', Timestamp.fromDate(endBound)));
  constraints.push(orderBy('date', 'desc'));
  if (afterDoc) {
    constraints.push(startAfter(afterDoc));
  }
  constraints.push(limit(pageSize));
  return constraints;
}

export function useTransactions(
  monthOrOptions: string | TransactionFilterOptions,
  legacyPageSize = 25
): UseTransactionsResult {
  const options: TransactionFilterOptions =
    typeof monthOrOptions === 'string'
      ? { month: monthOrOptions, pageSize: legacyPageSize }
      : monthOrOptions;

  const pageSize = options.pageSize ?? 25;
  const filterKey = `${options.month}|${options.categoryId ?? ''}|${options.type ?? 'all'}|${
    options.startDate?.getTime() ?? ''
  }|${options.endDate?.getTime() ?? ''}`;

  const uid = useAuthStore((state) => state.user?.uid);
  const [liveItems, setLiveItems] = useState<ExpenseTransaction[]>([]);
  const [extraState, setExtraState] = useState<{ key: string; items: ExpenseTransaction[] }>({
    key: filterKey,
    items: [],
  });
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [hasPendingWrites, setHasPendingWrites] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const cursorRef = useRef<QueryDocumentSnapshot | null>(null);

  const startMs = options.startDate?.getTime();
  const endMs = options.endDate?.getTime();

  useEffect(() => {
    const services = getFirebaseServices();
    if (!uid || !services) {
      return undefined;
    }

    const colRef = collection(services.firestore, 'users', uid, 'transactions');
    const q = query(
      colRef,
      ...buildTransactionConstraints({
        month: options.month,
        categoryId: options.categoryId,
        type: options.type,
        startDate: startMs !== undefined ? new Date(startMs) : undefined,
        endDate: endMs !== undefined ? new Date(endMs) : undefined,
        pageSize,
      })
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
  }, [endMs, options.categoryId, options.month, options.type, pageSize, startMs, uid]);

  const loadMore = useCallback(async () => {
    const services = getFirebaseServices();
    if (!uid || !services || !cursorRef.current || loadingMore || !hasMore) {
      return;
    }

    setLoadingMore(true);
    try {
      const colRef = collection(services.firestore, 'users', uid, 'transactions');
      const nextQuery = query(
        colRef,
        ...buildTransactionConstraints(
          {
            month: options.month,
            categoryId: options.categoryId,
            type: options.type,
            startDate: startMs !== undefined ? new Date(startMs) : undefined,
            endDate: endMs !== undefined ? new Date(endMs) : undefined,
            pageSize,
          },
          cursorRef.current
        )
      );
      const snapshot = await getDocs(nextQuery);
      const nextItems = snapshot.docs.map(mapTransactionDoc);
      cursorRef.current = snapshot.docs[snapshot.docs.length - 1] ?? cursorRef.current;
      setHasMore(snapshot.docs.length >= pageSize);
      setExtraState((prev) => ({
        key: filterKey,
        items: prev.key === filterKey ? [...prev.items, ...nextItems] : nextItems,
      }));
    } finally {
      setLoadingMore(false);
    }
  }, [
    endMs,
    filterKey,
    hasMore,
    loadingMore,
    options.categoryId,
    options.month,
    options.type,
    pageSize,
    startMs,
    uid,
  ]);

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

  const activeExtra = extraState.key === filterKey ? extraState.items : [];
  const transactions = activeExtra.length > 0 ? [...liveItems, ...activeExtra] : liveItems;

  return { transactions, loading, loadingMore, hasMore, hasPendingWrites, error, loadMore };
}

export interface UseTransactionsInRangeResult {
  transactions: ExpenseTransaction[];
  loading: boolean;
  hasPendingWrites: boolean;
  error: string | null;
}

/**
 * Subscribes in real time (and offline cache) to all transactions in [startDate, endDate).
 */
export function useTransactionsInRange(
  startDate: Date,
  endDate: Date
): UseTransactionsInRangeResult {
  const uid = useAuthStore((state) => state.user?.uid);
  const [transactions, setTransactions] = useState<ExpenseTransaction[]>([]);
  const [loading, setLoading] = useState(true);
  const [hasPendingWrites, setHasPendingWrites] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const startMs = startDate.getTime();
  const endMs = endDate.getTime();

  useEffect(() => {
    const services = getFirebaseServices();
    if (!uid || !services) {
      return undefined;
    }

    const colRef = collection(services.firestore, 'users', uid, 'transactions');
    const q = query(
      colRef,
      where('date', '>=', Timestamp.fromDate(new Date(startMs))),
      where('date', '<', Timestamp.fromDate(new Date(endMs))),
      orderBy('date', 'desc')
    );

    const unsubscribe = onSnapshot(
      q,
      { includeMetadataChanges: true },
      (snapshot) => {
        setHasPendingWrites(snapshot.metadata.hasPendingWrites);
        setTransactions(snapshot.docs.map(mapTransactionDoc));
        setLoading(false);
        setError(null);
      },
      (err) => {
        setError(err.message);
        setLoading(false);
      }
    );

    return unsubscribe;
  }, [endMs, startMs, uid]);

  if (!uid) {
    return { transactions: [], loading: false, hasPendingWrites: false, error: null };
  }

  return { transactions, loading, hasPendingWrites, error };
}
