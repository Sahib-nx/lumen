import NetInfo from '@react-native-community/netinfo';
import { File, Paths } from 'expo-file-system';
import type { ShareIntent } from 'expo-share-intent';
import { create } from 'zustand';

import {
  AiServiceError,
  mapToAiServiceError,
  useGeminiKeyStore,
  type PaymentScreenshotOutput,
} from '@/lib/ai';
import { appStorage } from '@/lib/storage';
import { showToast } from '@/lib/toastStore';
import type { Category } from '@/types/finance';

export interface SharedImagePayload {
  uri: string;
  fileName: string | null;
  mimeType: string | null;
  width: number | null;
  height: number | null;
}

const IMAGE_EXT_REGEX = /\.(png|jpe?g|webp|gif|heic|heif|bmp)$/i;

export function normalizeSharedFileUri(rawPath: string): string {
  const trimmed = rawPath.trim();
  if (!trimmed) {
    return '';
  }
  if (
    trimmed.startsWith('file://') ||
    trimmed.startsWith('content://') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://')
  ) {
    return trimmed;
  }
  if (trimmed.startsWith('/')) {
    return `file://${trimmed}`;
  }
  return trimmed;
}

export function extractSharedImageFile(
  shareIntent: ShareIntent | null | undefined
): SharedImagePayload | null {
  const files = shareIntent?.files;
  if (!Array.isArray(files) || files.length === 0) {
    return null;
  }

  for (const file of files) {
    if (!file || typeof file.path !== 'string') {
      continue;
    }
    const uri = normalizeSharedFileUri(file.path);
    if (!uri) {
      continue;
    }
    const mime = typeof file.mimeType === 'string' ? file.mimeType.toLowerCase() : '';
    const name = typeof file.fileName === 'string' ? file.fileName : '';
    const isImage = mime.startsWith('image/') || IMAGE_EXT_REGEX.test(name) || IMAGE_EXT_REGEX.test(uri);
    if (!isImage) {
      continue;
    }

    return {
      uri,
      fileName: file.fileName ?? null,
      mimeType: file.mimeType ?? null,
      width: typeof file.width === 'number' && Number.isFinite(file.width) ? file.width : null,
      height: typeof file.height === 'number' && Number.isFinite(file.height) ? file.height : null,
    };
  }

  return null;
}

/**
 * Deletes a temporary shared image stored in the app's cache directory.
 * Leaves external or content:// URIs untouched.
 */
export function deleteTempSharedFile(uri: string | null | undefined): boolean {
  if (!uri || !uri.startsWith('file://')) {
    return false;
  }

  const cacheUri = Paths.cache?.uri ?? '';
  const isInCache =
    (cacheUri.length > 0 && uri.startsWith(cacheUri)) || uri.includes('/cache/');
  if (!isInCache) {
    return false;
  }

  try {
    const file = new File(uri);
    if (file.exists) {
      file.delete();
      return true;
    }
  } catch {
    // Best-effort cleanup for temporary cache files
  }
  return false;
}

export interface QueuedSharedScreenshot {
  id: string;
  image: SharedImagePayload;
  createdAtIso: string;
  status: 'pending' | 'processing' | 'ready' | 'failed';
  parsed?: PaymentScreenshotOutput;
  errorMessage?: string;
}

const SHARE_QUEUE_STORAGE_KEY = 'lumen.share.offline_queue.v1';

function readShareQueue(): QueuedSharedScreenshot[] {
  const raw = appStorage.getString(SHARE_QUEUE_STORAGE_KEY);
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is QueuedSharedScreenshot =>
        typeof item === 'object' &&
        item !== null &&
        typeof (item as QueuedSharedScreenshot).id === 'string' &&
        typeof (item as QueuedSharedScreenshot).image?.uri === 'string'
    );
  } catch {
    return [];
  }
}

function persistShareQueue(items: QueuedSharedScreenshot[]): void {
  appStorage.setString(SHARE_QUEUE_STORAGE_KEY, JSON.stringify(items));
}

interface PendingShareState {
  pendingImage: SharedImagePayload | null;
  queuedScreenshots: QueuedSharedScreenshot[];
  setPendingImage: (image: SharedImagePayload | null) => void;
  clearPendingImage: () => void;
  enqueueScreenshot: (image: SharedImagePayload) => QueuedSharedScreenshot;
  updateQueuedScreenshot: (id: string, patch: Partial<QueuedSharedScreenshot>) => void;
  removeQueuedScreenshot: (id: string, deleteFile?: boolean) => void;
  clearShareQueue: () => void;
}

export const usePendingShareStore = create<PendingShareState>((set, get) => ({
  pendingImage: null,
  queuedScreenshots: readShareQueue(),
  setPendingImage: (image) => {
    const prev = get().pendingImage;
    const isQueued = prev ? get().queuedScreenshots.some((q) => q.image.uri === prev.uri) : false;
    if (prev && !isQueued && (!image || prev.uri !== image.uri)) {
      deleteTempSharedFile(prev.uri);
    }
    set({ pendingImage: image });
  },
  clearPendingImage: () => set({ pendingImage: null }),
  enqueueScreenshot: (image) => {
    const existing = get().queuedScreenshots.find((q) => q.image.uri === image.uri);
    if (existing) {
      return existing;
    }
    const entry: QueuedSharedScreenshot = {
      id: `shot_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      image,
      createdAtIso: new Date().toISOString(),
      status: 'pending',
    };
    const next = [...get().queuedScreenshots, entry];
    persistShareQueue(next);
    set({ queuedScreenshots: next });
    return entry;
  },
  updateQueuedScreenshot: (id, patch) => {
    const next = get().queuedScreenshots.map((item) =>
      item.id === id ? { ...item, ...patch } : item
    );
    persistShareQueue(next);
    set({ queuedScreenshots: next });
  },
  removeQueuedScreenshot: (id, deleteFile = true) => {
    const target = get().queuedScreenshots.find((item) => item.id === id);
    if (deleteFile && target) {
      deleteTempSharedFile(target.image.uri);
    }
    const next = get().queuedScreenshots.filter((item) => item.id !== id);
    persistShareQueue(next);
    set({ queuedScreenshots: next });
  },
  clearShareQueue: () => {
    for (const item of get().queuedScreenshots) {
      deleteTempSharedFile(item.image.uri);
    }
    appStorage.remove(SHARE_QUEUE_STORAGE_KEY);
    set({ queuedScreenshots: [] });
  },
}));

let isFlushingShots = false;

export async function flushSharedScreenshotQueue(
  categories: readonly Category[],
  analyzer: (uri: string, cats: readonly Category[]) => Promise<PaymentScreenshotOutput>
): Promise<number> {
  if (isFlushingShots || categories.length === 0) {
    return 0;
  }
  const keyState = useGeminiKeyStore.getState();
  if (!keyState.hasKey || !keyState.privacyAck) {
    return 0;
  }

  const netState = await NetInfo.fetch();
  if (netState.isConnected === false || netState.isInternetReachable === false) {
    return 0;
  }

  const store = usePendingShareStore.getState();
  const pending = store.queuedScreenshots.filter((item) => item.status === 'pending');
  if (pending.length === 0) {
    return 0;
  }

  isFlushingShots = true;
  let readyCount = 0;

  try {
    for (const entry of pending) {
      store.updateQueuedScreenshot(entry.id, { status: 'processing', errorMessage: undefined });
      try {
        const parsed = await analyzer(entry.image.uri, categories);
        store.updateQueuedScreenshot(entry.id, { status: 'ready', parsed });
        readyCount += 1;
      } catch (error: unknown) {
        const aiErr = error instanceof AiServiceError ? error : mapToAiServiceError(error);
        if (aiErr.kind === 'offline' || aiErr.kind === 'missing_key') {
          store.updateQueuedScreenshot(entry.id, { status: 'pending' });
          break;
        }
        store.updateQueuedScreenshot(entry.id, {
          status: aiErr.kind === 'quota' ? 'pending' : 'failed',
          errorMessage: aiErr.message,
        });
        if (aiErr.kind === 'quota' || aiErr.kind === 'invalid_key') {
          break;
        }
      }
    }
  } finally {
    isFlushingShots = false;
  }

  if (readyCount > 0) {
    showToast({
      message: `${readyCount} queued payment ${readyCount === 1 ? 'screenshot is' : 'screenshots are'} ready to review`,
      variant: 'success',
    });
  }

  return readyCount;
}
