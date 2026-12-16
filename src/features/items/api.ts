import { useEffect, useState } from 'react';
import {
  collection,
  doc,
  getDocs,
  limit,
  onSnapshot,
  query,
  Timestamp,
  writeBatch,
  type QueryDocumentSnapshot,
} from '@react-native-firebase/firestore';

import { useAuthStore } from '@/features/auth/authStore';
import { getFirebaseServices, requireFirebaseServices } from '@/lib/firebase';
import { appStorage } from '@/lib/storage';
import type { ItemPriceEntry, TrackedItem } from '@/types/finance';
import {
  appendItemPriceEntries,
  buildItemKey,
  canCompareItemUnits,
  computeUnitPriceMinor,
  findMatchingExistingItem,
  isDiscountOrTaxLine,
  MAX_ITEM_PRICE_ENTRIES,
  normalizeItemDisplayName,
  normalizeItemUnitAndQuantity,
  removeEntriesByTransactionId,
} from './itemMath';

const ITEMS_CACHE_PREFIX = 'lumen.tracked_items.v1.';

interface SerializedEntry {
  dateMs: number;
  merchant: string;
  unitPrice: number;
  quantity: number;
  transactionId: string;
}

interface SerializedTrackedItem {
  id: string;
  displayName: string;
  unit: string;
  entries: SerializedEntry[];
}

interface RemovedItemUndoRecord {
  itemKey: string;
  displayName: string;
  unit: string;
  entries: ItemPriceEntry[];
}

const deletedItemUndoStore = new Map<string, RemovedItemUndoRecord[]>();

function parseTs(value: unknown, fallback: Timestamp): Timestamp {
  if (value && typeof (value as Timestamp).toDate === 'function') {
    return value as Timestamp;
  }
  if (typeof Timestamp === 'function' && value instanceof Timestamp) {
    return value;
  }
  return fallback;
}

function getTsMs(ts: Timestamp): number {
  if (ts && typeof ts.toDate === 'function') {
    return ts.toDate().getTime();
  }
  if (ts instanceof Date) {
    return ts.getTime();
  }
  return 0;
}

function parseEntries(raw: unknown): ItemPriceEntry[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw
    .filter((entry): entry is Record<string, unknown> => Boolean(entry) && typeof entry === 'object')
    .map((entry) => ({
      date: parseTs(entry.date, Timestamp.fromDate(new Date(0))),
      merchant: typeof entry.merchant === 'string' ? entry.merchant : '',
      unitPrice: typeof entry.unitPrice === 'number' ? Math.max(0, Math.round(entry.unitPrice)) : 0,
      quantity:
        typeof entry.quantity === 'number' && Number.isFinite(entry.quantity) && entry.quantity > 0
          ? entry.quantity
          : 1,
      transactionId: typeof entry.transactionId === 'string' ? entry.transactionId : '',
    }))
    .filter((entry) => entry.unitPrice > 0 && entry.transactionId.length > 0)
    .slice(-MAX_ITEM_PRICE_ENTRIES);
}

export function mapTrackedItemDoc(docSnap: QueryDocumentSnapshot): TrackedItem {
  const data = docSnap.data() as Record<string, unknown>;
  const unit = typeof data.unit === 'string' && data.unit.trim() ? data.unit.trim() : 'pcs';
  const displayName =
    typeof data.displayName === 'string' && data.displayName.trim()
      ? data.displayName.trim()
      : docSnap.id;
  return {
    id: docSnap.id,
    displayName,
    unit,
    entries: parseEntries(data.entries),
    hasPendingWrites: docSnap.metadata?.hasPendingWrites ?? false,
  };
}

function serializeItems(items: readonly TrackedItem[]): SerializedTrackedItem[] {
  return items.map((item) => ({
    id: item.id,
    displayName: item.displayName,
    unit: item.unit,
    entries: item.entries.map((entry) => ({
      dateMs: getTsMs(entry.date),
      merchant: entry.merchant,
      unitPrice: entry.unitPrice,
      quantity: entry.quantity,
      transactionId: entry.transactionId,
    })),
  }));
}

function deserializeItems(raw: SerializedTrackedItem[]): TrackedItem[] {
  return raw.map((item) => ({
    id: item.id,
    displayName: item.displayName,
    unit: item.unit,
    entries: item.entries.map((entry) => ({
      date: Timestamp.fromDate(new Date(entry.dateMs)),
      merchant: entry.merchant,
      unitPrice: entry.unitPrice,
      quantity: entry.quantity,
      transactionId: entry.transactionId,
    })),
    hasPendingWrites: false,
  }));
}

export function getCachedTrackedItems(uid: string): TrackedItem[] {
  if (!uid) return [];
  const raw = appStorage.getString(`${ITEMS_CACHE_PREFIX}${uid}`);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as SerializedTrackedItem[];
    return Array.isArray(parsed) ? deserializeItems(parsed) : [];
  } catch {
    return [];
  }
}

export function setCachedTrackedItems(uid: string, items: readonly TrackedItem[]): void {
  if (!uid) return;
  try {
    appStorage.setString(`${ITEMS_CACHE_PREFIX}${uid}`, JSON.stringify(serializeItems(items)));
  } catch {
    // Ignore storage quota issues.
  }
}

export function clearTrackedItemsCache(uid?: string): void {
  deletedItemUndoStore.clear();
  if (uid) {
    appStorage.remove(`${ITEMS_CACHE_PREFIX}${uid}`);
  }
}

export async function loadExistingTrackedItems(uidOverride?: string): Promise<TrackedItem[]> {
  const uid = uidOverride ?? useAuthStore.getState().user?.uid;
  if (!uid) {
    return [];
  }

  const cached = getCachedTrackedItems(uid);
  const firestore = getFirebaseServices()?.firestore;
  if (!firestore) {
    return cached;
  }

  try {
    const snap = await getDocs(query(collection(firestore, 'users', uid, 'items'), limit(300)));
    const docs = snap?.docs ?? [];
    if (docs.length === 0) {
      return cached;
    }
    const map = new Map<string, TrackedItem>();
    for (const item of cached) {
      map.set(item.id, item);
    }
    for (const docSnap of docs) {
      const mapped = mapTrackedItemDoc(docSnap);
      map.set(mapped.id, mapped);
    }
    const merged = [...map.values()].sort((a, b) => a.displayName.localeCompare(b.displayName));
    setCachedTrackedItems(uid, merged);
    return merged;
  } catch {
    return cached;
  }
}

export function useTrackedItems() {
  const uid = useAuthStore((s) => s.user?.uid);
  const [items, setItems] = useState<TrackedItem[]>(() => (uid ? getCachedTrackedItems(uid) : []));
  const [loading, setLoading] = useState(Boolean(uid));

  useEffect(() => {
    if (!uid) {
      return;
    }
    const firestore = getFirebaseServices()?.firestore;
    if (!firestore) {
      return;
    }

    const q = query(collection(firestore, 'users', uid, 'items'), limit(300));
    const unsub = onSnapshot(
      q,
      (snap) => {
        const mapped = snap.docs
          .map(mapTrackedItemDoc)
          .sort((a, b) => a.displayName.localeCompare(b.displayName));
        setCachedTrackedItems(uid, mapped);
        setItems(mapped);
        setLoading(false);
      },
      () => {
        setItems(getCachedTrackedItems(uid));
        setLoading(false);
      }
    );

    return unsub;
  }, [uid]);

  return {
    items: uid ? items : [],
    loading: uid ? loading : false,
  };
}

export interface SaveReceiptItemInput {
  name: string;
  unit?: string;
  quantity?: number;
  /** Total line amount in integer minor units (paise). */
  amountMinor: number;
  isDiscountOrTax?: boolean;
}

export interface SaveReceiptItemsParams {
  uid?: string;
  merchant: string;
  date: Date;
  transactionId: string;
  items: readonly SaveReceiptItemInput[];
}

function serializeEntriesForFirestore(entries: readonly ItemPriceEntry[]) {
  return entries.map((entry) => ({
    date: entry.date,
    merchant: entry.merchant,
    unitPrice: Math.max(1, Math.round(entry.unitPrice)),
    quantity: entry.quantity,
    transactionId: entry.transactionId,
  }));
}

/**
 * Persists normalized receipt item prices into users/{uid}/items/{itemKey},
 * keeping up to the last 24 entries per item and working offline.
 */
export async function saveReceiptItems(params: SaveReceiptItemsParams): Promise<TrackedItem[]> {
  const uid = params.uid ?? useAuthStore.getState().user?.uid;
  if (!uid || !params.transactionId || params.items.length === 0) {
    return [];
  }

  const { firestore } = requireFirebaseServices();
  const existing = await loadExistingTrackedItems(uid);
  const itemMap = new Map<string, TrackedItem>(existing.map((item) => [item.id, item]));
  const additionsByKey = new Map<
    string,
    { displayName: string; unit: string; entries: ItemPriceEntry[] }
  >();

  const dateTs = Timestamp.fromDate(params.date);
  const cleanMerchant = params.merchant.trim().slice(0, 80) || 'Receipt';

  for (const rawItem of params.items) {
    if (
      isDiscountOrTaxLine({
        name: rawItem.name,
        isDiscountOrTax: rawItem.isDiscountOrTax,
        amountMajor: rawItem.amountMinor,
      })
    ) {
      continue;
    }

    const totalMinor = Math.round(rawItem.amountMinor);
    if (totalMinor <= 0) {
      continue;
    }

    const cleanName = normalizeItemDisplayName(rawItem.name);
    if (!cleanName) {
      continue;
    }

    const normalized = normalizeItemUnitAndQuantity(rawItem.unit, rawItem.quantity);
    const matched = findMatchingExistingItem([...itemMap.values()], cleanName, normalized.unit);
    const itemKey = matched?.id ?? buildItemKey(cleanName, normalized.unit);
    const displayName = matched?.displayName ?? cleanName;
    const unitPrice = computeUnitPriceMinor(totalMinor, normalized.quantity);

    const entry: ItemPriceEntry = {
      date: dateTs,
      merchant: cleanMerchant,
      unitPrice,
      quantity: normalized.quantity,
      transactionId: params.transactionId,
    };

    const group = additionsByKey.get(itemKey);
    if (group) {
      group.entries.push(entry);
    } else {
      additionsByKey.set(itemKey, {
        displayName,
        unit: normalized.unit,
        entries: [entry],
      });
    }
  }

  if (additionsByKey.size === 0) {
    return [];
  }

  const batch = writeBatch(firestore);
  const updatedItems: TrackedItem[] = [];

  for (const [itemKey, group] of additionsByKey.entries()) {
    const prev = itemMap.get(itemKey);
    const baseEntries = prev
      ? removeEntriesByTransactionId(prev.entries, params.transactionId)
      : [];
    const nextEntries = appendItemPriceEntries(baseEntries, group.entries, MAX_ITEM_PRICE_ENTRIES);

    const nextItem: TrackedItem = {
      id: itemKey,
      displayName: group.displayName,
      unit: group.unit,
      entries: nextEntries,
      hasPendingWrites: true,
    };

    itemMap.set(itemKey, nextItem);
    updatedItems.push(nextItem);

    batch.set(doc(firestore, 'users', uid, 'items', itemKey), {
      displayName: nextItem.displayName,
      unit: nextItem.unit,
      entries: serializeEntriesForFirestore(nextEntries),
    });
  }

  setCachedTrackedItems(uid, [...itemMap.values()]);
  void batch.commit().catch(() => undefined);
  return updatedItems;
}

/**
 * Removes all price entries linked to a deleted transaction from users/{uid}/items.
 */
export async function removeItemEntriesForTransaction(
  transactionId: string,
  uidOverride?: string
): Promise<void> {
  const uid = uidOverride ?? useAuthStore.getState().user?.uid;
  if (!uid || !transactionId) {
    return;
  }

  const { firestore } = requireFirebaseServices();
  const items = await loadExistingTrackedItems(uid);
  if (items.length === 0) {
    return;
  }

  const batch = writeBatch(firestore);
  const undoRecords: RemovedItemUndoRecord[] = [];
  const nextList: TrackedItem[] = [];
  let changed = false;

  for (const item of items) {
    const matching = item.entries.filter((entry) => entry.transactionId === transactionId);
    if (matching.length === 0) {
      nextList.push(item);
      continue;
    }

    changed = true;
    undoRecords.push({
      itemKey: item.id,
      displayName: item.displayName,
      unit: item.unit,
      entries: matching,
    });

    const remaining = removeEntriesByTransactionId(item.entries, transactionId);
    const ref = doc(firestore, 'users', uid, 'items', item.id);
    if (remaining.length === 0) {
      batch.delete(ref);
    } else {
      const updatedItem: TrackedItem = {
        ...item,
        entries: remaining,
        hasPendingWrites: true,
      };
      nextList.push(updatedItem);
      batch.set(ref, {
        displayName: updatedItem.displayName,
        unit: updatedItem.unit,
        entries: serializeEntriesForFirestore(remaining),
      });
    }
  }

  if (!changed) {
    return;
  }

  deletedItemUndoStore.set(transactionId, undoRecords);
  setCachedTrackedItems(uid, nextList);
  void batch.commit().catch(() => undefined);
}

/**
 * Restores price entries previously removed when a deleted transaction is undone.
 */
export async function restoreItemEntriesForTransaction(
  transactionId: string,
  uidOverride?: string
): Promise<void> {
  const uid = uidOverride ?? useAuthStore.getState().user?.uid;
  if (!uid || !transactionId) {
    return;
  }

  const undoRecords = deletedItemUndoStore.get(transactionId);
  if (!undoRecords || undoRecords.length === 0) {
    return;
  }
  deletedItemUndoStore.delete(transactionId);

  const { firestore } = requireFirebaseServices();
  const existing = await loadExistingTrackedItems(uid);
  const itemMap = new Map<string, TrackedItem>(existing.map((item) => [item.id, item]));
  const batch = writeBatch(firestore);

  for (const record of undoRecords) {
    const prev = itemMap.get(record.itemKey);
    const baseEntries = prev
      ? removeEntriesByTransactionId(prev.entries, transactionId)
      : [];
    const nextEntries = appendItemPriceEntries(baseEntries, record.entries, MAX_ITEM_PRICE_ENTRIES);
    const restoredItem: TrackedItem = {
      id: record.itemKey,
      displayName: prev?.displayName ?? record.displayName,
      unit: prev?.unit ?? record.unit,
      entries: nextEntries,
      hasPendingWrites: true,
    };
    itemMap.set(record.itemKey, restoredItem);
    batch.set(doc(firestore, 'users', uid, 'items', record.itemKey), {
      displayName: restoredItem.displayName,
      unit: restoredItem.unit,
      entries: serializeEntriesForFirestore(nextEntries),
    });
  }

  setCachedTrackedItems(uid, [...itemMap.values()]);
  void batch.commit().catch(() => undefined);
}

/**
 * Merges `sourceItem` into `targetItem` in users/{uid}/items, keeping up to the last 24 entries
 * and deleting the source document in one batched write (offline-compatible).
 */
export async function mergeTrackedItems(
  sourceItem: TrackedItem,
  targetItem: TrackedItem,
  uidOverride?: string
): Promise<TrackedItem> {
  const uid = uidOverride ?? useAuthStore.getState().user?.uid;
  if (!uid) {
    throw new Error('You must be signed in to merge items.');
  }
  if (sourceItem.id === targetItem.id) {
    throw new Error('Choose a different item to merge.');
  }
  if (!canCompareItemUnits(sourceItem.unit, targetItem.unit)) {
    throw new Error('Only items with the same unit can be merged.');
  }

  const { firestore } = requireFirebaseServices();
  const existing = await loadExistingTrackedItems(uid);
  const itemMap = new Map<string, TrackedItem>(existing.map((item) => [item.id, item]));

  const currentTarget = itemMap.get(targetItem.id) ?? targetItem;
  const currentSource = itemMap.get(sourceItem.id) ?? sourceItem;

  const seenTx = new Set(
    currentTarget.entries.map((e) => `${e.transactionId}_${e.unitPrice}_${e.quantity}`)
  );
  const additions = currentSource.entries.filter(
    (e) => !seenTx.has(`${e.transactionId}_${e.unitPrice}_${e.quantity}`)
  );

  const mergedEntries = appendItemPriceEntries(
    currentTarget.entries,
    additions,
    MAX_ITEM_PRICE_ENTRIES
  );

  const mergedTarget: TrackedItem = {
    id: currentTarget.id,
    displayName: currentTarget.displayName,
    unit: currentTarget.unit,
    entries: mergedEntries,
    hasPendingWrites: true,
  };

  const batch = writeBatch(firestore);
  batch.set(doc(firestore, 'users', uid, 'items', currentTarget.id), {
    displayName: mergedTarget.displayName,
    unit: mergedTarget.unit,
    entries: serializeEntriesForFirestore(mergedEntries),
  });
  batch.delete(doc(firestore, 'users', uid, 'items', currentSource.id));

  itemMap.delete(currentSource.id);
  itemMap.set(mergedTarget.id, mergedTarget);
  setCachedTrackedItems(uid, [...itemMap.values()]);

  void batch.commit().catch(() => undefined);
  return mergedTarget;
}
