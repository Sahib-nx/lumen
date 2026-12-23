import { useEffect, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  orderBy,
  query,
  setDoc,
  Timestamp,
  type QueryDocumentSnapshot,
} from '@react-native-firebase/firestore';

import { useAuthStore } from '@/features/auth/authStore';
import { getFirebaseServices, requireFirebaseServices } from '@/lib/firebase';
import {
  setDocWithStatus,
  type FirestoreWriteStatus,
} from '@/lib/firebase/writeStatus';
import {
  cancelSeasonEventReminder,
  syncSeasonEventReminder,
} from '@/lib/notifications/dailyPulse';
import {
  CURRENCY_MAP,
  type CurrencyCode,
  type NewSeasonEventInput,
  type SeasonEvent,
} from '@/types/finance';

function parseEventDate(value: unknown): Timestamp {
  if (value && typeof (value as Timestamp).toDate === 'function') {
    return value as Timestamp;
  }
  if (typeof Timestamp === 'function' && value instanceof Timestamp) {
    return value;
  }
  return Timestamp.now();
}

export function mapSeasonEventDoc(docSnap: QueryDocumentSnapshot): SeasonEvent {
  const data = docSnap.data() as Partial<SeasonEvent>;
  return {
    id: docSnap.id,
    name: typeof data.name === 'string' ? data.name : 'Event',
    date: parseEventDate(data.date),
    expectedCost: typeof data.expectedCost === 'number' ? Math.round(data.expectedCost) : 0,
    alreadySaved: typeof data.alreadySaved === 'number' ? Math.round(data.alreadySaved) : 0,
    hasPendingWrites: docSnap.metadata.hasPendingWrites,
  };
}

export interface UseSeasonEventsResult {
  events: SeasonEvent[];
  loading: boolean;
  hasPendingWrites: boolean;
  error: string | null;
}

export function useSeasonEvents(): UseSeasonEventsResult {
  const uid = useAuthStore((state) => state.user?.uid);
  const [events, setEvents] = useState<SeasonEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [hasPendingWrites, setHasPendingWrites] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const services = getFirebaseServices();
    if (!uid || !services) {
      return undefined;
    }

    const q = query(
      collection(services.firestore, 'users', uid, 'events'),
      orderBy('date', 'asc')
    );

    const unsubscribe = onSnapshot(
      q,
      { includeMetadataChanges: true },
      (snapshot) => {
        setHasPendingWrites(snapshot.metadata.hasPendingWrites);
        setEvents(snapshot.docs.map(mapSeasonEventDoc));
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
    return { events: [], loading: false, hasPendingWrites: false, error: null };
  }

  return { events, loading, hasPendingWrites, error };
}

function toNoonTimestamp(date: Date): Timestamp {
  return Timestamp.fromDate(
    new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12, 0, 0, 0)
  );
}

export function addSeasonEvent(
  input: NewSeasonEventInput,
  currencyCode: CurrencyCode = 'INR'
): string {
  const { firestore } = requireFirebaseServices();
  const uid = useAuthStore.getState().user?.uid;
  if (!uid) throw new Error('You must be signed in to save an event.');

  const trimmedName = input.name.trim().slice(0, 80);
  if (!trimmedName) throw new Error('Enter an event name.');

  const expectedCost = Math.round(input.expectedCost);
  if (expectedCost <= 0) throw new Error('Expected cost must be greater than zero.');

  const alreadySaved = Math.max(0, Math.round(input.alreadySaved));
  const dateTs = toNoonTimestamp(input.date);

  const ref = doc(collection(firestore, 'users', uid, 'events'));
  const payload = {
    name: trimmedName,
    date: dateTs,
    expectedCost,
    alreadySaved,
  };

  void setDoc(ref, payload).catch(() => undefined);
  void syncSeasonEventReminder(
    { id: ref.id, ...payload, hasPendingWrites: true },
    CURRENCY_MAP[currencyCode],
    { promptPermission: true }
  ).catch(() => undefined);

  return ref.id;
}

export function updateSeasonEvent(
  eventId: string,
  input: NewSeasonEventInput,
  currencyCode: CurrencyCode = 'INR'
): void {
  const { firestore } = requireFirebaseServices();
  const uid = useAuthStore.getState().user?.uid;
  if (!uid) throw new Error('You must be signed in to update an event.');

  const trimmedName = input.name.trim().slice(0, 80);
  if (!trimmedName) throw new Error('Enter an event name.');

  const expectedCost = Math.round(input.expectedCost);
  if (expectedCost <= 0) throw new Error('Expected cost must be greater than zero.');

  const alreadySaved = Math.max(0, Math.round(input.alreadySaved));
  const dateTs = toNoonTimestamp(input.date);

  const payload = {
    name: trimmedName,
    date: dateTs,
    expectedCost,
    alreadySaved,
  };

  void setDoc(doc(firestore, 'users', uid, 'events', eventId), payload, { merge: true }).catch(
    () => undefined
  );
  void syncSeasonEventReminder(
    { id: eventId, ...payload, hasPendingWrites: true },
    CURRENCY_MAP[currencyCode],
    { promptPermission: true }
  ).catch(() => undefined);
}

export function deleteSeasonEvent(eventId: string): void {
  const { firestore } = requireFirebaseServices();
  const uid = useAuthStore.getState().user?.uid;
  if (!uid) return;

  void deleteDoc(doc(firestore, 'users', uid, 'events', eventId)).catch(() => undefined);
  void cancelSeasonEventReminder(eventId).catch(() => undefined);
}

export async function addSeasonEventAsync(
  input: NewSeasonEventInput,
  currencyCode: CurrencyCode = 'INR'
): Promise<{ eventId: string; status: FirestoreWriteStatus }> {
  const { firestore } = requireFirebaseServices();
  const uid = useAuthStore.getState().user?.uid;
  if (!uid) throw new Error('You must be signed in to save an event.');

  const trimmedName = input.name.trim().slice(0, 80);
  if (!trimmedName) throw new Error('Enter an event name.');

  const expectedCost = Math.round(input.expectedCost);
  if (expectedCost <= 0) throw new Error('Expected cost must be greater than zero.');

  const alreadySaved = Math.max(0, Math.round(input.alreadySaved));
  const dateTs = toNoonTimestamp(input.date);

  const ref = doc(collection(firestore, 'users', uid, 'events'));
  const eventId = ref?.id ?? `event_${Date.now()}`;
  const payload = {
    name: trimmedName,
    date: dateTs,
    expectedCost,
    alreadySaved,
  };

  const status = await setDocWithStatus(ref, payload);
  void syncSeasonEventReminder(
    { id: eventId, ...payload, hasPendingWrites: status === 'queued' },
    CURRENCY_MAP[currencyCode],
    { promptPermission: true }
  ).catch(() => undefined);

  return { eventId, status };
}
