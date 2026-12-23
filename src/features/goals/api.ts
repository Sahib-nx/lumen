import { useEffect, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  increment,
  limit,
  onSnapshot,
  orderBy,
  query,
  setDoc,
  Timestamp,
} from '@react-native-firebase/firestore';

import { useAuthStore } from '@/features/auth/authStore';
import { getFirebaseServices, requireFirebaseServices } from '@/lib/firebase';
import {
  setDocWithStatus,
  type FirestoreWriteStatus,
} from '@/lib/firebase/writeStatus';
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

    const q = query(
      collection(services.firestore, 'users', uid, 'goals'),
      orderBy('target', 'desc'),
      limit(25)
    );

    const unsubscribe = onSnapshot(
      q,
      { includeMetadataChanges: true },
      (snapshot) => {
        setHasPendingWrites(snapshot.metadata.hasPendingWrites);
        const rows: Goal[] = snapshot.docs.map((docSnap) => {
          const data = docSnap.data() as Partial<Goal>;
          return {
            id: docSnap.id,
            name: typeof data.name === 'string' ? data.name : 'Goal',
            emoji: typeof data.emoji === 'string' && data.emoji.length > 0 ? data.emoji : '🎯',
            target: typeof data.target === 'number' ? data.target : 0,
            saved: typeof data.saved === 'number' ? data.saved : 0,
            deadline: data.deadline instanceof Timestamp ? data.deadline : null,
            hasPendingWrites: docSnap.metadata.hasPendingWrites,
          };
        });
        setGoals(rows);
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

export interface SaveGoalInput {
  id?: string;
  name: string;
  emoji: string;
  targetMinor: number;
  savedMinor?: number;
  deadline?: Date | null;
}

export function saveGoal(input: SaveGoalInput): string {
  const { firestore } = requireFirebaseServices();
  const uid = useAuthStore.getState().user?.uid;
  if (!uid) {
    throw new Error('You must be signed in to manage goals.');
  }

  const trimmedName = input.name.trim().slice(0, 60);
  if (!trimmedName) {
    throw new Error('Goal name is required.');
  }

  const target = Math.round(input.targetMinor);
  if (target <= 0) {
    throw new Error('Goal target must be greater than zero.');
  }

  const saved = Math.max(0, Math.round(input.savedMinor ?? 0));
  const emoji = input.emoji.trim() || '🎯';
  const ref = input.id
    ? doc(firestore, 'users', uid, 'goals', input.id)
    : doc(collection(firestore, 'users', uid, 'goals'));

  void setDoc(
    ref,
    {
      name: trimmedName,
      emoji,
      target,
      saved,
      deadline: input.deadline ? Timestamp.fromDate(input.deadline) : null,
    },
    { merge: true }
  ).catch(() => undefined);

  return ref.id;
}

export function addGoalContribution(goal: Goal, addMinor: number): void {
  const { firestore } = requireFirebaseServices();
  const uid = useAuthStore.getState().user?.uid;
  const amount = Math.round(addMinor);
  if (!uid || amount <= 0) {
    return;
  }

  const ref = doc(firestore, 'users', uid, 'goals', goal.id);
  void setDoc(
    ref,
    {
      name: goal.name,
      emoji: goal.emoji,
      target: goal.target,
      saved: increment(amount),
      deadline: goal.deadline,
    },
    { merge: true }
  ).catch(() => undefined);
}

export function deleteGoal(goalId: string): void {
  const { firestore } = requireFirebaseServices();
  const uid = useAuthStore.getState().user?.uid;
  if (!uid) {
    return;
  }
  void deleteDoc(doc(firestore, 'users', uid, 'goals', goalId)).catch(() => undefined);
}

export async function saveGoalAsync(
  input: SaveGoalInput
): Promise<{ goalId: string; status: FirestoreWriteStatus }> {
  const { firestore } = requireFirebaseServices();
  const uid = useAuthStore.getState().user?.uid;
  if (!uid) {
    throw new Error('You must be signed in to manage goals.');
  }
  const trimmedName = input.name.trim().slice(0, 60);
  if (!trimmedName) {
    throw new Error('Goal name is required.');
  }
  const target = Math.round(input.targetMinor);
  if (target <= 0) {
    throw new Error('Goal target must be greater than zero.');
  }
  const saved = Math.max(0, Math.round(input.savedMinor ?? 0));
  const emoji = input.emoji.trim() || '🎯';
  const ref = input.id
    ? doc(firestore, 'users', uid, 'goals', input.id)
    : doc(collection(firestore, 'users', uid, 'goals'));
  const goalId = ref?.id ?? input.id ?? `goal_${Date.now()}`;
  const status = await setDocWithStatus(
    ref,
    {
      name: trimmedName,
      emoji,
      target,
      saved,
      deadline: input.deadline ? Timestamp.fromDate(input.deadline) : null,
    },
    { merge: true }
  );
  return { goalId, status };
}

export async function addGoalContributionAsync(
  goal: Goal,
  addMinor: number
): Promise<FirestoreWriteStatus> {
  const { firestore } = requireFirebaseServices();
  const uid = useAuthStore.getState().user?.uid;
  if (!uid) {
    throw new Error('You must be signed in to contribute to a goal.');
  }
  const amount = Math.round(addMinor);
  if (amount <= 0) {
    throw new Error('Contribution amount must be greater than zero.');
  }
  const ref = doc(firestore, 'users', uid, 'goals', goal.id);
  return setDocWithStatus(
    ref,
    {
      name: goal.name,
      emoji: goal.emoji,
      target: goal.target,
      saved: increment(amount),
      deadline: goal.deadline,
    },
    { merge: true }
  );
}
