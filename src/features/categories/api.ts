import { useEffect, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  query,
  setDoc,
  writeBatch,
} from '@react-native-firebase/firestore';

import { useAuthStore } from '@/features/auth/authStore';
import { getFirebaseServices, requireFirebaseServices } from '@/lib/firebase';
import type { Category } from '@/types/finance';

export interface UseCategoriesResult {
  categories: Category[];
  loading: boolean;
  error: string | null;
}

export function useCategories(): UseCategoriesResult {
  const uid = useAuthStore((state) => state.user?.uid);
  const [categories, setCategories] = useState<Category[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const services = getFirebaseServices();
    if (!uid || !services) {
      return undefined;
    }

    const q = query(collection(services.firestore, 'users', uid, 'categories'), limit(50));
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const items: Category[] = snapshot.docs.map((docSnap) => {
          const data = docSnap.data() as Partial<Category>;
          return {
            id: docSnap.id,
            name: typeof data.name === 'string' ? data.name : docSnap.id,
            emoji: typeof data.emoji === 'string' ? data.emoji : '✨',
            color: typeof data.color === 'string' ? data.color : '#7C5CFF',
            isDefault: data.isDefault === true,
            sortOrder: typeof data.sortOrder === 'number' ? data.sortOrder : undefined,
          };
        });
        items.sort((a, b) => (a.sortOrder ?? 999) - (b.sortOrder ?? 999));
        setCategories(items);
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
    return { categories: [], loading: false, error: null };
  }

  return { categories, loading, error };
}

export interface SaveCategoryInput {
  id?: string;
  name: string;
  emoji: string;
  color: string;
  isDefault?: boolean;
  sortOrder?: number;
}

export function saveCategory(input: SaveCategoryInput): string {
  const { firestore } = requireFirebaseServices();
  const uid = useAuthStore.getState().user?.uid;
  if (!uid) {
    throw new Error('You must be signed in to save a category.');
  }

  const trimmedName = input.name.trim();
  if (!trimmedName) {
    throw new Error('Category name cannot be empty.');
  }

  const categoriesCol = collection(firestore, 'users', uid, 'categories');
  const catRef = input.id ? doc(categoriesCol, input.id) : doc(categoriesCol);
  const payload: Record<string, unknown> = {
    name: trimmedName,
    emoji: input.emoji.trim() || '✨',
    color: input.color || '#7C5CFF',
    isDefault: input.isDefault ?? false,
  };
  if (typeof input.sortOrder === 'number') {
    payload.sortOrder = input.sortOrder;
  }

  void setDoc(catRef, payload, { merge: true }).catch(() => undefined);
  return catRef.id;
}

export function reorderCategories(orderedCategories: Category[]): void {
  const { firestore } = requireFirebaseServices();
  const uid = useAuthStore.getState().user?.uid;
  if (!uid) {
    return;
  }

  const batch = writeBatch(firestore);
  orderedCategories.forEach((cat, index) => {
    const catRef = doc(firestore, 'users', uid, 'categories', cat.id);
    batch.set(catRef, { sortOrder: index }, { merge: true });
  });
  void batch.commit().catch(() => undefined);
}

export function deleteCustomCategory(category: Category): void {
  if (category.isDefault) {
    return;
  }
  const { firestore } = requireFirebaseServices();
  const uid = useAuthStore.getState().user?.uid;
  if (!uid) {
    return;
  }
  const catRef = doc(firestore, 'users', uid, 'categories', category.id);
  void deleteDoc(catRef).catch(() => undefined);
}
