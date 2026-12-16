import {
  collection,
  doc,
  increment,
  serverTimestamp,
  Timestamp,
  writeBatch,
} from '@react-native-firebase/firestore';

import { useAuthStore } from '@/features/auth/authStore';
import { requireFirebaseServices } from '@/lib/firebase';
import { getMonthKey } from '@/lib/utils/date';

const SAMPLE_EXPENSES = [
  { categoryId: 'food', merchant: 'Blue Tokai Coffee', note: 'Iced latte & croissant', min: 180, max: 480 },
  { categoryId: 'food', merchant: 'Swiggy Dinner', note: 'Butter chicken bowl', min: 240, max: 650 },
  { categoryId: 'transport', merchant: 'Uber Auto', note: 'Office commute', min: 80, max: 320 },
  { categoryId: 'groceries', merchant: 'Blinkit', note: 'Fruits, milk, oats', min: 220, max: 950 },
  { categoryId: 'shopping', merchant: 'Uniqlo', note: 'Everyday tee', min: 790, max: 1990 },
  { categoryId: 'bills', merchant: 'Airtel Fiber', note: 'Monthly broadband', min: 799, max: 1199 },
  { categoryId: 'entertainment', merchant: 'PVR IMAX', note: 'Weekend movie', min: 350, max: 900 },
  { categoryId: 'health', merchant: 'Apollo Pharmacy', note: 'Vitamins & essentials', min: 150, max: 600 },
] as const;

/**
 * Dev-only stress seeder that generates 1,000 realistic transactions in Firestore batches
 * and updates summaries/{YYYY-MM} atomically so Home totals stay accurate.
 */
export async function seedStressTransactions(totalCount = 1000): Promise<void> {
  const { firestore } = requireFirebaseServices();
  const uid = useAuthStore.getState().user?.uid;
  if (!uid) {
    throw new Error('Sign in before seeding stress transactions.');
  }

  const now = new Date();
  const currentDay = now.getDate();
  const txCol = collection(firestore, 'users', uid, 'transactions');

  const CHUNK_SIZE = 250;
  for (let offset = 0; offset < totalCount; offset += CHUNK_SIZE) {
    const batch = writeBatch(firestore);
    const endIdx = Math.min(offset + CHUNK_SIZE, totalCount);
    const monthTotals = new Map<string, { spent: number; byCategory: Record<string, number> }>();

    for (let i = offset; i < endIdx; i += 1) {
      const sample = SAMPLE_EXPENSES[i % SAMPLE_EXPENSES.length]!;
      const majorAmount =
        sample.min + ((i * 37) % Math.max(1, sample.max - sample.min));
      const amountMinor = majorAmount * 100;

      // Spread mostly across the current month days so Home & Activity immediately exercise 1,000 rows
      const dayOfMonth = Math.max(1, ((i % currentDay) + 1));
      const txDate = new Date(
        now.getFullYear(),
        now.getMonth(),
        dayOfMonth,
        9 + (i % 12),
        (i * 7) % 60
      );
      const monthKey = getMonthKey(txDate);

      const txRef = doc(txCol);
      batch.set(txRef, {
        amount: amountMinor,
        type: 'expense',
        categoryId: sample.categoryId,
        merchant: sample.merchant,
        note: `${sample.note} #${i + 1}`,
        date: Timestamp.fromDate(txDate),
        source: 'manual',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const entry = monthTotals.get(monthKey) ?? { spent: 0, byCategory: {} };
      entry.spent += amountMinor;
      entry.byCategory[sample.categoryId] = (entry.byCategory[sample.categoryId] ?? 0) + amountMinor;
      monthTotals.set(monthKey, entry);
    }

    for (const [monthKey, totals] of monthTotals.entries()) {
      const byCategoryIncrements: Record<string, ReturnType<typeof increment>> = {};
      for (const [catId, catTotal] of Object.entries(totals.byCategory)) {
        byCategoryIncrements[catId] = increment(catTotal);
      }
      batch.set(
        doc(firestore, 'users', uid, 'summaries', monthKey),
        {
          totalSpent: increment(totals.spent),
          totalIncome: increment(0),
          byCategory: byCategoryIncrements,
        },
        { merge: true }
      );
    }

    await batch.commit();
  }
}
