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
  { id: 'food', name: 'Food & Dining', emoji: '🍔', color: '#0F5C55' },
  { id: 'transport', name: 'Transport', emoji: '🚕', color: '#3A7D76' },
  { id: 'shopping', name: 'Shopping', emoji: '🛍️', color: '#5E706D' },
  { id: 'bills', name: 'Bills & Utilities', emoji: '⚡', color: '#2F6F68' },
  { id: 'groceries', name: 'Groceries', emoji: '🛒', color: '#1F7A6F' },
  { id: 'entertainment', name: 'Entertainment', emoji: '🎬', color: '#4B6B68' },
  { id: 'health', name: 'Health', emoji: '💊', color: '#6FC2B5' },
  { id: 'travel', name: 'Travel', emoji: '✈️', color: '#39605C' },
  { id: 'income', name: 'Income', emoji: '💼', color: '#0F5C55' },
  { id: 'other', name: 'Other', emoji: '✨', color: '#5E706D' },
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
