import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  setDoc,
} from '@react-native-firebase/firestore';

import { useAuthStore } from '@/features/auth/authStore';
import { getFirebaseServices } from '@/lib/firebase';
import { appStorage } from '@/lib/storage';
import { normalizeMerchantKey } from '@/lib/utils/date';
import type { Category } from '@/types/finance';

const MEMORY_MAP_PREFIX = 'lumen:merchant-memory:';

function getMemoryStorageKey(uid: string): string {
  return `${MEMORY_MAP_PREFIX}${uid}`;
}

export function getLocalMerchantMap(uid: string): Record<string, string> {
  const raw = appStorage.getString(getMemoryStorageKey(uid));
  if (!raw) {
    return {};
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') {
      return {};
    }
    const clean: Record<string, string> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value === 'string' && value.length > 0) {
        clean[key] = value;
      }
    }
    return clean;
  } catch {
    return {};
  }
}

function setLocalMerchantEntry(uid: string, merchantKey: string, categoryId: string): void {
  const map = getLocalMerchantMap(uid);
  map[merchantKey] = categoryId;
  appStorage.setString(getMemoryStorageKey(uid), JSON.stringify(map));
}

/**
 * Looks up a previously learned merchant -> categoryId mapping (MMKV first, then Firestore).
 */
export async function lookupMerchantCategory(
  merchant: string,
  categories: readonly Category[]
): Promise<string | null> {
  const uid = useAuthStore.getState().user?.uid;
  const merchantKey = normalizeMerchantKey(merchant);
  if (!uid || !merchantKey) {
    return null;
  }

  const validIds = new Set(categories.map((cat) => cat.id));
  const localMap = getLocalMerchantMap(uid);
  const localMatch = localMap[merchantKey];
  if (localMatch && validIds.has(localMatch)) {
    return localMatch;
  }

  const services = getFirebaseServices();
  if (!services) {
    return null;
  }

  try {
    const snap = await getDoc(doc(services.firestore, 'users', uid, 'merchantMemory', merchantKey));
    const data = snap.data() as { categoryId?: unknown } | undefined;
    if (typeof data?.categoryId === 'string' && validIds.has(data.categoryId)) {
      setLocalMerchantEntry(uid, merchantKey, data.categoryId);
      return data.categoryId;
    }
  } catch {
    return null;
  }

  return null;
}

/**
 * Persists a user-corrected merchant -> category mapping locally and to Firestore optimistically.
 */
export function saveMerchantCategory(merchant: string, categoryId: string): void {
  const uid = useAuthStore.getState().user?.uid;
  const merchantKey = normalizeMerchantKey(merchant);
  if (!uid || !merchantKey || !categoryId) {
    return;
  }

  setLocalMerchantEntry(uid, merchantKey, categoryId);

  const services = getFirebaseServices();
  if (!services) {
    return;
  }

  void setDoc(
    doc(services.firestore, 'users', uid, 'merchantMemory', merchantKey),
    { categoryId },
    { merge: true }
  ).catch(() => undefined);
}

/**
 * Warms local MMKV merchantMemory from Firestore (up to 100 learned merchants) so offline/fast lookup works immediately.
 */
export async function syncMerchantMemoryCache(): Promise<Record<string, string>> {
  const uid = useAuthStore.getState().user?.uid;
  const services = getFirebaseServices();
  if (!uid || !services) {
    return uid ? getLocalMerchantMap(uid) : {};
  }

  const localMap = getLocalMerchantMap(uid);
  try {
    const snap = await getDocs(
      query(collection(services.firestore, 'users', uid, 'merchantMemory'), limit(100))
    );
    const merged: Record<string, string> = { ...localMap };
    for (const docSnap of snap.docs) {
      const data = docSnap.data() as { categoryId?: unknown };
      if (typeof data.categoryId === 'string' && data.categoryId.length > 0) {
        merged[docSnap.id] = data.categoryId;
      }
    }
    appStorage.setString(getMemoryStorageKey(uid), JSON.stringify(merged));
    return merged;
  } catch {
    return localMap;
  }
}

/**
 * Matches free-form text against known learned merchant keys (longest match first).
 */
export function matchKnownMerchantInText(
  text: string,
  categories: readonly Category[],
  merchantMap?: Record<string, string>
): { merchant: string; categoryId: string } | null {
  const uid = useAuthStore.getState().user?.uid;
  const map = merchantMap ?? (uid ? getLocalMerchantMap(uid) : {});
  const validIds = new Set(categories.map((c) => c.id));
  const normalizedInput = text.toLowerCase();

  const keys = Object.keys(map).sort((a, b) => b.length - a.length);
  for (const key of keys) {
    const categoryId = map[key];
    if (!categoryId || !validIds.has(categoryId)) {
      continue;
    }
    const readable = key.replace(/_/g, ' ').trim();
    if (readable.length < 3) {
      continue;
    }
    if (normalizedInput.includes(readable)) {
      const displayMerchant = readable
        .split(' ')
        .map((part) => (part[0] ? `${part[0].toUpperCase()}${part.slice(1)}` : ''))
        .join(' ');
      return { merchant: displayMerchant, categoryId };
    }
  }

  return null;
}
