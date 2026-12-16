import { useEffect, useState } from 'react';
import { collection, limit, onSnapshot, query, type Timestamp } from '@react-native-firebase/firestore';

import { useAuthStore } from '@/features/auth/authStore';
import { getFirebaseServices } from '@/lib/firebase';
import type { Goal } from '@/types/finance';

export interface UseGoalsResult {
  goals: Goal[];
  loading: boolean;
  hasPendingWrites: boolean;
  error: string | null;
}

export function useGoals(): UseGoalsResult {
  const uid = useAuthStore((state) => state.user?.uid);
  const [goals, setGoals] = useState<Goal[]>([]);
  const [loading, setLoading] = useState(true);
  const [hasPendingWrites, setHasPendingWrites] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const services = getFirebaseServices();
    if (!uid || !services) {
      return undefined;
    }

    const q = query(collection(services.firestore, 'users', uid, 'goals'), limit(20));
    const unsubscribe = onSnapshot(
      q,
      { includeMetadataChanges: true },
      (snapshot) => {
        setHasPendingWrites(snapshot.metadata.hasPendingWrites);
        const items: Goal[] = snapshot.docs.map((docSnap) => {
          const data = docSnap.data() as Partial<Goal>;
          return {
            id: docSnap.id,
            name: typeof data.name === 'string' ? data.name : 'Goal',
            emoji: typeof data.emoji === 'string' ? data.emoji : '🎯',
            target: typeof data.target === 'number' ? data.target : 0,
            saved: typeof data.saved === 'number' ? data.saved : 0,
            deadline: (data.deadline as Timestamp | null | undefined) ?? null,
            hasPendingWrites: docSnap.metadata.hasPendingWrites,
          };
        });
        setGoals(items);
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
    return { goals: [], loading: false, hasPendingWrites: false, error: null };
  }

  return { goals, loading, hasPendingWrites, error };
}
