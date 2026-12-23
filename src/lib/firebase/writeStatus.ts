import NetInfo from '@react-native-community/netinfo';
import {
  setDoc,
  type DocumentReference,
  type SetOptions,
  type WriteBatch,
} from '@react-native-firebase/firestore';

export type FirestoreWriteStatus = 'saved' | 'queued';

const NETINFO_CHECK_TIMEOUT_MS = 2_000;

export async function isExplicitlyOffline(): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    const state = await Promise.race([
      NetInfo.fetch(),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), NETINFO_CHECK_TIMEOUT_MS);
      }),
    ]);
    return Boolean(state && (state.isConnected === false || state.isInternetReachable === false));
  } catch {
    return false;
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}

/**
 * Awaits a Firestore WriteBatch commit when online so errors propagate honestly.
 * When NetInfo explicitly reports offline, lets Firestore offline persistence
 * queue the write and returns `'queued'` instead of falsely claiming `'saved'`.
 */
export async function commitBatchWithStatus(batch: WriteBatch): Promise<FirestoreWriteStatus> {
  const offline = await isExplicitlyOffline();
  if (offline) {
    void batch.commit().catch(() => undefined);
    return 'queued';
  }
  await batch.commit();
  return 'saved';
}

/**
 * Awaits a Firestore setDoc when online so errors propagate honestly.
 * When NetInfo explicitly reports offline, queues the write and returns `'queued'`.
 */
export async function setDocWithStatus(
  ref: DocumentReference,
  data: Record<string, unknown>,
  options?: SetOptions
): Promise<FirestoreWriteStatus> {
  const offline = await isExplicitlyOffline();
  const promise = options ? setDoc(ref, data, options) : setDoc(ref, data);
  if (offline) {
    void promise.catch(() => undefined);
    return 'queued';
  }
  await promise;
  return 'saved';
}
