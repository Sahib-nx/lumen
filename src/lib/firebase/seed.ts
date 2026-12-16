import {
  collection,
  doc,
  getDoc,
  serverTimestamp,
  writeBatch,
  type Firestore,
} from '@react-native-firebase/firestore';

import type { CurrencyCode } from '@/types/finance';

export interface DefaultCategorySeed {
  id: string;
  name: string;
  emoji: string;
  color: string;
}

export const DEFAULT_CATEGORIES: readonly DefaultCategorySeed[] = [
  { id: 'food', name: 'Food & Dining', emoji: '🍔', color: '#FBBF24' },
  { id: 'transport', name: 'Transport', emoji: '🚕', color: '#22D3EE' },
  { id: 'shopping', name: 'Shopping', emoji: '🛍️', color: '#F472B6' },
  { id: 'bills', name: 'Bills & Utilities', emoji: '⚡', color: '#7C5CFF' },
  { id: 'groceries', name: 'Groceries', emoji: '🛒', color: '#34D399' },
  { id: 'entertainment', name: 'Entertainment', emoji: '🎬', color: '#A78BFA' },
  { id: 'health', name: 'Health', emoji: '💊', color: '#FB7185' },
  { id: 'travel', name: 'Travel', emoji: '✈️', color: '#38BDF8' },
  { id: 'income', name: 'Income', emoji: '💼', color: '#34D399' },
  { id: 'other', name: 'Other', emoji: '✨', color: '#94A3B8' },
];

/**
 * Seeds the user profile document (if new) and default categories on first sign-in.
 * Writes through Firestore's offline cache without blocking on server confirmation.
 */
export async function ensureUserSeeded(
  firestore: Firestore,
  uid: string,
  displayName: string,
  defaultCurrency: CurrencyCode = 'INR'
): Promise<void> {
  const userRef = doc(firestore, 'users', uid);
  const categoriesCol = collection(firestore, 'users', uid, 'categories');

  let userExists = false;
  try {
    const snap = await getDoc(userRef);
    userExists = snap.exists();
  } catch {
    userExists = false;
  }

  if (userExists) {
    return;
  }

  const batch = writeBatch(firestore);
  batch.set(
    userRef,
    {
      name: displayName.trim() || 'Friend',
      currency: defaultCurrency,
      monthlyIncome: 0,
      onboardingDone: false,
      createdAt: serverTimestamp(),
    },
    { merge: true }
  );

  for (const cat of DEFAULT_CATEGORIES) {
    const catRef = doc(categoriesCol, cat.id);
    batch.set(
      catRef,
      {
        name: cat.name,
        emoji: cat.emoji,
        color: cat.color,
        isDefault: true,
      },
      { merge: true }
    );
  }

  void batch.commit().catch(() => {
    // Offline writes stay queued in Firestore persistence cache
  });
}
