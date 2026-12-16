import { useEffect, useState } from 'react';
import {
  doc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  writeBatch,
  type Timestamp,
} from '@react-native-firebase/firestore';

import { useAuthStore } from '@/features/auth/authStore';
import { getFirebaseServices, requireFirebaseServices } from '@/lib/firebase';
import { getMonthKey } from '@/lib/utils/date';
import type { CurrencyCode, UserProfile } from '@/types/finance';

export interface UseProfileResult {
  profile: UserProfile | null;
  loading: boolean;
  hasPendingWrites: boolean;
  error: string | null;
}

export function useProfile(): UseProfileResult {
  const uid = useAuthStore((state) => state.user?.uid);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [hasPendingWrites, setHasPendingWrites] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const services = getFirebaseServices();
    if (!uid || !services) {
      return undefined;
    }

    const userRef = doc(services.firestore, 'users', uid);
    const unsubscribe = onSnapshot(
      userRef,
      { includeMetadataChanges: true },
      (snapshot) => {
        setHasPendingWrites(snapshot.metadata.hasPendingWrites);
        if (snapshot.exists()) {
          const data = snapshot.data() as Partial<UserProfile>;
          const nextProfile: UserProfile = {
            name: typeof data.name === 'string' ? data.name : 'Friend',
            currency: (data.currency as CurrencyCode | undefined) ?? 'INR',
            monthlyIncome: typeof data.monthlyIncome === 'number' ? data.monthlyIncome : 0,
            onboardingDone: data.onboardingDone === true,
            createdAt: (data.createdAt as Timestamp | null | undefined) ?? null,
          };
          setProfile(nextProfile);
          if (nextProfile.onboardingDone) {
            useAuthStore.getState().setOnboardingDone(uid, true);
          }
        } else {
          setProfile(null);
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
  }, [uid]);

  if (!uid) {
    return { profile: null, loading: false, hasPendingWrites: false, error: null };
  }

  return { profile, loading, hasPendingWrites, error };
}

export interface OnboardingInput {
  name: string;
  currency: CurrencyCode;
  monthlyIncome: number;
  monthlyBudgetLimit: number;
}

/**
 * Persists onboarding profile and initial monthly overall budget to Firestore local cache immediately.
 */
export async function saveOnboardingProfile(input: OnboardingInput): Promise<void> {
  const { firestore } = requireFirebaseServices();
  const uid = useAuthStore.getState().user?.uid;
  if (!uid) {
    throw new Error('You must be signed in to save onboarding.');
  }

  const month = getMonthKey();
  const batch = writeBatch(firestore);
  const userRef = doc(firestore, 'users', uid);

  batch.set(
    userRef,
    {
      name: input.name.trim() || 'Friend',
      currency: input.currency,
      monthlyIncome: Math.max(0, Math.round(input.monthlyIncome)),
      onboardingDone: true,
      createdAt: serverTimestamp(),
    },
    { merge: true }
  );

  if (input.monthlyBudgetLimit > 0) {
    const budgetRef = doc(firestore, 'users', uid, 'budgets', `${month}_overall`);
    batch.set(
      budgetRef,
      {
        categoryId: 'overall',
        month,
        limit: Math.round(input.monthlyBudgetLimit),
      },
      { merge: true }
    );
  }

  useAuthStore.getState().setOnboardingDone(uid, true);
  void batch.commit().catch(() => {
    // Queued in Firestore offline cache until network returns
  });
}

export async function updateUserCurrency(currency: CurrencyCode): Promise<void> {
  const { firestore } = requireFirebaseServices();
  const uid = useAuthStore.getState().user?.uid;
  if (!uid) {
    return;
  }
  const userRef = doc(firestore, 'users', uid);
  void setDoc(userRef, { currency }, { merge: true }).catch(() => undefined);
}
