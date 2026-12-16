import NetInfo from '@react-native-community/netinfo';
import { create } from 'zustand';

import { appStorage } from '@/lib/storage';
import { showToast } from '@/lib/toastStore';
import type { Category } from '@/types/finance';

import { mapToAiServiceError } from './cacheAndQuota';
import type { AiExtractedExpense, QueuedAiLogEntry } from './types';

const QUEUE_STORAGE_KEY = 'lumen:ai:offline_queue';

function readPersistedQueue(): QueuedAiLogEntry[] {
  const raw = appStorage.getString(QUEUE_STORAGE_KEY);
  if (!raw) {
    return [];
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) {
      return [];
    }
    return parsed.filter(
      (item): item is QueuedAiLogEntry =>
        typeof item === 'object' &&
        item !== null &&
        typeof (item as QueuedAiLogEntry).id === 'string' &&
        typeof (item as QueuedAiLogEntry).text === 'string'
    );
  } catch {
    return [];
  }
}

function persistQueue(items: QueuedAiLogEntry[]): void {
  appStorage.setString(QUEUE_STORAGE_KEY, JSON.stringify(items));
}

interface AiQueueState {
  entries: QueuedAiLogEntry[];
  enqueue: (text: string, source: 'text' | 'voice') => QueuedAiLogEntry;
  updateEntry: (id: string, patch: Partial<QueuedAiLogEntry>) => void;
  removeEntry: (id: string) => void;
  clearReadyOrFailed: () => void;
}

export const useAiQueueStore = create<AiQueueState>((set) => ({
  entries: readPersistedQueue(),
  enqueue: (text, source) => {
    const entry: QueuedAiLogEntry = {
      id: `q_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      text: text.trim(),
      source,
      createdAtIso: new Date().toISOString(),
      status: 'pending',
    };
    set((state) => {
      const next = [...state.entries, entry];
      persistQueue(next);
      return { entries: next };
    });
    return entry;
  },
  updateEntry: (id, patch) => {
    set((state) => {
      const next = state.entries.map((entry) => (entry.id === id ? { ...entry, ...patch } : entry));
      persistQueue(next);
      return { entries: next };
    });
  },
  removeEntry: (id) => {
    set((state) => {
      const next = state.entries.filter((entry) => entry.id !== id);
      persistQueue(next);
      return { entries: next };
    });
  },
  clearReadyOrFailed: () => {
    set((state) => {
      const next = state.entries.filter((entry) => entry.status === 'pending');
      persistQueue(next);
      return { entries: next };
    });
  },
}));

export type QueueMagicLogParser = (
  text: string,
  categories: readonly Category[]
) => Promise<AiExtractedExpense[]>;

let isFlushing = false;

/**
 * Processes pending offline AI requests sequentially once connectivity is restored.
 */
export async function flushAiOfflineQueue(
  categories: readonly Category[],
  parser: QueueMagicLogParser
): Promise<number> {
  if (isFlushing || categories.length === 0) {
    return 0;
  }

  const netState = await NetInfo.fetch();
  if (netState.isConnected === false || netState.isInternetReachable === false) {
    return 0;
  }

  const store = useAiQueueStore.getState();
  const pending = store.entries.filter((entry) => entry.status === 'pending');
  if (pending.length === 0) {
    return 0;
  }

  isFlushing = true;
  let completedCount = 0;

  try {
    for (const entry of pending) {
      store.updateEntry(entry.id, { status: 'processing', errorMessage: undefined });
      try {
        const items = await parser(entry.text, categories);
        store.updateEntry(entry.id, { status: 'ready', items });
        completedCount += 1;
      } catch (error: unknown) {
        const aiError = mapToAiServiceError(error);
        if (aiError.kind === 'offline' || aiError.kind === 'missing_key') {
          store.updateEntry(entry.id, { status: 'pending' });
          break;
        }
        store.updateEntry(entry.id, {
          status: aiError.kind === 'quota' ? 'pending' : 'failed',
          errorMessage: aiError.message,
        });
        if (aiError.kind === 'quota' || aiError.kind === 'invalid_key') {
          break;
        }
      }
    }
  } finally {
    isFlushing = false;
  }

  if (completedCount > 0) {
    showToast({
      message: `${completedCount} queued AI ${completedCount === 1 ? 'log is' : 'logs are'} ready to review ✨`,
      variant: 'success',
    });
  }

  return completedCount;
}
