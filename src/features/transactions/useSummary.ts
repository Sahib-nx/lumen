import { useEffect, useState } from 'react';
import { doc, onSnapshot } from '@react-native-firebase/firestore';

import { useAuthStore } from '@/features/auth/authStore';
import { getFirebaseServices } from '@/lib/firebase';
import type { MonthlySummary } from '@/types/finance';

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
            byCategory:
              data.byCategory && typeof data.byCategory === 'object' ? data.byCategory : {},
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
