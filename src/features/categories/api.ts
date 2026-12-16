import { useEffect, useState } from 'react';
import { collection, limit, onSnapshot, query } from '@react-native-firebase/firestore';

import { useAuthStore } from '@/features/auth/authStore';
import { getFirebaseServices } from '@/lib/firebase';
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
          };
        });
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
