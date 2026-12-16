import * as SecureStore from 'expo-secure-store';
import { create } from 'zustand';

const GEMINI_KEY_STORAGE_ID = 'lumen.byok.gemini_api_key';

export function maskGeminiApiKey(rawKey: string): string {
  const trimmed = rawKey.trim();
  if (!trimmed) {
    return '';
  }
  const tail = trimmed.slice(-4);
  return `••••${tail}`;
}

interface GeminiKeyStoreState {
  initialized: boolean;
  hasKey: boolean;
  maskedKey: string | null;
  setStatus: (hasKey: boolean, maskedKey: string | null) => void;
}

/**
 * Holds ONLY whether a key exists and its last-4 masked display label.
 * Never caches the raw API key in Zustand or MMKV.
 */
export const useGeminiKeyStore = create<GeminiKeyStoreState>((set) => ({
  initialized: false,
  hasKey: false,
  maskedKey: null,
  setStatus: (hasKey, maskedKey) => set({ initialized: true, hasKey, maskedKey }),
}));

export async function hydrateGeminiKeyStatus(): Promise<boolean> {
  try {
    const stored = await SecureStore.getItemAsync(GEMINI_KEY_STORAGE_ID);
    const trimmed = stored?.trim() ?? '';
    const hasKey = trimmed.length > 0;
    useGeminiKeyStore.getState().setStatus(hasKey, hasKey ? maskGeminiApiKey(trimmed) : null);
    return hasKey;
  } catch {
    useGeminiKeyStore.getState().setStatus(false, null);
    return false;
  }
}

export async function getGeminiApiKey(): Promise<string | null> {
  try {
    const stored = await SecureStore.getItemAsync(GEMINI_KEY_STORAGE_ID);
    const trimmed = stored?.trim() ?? '';
    return trimmed.length > 0 ? trimmed : null;
  } catch {
    return null;
  }
}

export async function saveGeminiApiKey(rawKey: string): Promise<string> {
  const trimmed = rawKey.trim();
  if (trimmed.length < 10) {
    throw new Error('Paste a complete Gemini API key from Google AI Studio.');
  }

  await SecureStore.setItemAsync(GEMINI_KEY_STORAGE_ID, trimmed, {
    keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
  });

  const masked = maskGeminiApiKey(trimmed);
  useGeminiKeyStore.getState().setStatus(true, masked);
  return masked;
}

export async function removeGeminiApiKey(): Promise<void> {
  await SecureStore.deleteItemAsync(GEMINI_KEY_STORAGE_ID);
  useGeminiKeyStore.getState().setStatus(false, null);
}
