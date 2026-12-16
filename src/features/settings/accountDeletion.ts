import { cancelAllScheduledNotificationsAsync } from 'expo-notifications';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  query,
  writeBatch,
} from '@react-native-firebase/firestore';

import { setCachedOnboardingDone, useAuthStore } from '@/features/auth/authStore';
import { useStreakStore } from '@/features/home/streak';
import { useAppLockStore } from '@/features/security/appLock';
import { removeGeminiApiKey } from '@/lib/ai';
import { requireFirebaseServices } from '@/lib/firebase';
import { disableDailyPulse } from '@/lib/notifications/dailyPulse';
import { appStorage } from '@/lib/storage';

const USER_SUBCOLLECTIONS = [
  'transactions',
  'budgets',
  'goals',
  'categories',
  'summaries',
  'merchantMemory',
] as const;

const BATCH_CHUNK = 250;

async function wipeSubcollection(uid: string, name: string): Promise<void> {
  const { firestore } = requireFirebaseServices();
  for (let round = 0; round < 50; round += 1) {
    const q = query(collection(firestore, 'users', uid, name), limit(BATCH_CHUNK));
    const snap = await getDocs(q);
    if (snap.empty) {
      return;
    }
    const batch = writeBatch(firestore);
    snap.docs.forEach((docSnap) => batch.delete(docSnap.ref));
    await batch.commit();
    if (snap.docs.length < BATCH_CHUNK) {
      return;
    }
  }
}

/**
 * Deletes all Firestore data for the signed-in user, clears local caches/notifications,
 * and removes the Firebase Auth account.
 */
export async function deleteAllUserDataAndAccount(): Promise<void> {
  const { auth, firestore } = requireFirebaseServices();
  const currentUser = auth.currentUser;
  if (!currentUser) {
    throw new Error('No active account session found.');
  }

  const uid = currentUser.uid;
  for (const sub of USER_SUBCOLLECTIONS) {
    await wipeSubcollection(uid, sub);
  }

  await deleteDoc(doc(firestore, 'users', uid)).catch(() => undefined);

  await disableDailyPulse().catch(() => undefined);
  await cancelAllScheduledNotificationsAsync().catch(() => undefined);
  await removeGeminiApiKey().catch(() => undefined);
  useStreakStore.getState().resetStreak();
  useAppLockStore.getState().setEnabled(false);
  setCachedOnboardingDone(uid, false);
  appStorage.remove('lumen.notifications.sub_reminders.v1');
  appStorage.remove('lumen.theme.mode');

  try {
    await currentUser.delete();
  } catch (error: unknown) {
    const msg = error instanceof Error ? error.message : String(error);
    if (msg.includes('requires-recent-login')) {
      throw new Error(
        'Your data was deleted, but deleting the login credential requires a recent sign-in. Sign in again once to remove the login account.'
      );
    }
    throw error;
  }

  useAuthStore.getState().setFromFirebaseUser(null);
}
