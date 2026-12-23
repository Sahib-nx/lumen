import * as SecureStore from 'expo-secure-store';
import { create } from 'zustand';

import { appStorage } from '@/lib/storage';

import { MISSING_KEY_MESSAGE } from './cacheAndQuota';
import { AiServiceError } from './types';

export const GEMINI_KEY_SLOTS = [1, 2, 3, 4] as const;
export type GeminiKeySlot = (typeof GEMINI_KEY_SLOTS)[number];

export type GeminiKeySlotStatus =
  | 'not_configured'
  | 'testing'
  | 'available'
  | 'quota_exhausted'
  | 'invalid';

export interface GeminiKeySlotState {
  slot: GeminiKeySlot;
  configured: boolean;
  maskedKey: string | null;
  status: GeminiKeySlotStatus;
  cooldownUntilMs: number;
  lastError: string | null;
}

export interface ResolvedGeminiKeyCandidate {
  slot: GeminiKeySlot;
  apiKey: string;
  maskedKey: string;
}

const LEGACY_GEMINI_KEY_STORAGE_ID = 'lumen.byok.gemini_api_key';
const PRIVACY_ACK_STORAGE_KEY = 'lumen.ai.privacy_notice_ack.v1';
const SECURE_STORE_OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
};

export const GEMINI_KEY_COOLDOWN_BASE_MS = 60_000;
export const GEMINI_KEY_COOLDOWN_MAX_MS = 5 * 60_000;

export const GEMINI_PRIVACY_NOTICE_TEXT =
  'On the free tier, Google may use what you send to improve its products, and human reviewers may read it. Do not send card numbers or other sensitive details.';
export const GEMINI_PROJECT_QUOTA_NOTE =
  'Gemini quotas are enforced per Google Cloud project, not per API key. Multiple keys from the same project share quota and do not multiply your limit.';
export const GEMINI_ALL_KEYS_EXHAUSTED_MESSAGE =
  'All configured Gemini API keys have hit quota limits right now. Wait a bit and try again. Keys from the same Google Cloud project share quota.';
export const GEMINI_ALL_KEYS_INVALID_MESSAGE =
  'Your configured Gemini API keys appear invalid. Replace or test them in Settings.';
export const GEMINI_API_TERMS_URL = 'https://ai.google.dev/gemini-api/terms';

function getSlotStorageId(slot: GeminiKeySlot): string {
  return `lumen.byok.gemini_api_key.slot_${slot}`;
}

function readPrivacyAck(): boolean {
  return appStorage.getBoolean(PRIVACY_ACK_STORAGE_KEY) === true;
}

export function maskGeminiApiKey(rawKey: string): string {
  const trimmed = rawKey.trim();
  if (!trimmed) {
    return '';
  }
  const tail = trimmed.slice(-4);
  return `••••${tail}`;
}

/** Strips any full API key string or `AIza...` token from user-visible errors/logs. */
export function redactGeminiSecret(text: string, rawKey?: string | null): string {
  let out = text;
  if (rawKey && rawKey.trim().length > 0) {
    out = out.split(rawKey.trim()).join('[redacted]');
  }
  return out.replace(/AIza[A-Za-z0-9_-]{10,}/g, '[redacted]');
}

function createEmptySlotState(slot: GeminiKeySlot): GeminiKeySlotState {
  return {
    slot,
    configured: false,
    maskedKey: null,
    status: 'not_configured',
    cooldownUntilMs: 0,
    lastError: null,
  };
}

function createInitialSlots(): Record<GeminiKeySlot, GeminiKeySlotState> {
  return {
    1: createEmptySlotState(1),
    2: createEmptySlotState(2),
    3: createEmptySlotState(3),
    4: createEmptySlotState(4),
  };
}

function deriveSummary(slots: Record<GeminiKeySlot, GeminiKeySlotState>): {
  hasKey: boolean;
  maskedKey: string | null;
} {
  for (const slot of GEMINI_KEY_SLOTS) {
    const entry = slots[slot];
    if (entry.configured) {
      return { hasKey: true, maskedKey: entry.maskedKey };
    }
  }
  return { hasKey: false, maskedKey: null };
}

interface GeminiKeyStoreState {
  initialized: boolean;
  hasKey: boolean;
  maskedKey: string | null;
  privacyAck: boolean;
  slots: Record<GeminiKeySlot, GeminiKeySlotState>;
  setStatus: (hasKey: boolean, maskedKey: string | null) => void;
  setAllSlots: (slots: Record<GeminiKeySlot, GeminiKeySlotState>) => void;
  updateSlot: (slot: GeminiKeySlot, patch: Partial<GeminiKeySlotState>) => void;
  setPrivacyAck: (ack: boolean) => void;
}

const consecutiveQuotaHits: Record<GeminiKeySlot, number> = { 1: 0, 2: 0, 3: 0, 4: 0 };
let migrationPromise: Promise<void> | null = null;

/**
 * Holds ONLY whether each key slot exists, its last-4 masked display label, and
 * non-secret health status. Never caches raw API keys in Zustand, MMKV, or logs.
 */
export const useGeminiKeyStore = create<GeminiKeyStoreState>((set) => ({
  initialized: false,
  hasKey: false,
  maskedKey: null,
  privacyAck: readPrivacyAck(),
  slots: createInitialSlots(),
  setStatus: (hasKey, maskedKey) =>
    set((state) => ({
      initialized: true,
      hasKey,
      maskedKey,
      privacyAck: readPrivacyAck(),
      slots: {
        ...state.slots,
        1: hasKey
          ? {
              ...state.slots[1],
              configured: true,
              maskedKey,
              status:
                state.slots[1].status === 'not_configured'
                  ? 'available'
                  : state.slots[1].status,
            }
          : createEmptySlotState(1),
      },
    })),
  setAllSlots: (slots) => {
    const summary = deriveSummary(slots);
    set({
      initialized: true,
      hasKey: summary.hasKey,
      maskedKey: summary.maskedKey,
      privacyAck: readPrivacyAck(),
      slots,
    });
  },
  updateSlot: (slot, patch) =>
    set((state) => {
      const nextSlots: Record<GeminiKeySlot, GeminiKeySlotState> = {
        ...state.slots,
        [slot]: { ...state.slots[slot], ...patch, slot },
      };
      const summary = deriveSummary(nextSlots);
      return {
        hasKey: summary.hasKey,
        maskedKey: summary.maskedKey,
        slots: nextSlots,
      };
    }),
  setPrivacyAck: (ack) => set({ privacyAck: ack }),
}));

export function acknowledgeGeminiPrivacy(): void {
  appStorage.setBoolean(PRIVACY_ACK_STORAGE_KEY, true);
  useGeminiKeyStore.getState().setPrivacyAck(true);
}

export function resetGeminiPrivacyAck(): void {
  appStorage.remove(PRIVACY_ACK_STORAGE_KEY);
  useGeminiKeyStore.getState().setPrivacyAck(false);
}

async function readRawSlotKey(slot: GeminiKeySlot): Promise<string | null> {
  try {
    const stored = await SecureStore.getItemAsync(getSlotStorageId(slot));
    const trimmed = stored?.trim() ?? '';
    return trimmed.length > 0 ? trimmed : null;
  } catch {
    return null;
  }
}

/**
 * Idempotently migrates the legacy single-key entry (`lumen.byok.gemini_api_key`)
 * into Slot 1 without ever overwriting an existing configured Slot 1 key.
 */
export async function migrateLegacyGeminiKey(): Promise<void> {
  if (migrationPromise) {
    return migrationPromise;
  }
  migrationPromise = (async () => {
    try {
      const slot1Key = await readRawSlotKey(1);
      const legacyRaw = await SecureStore.getItemAsync(LEGACY_GEMINI_KEY_STORAGE_ID).catch(() => null);
      const legacyTrimmed = legacyRaw?.trim() ?? '';

      if (!slot1Key && legacyTrimmed.length > 0) {
        await SecureStore.setItemAsync(getSlotStorageId(1), legacyTrimmed, SECURE_STORE_OPTIONS);
      }
      if (legacyRaw !== null) {
        await SecureStore.deleteItemAsync(LEGACY_GEMINI_KEY_STORAGE_ID).catch(() => undefined);
      }
    } catch {
      // Leave storage untouched if SecureStore temporarily fails.
    }
  })().finally(() => {
    migrationPromise = null;
  });
  return migrationPromise;
}

export async function hydrateGeminiKeyStatus(): Promise<boolean> {
  try {
    await migrateLegacyGeminiKey();
    const prevSlots = useGeminiKeyStore.getState().slots;
    const nextSlots = createInitialSlots();

    for (const slot of GEMINI_KEY_SLOTS) {
      const key = await readRawSlotKey(slot);
      if (key) {
        const prev = prevSlots[slot];
        nextSlots[slot] = {
          slot,
          configured: true,
          maskedKey: maskGeminiApiKey(key),
          status: prev.status === 'not_configured' ? 'available' : prev.status,
          cooldownUntilMs: prev.cooldownUntilMs,
          lastError: prev.lastError,
        };
      }
    }

    useGeminiKeyStore.getState().setAllSlots(nextSlots);
    return deriveSummary(nextSlots).hasKey;
  } catch {
    useGeminiKeyStore.getState().setAllSlots(createInitialSlots());
    return false;
  }
}

export async function getGeminiApiKeyForSlot(slot: GeminiKeySlot): Promise<string | null> {
  await migrateLegacyGeminiKey();
  return readRawSlotKey(slot);
}

/**
 * Marks a slot temporarily quota-exhausted with bounded exponential backoff
 * (60s -> 120s -> 240s -> 300s).
 */
export function markGeminiKeyQuotaExhausted(
  slot: GeminiKeySlot,
  now = Date.now(),
  errorMessage?: string
): number {
  consecutiveQuotaHits[slot] += 1;
  const delayMs = Math.min(
    GEMINI_KEY_COOLDOWN_MAX_MS,
    GEMINI_KEY_COOLDOWN_BASE_MS * 2 ** Math.max(0, consecutiveQuotaHits[slot] - 1)
  );
  const current = useGeminiKeyStore.getState().slots[slot];
  if (current.configured) {
    useGeminiKeyStore.getState().updateSlot(slot, {
      status: 'quota_exhausted',
      cooldownUntilMs: Math.max(current.cooldownUntilMs, now + delayMs),
      lastError: errorMessage ? redactGeminiSecret(errorMessage) : 'Quota limit reached.',
    });
  }
  return delayMs;
}

export function markGeminiKeyInvalid(slot: GeminiKeySlot, errorMessage?: string): void {
  const current = useGeminiKeyStore.getState().slots[slot];
  if (current.configured) {
    useGeminiKeyStore.getState().updateSlot(slot, {
      status: 'invalid',
      cooldownUntilMs: 0,
      lastError: errorMessage ? redactGeminiSecret(errorMessage) : 'API key rejected.',
    });
  }
}

export function markGeminiKeyAvailable(slot: GeminiKeySlot): void {
  consecutiveQuotaHits[slot] = 0;
  const current = useGeminiKeyStore.getState().slots[slot];
  if (current.configured) {
    useGeminiKeyStore.getState().updateSlot(slot, {
      status: 'available',
      cooldownUntilMs: 0,
      lastError: null,
    });
  }
}

export function markGeminiKeyTesting(slot: GeminiKeySlot): void {
  const current = useGeminiKeyStore.getState().slots[slot];
  if (current.configured) {
    useGeminiKeyStore.getState().updateSlot(slot, {
      status: 'testing',
      lastError: null,
    });
  }
}

export function resetGeminiKeyHealth(): void {
  for (const slot of GEMINI_KEY_SLOTS) {
    consecutiveQuotaHits[slot] = 0;
    const current = useGeminiKeyStore.getState().slots[slot];
    if (current.configured) {
      useGeminiKeyStore.getState().updateSlot(slot, {
        status: 'available',
        cooldownUntilMs: 0,
        lastError: null,
      });
    }
  }
}

export function getGeminiKeySlotHealth(slot: GeminiKeySlot, now = Date.now()): GeminiKeySlotStatus {
  const entry = useGeminiKeyStore.getState().slots[slot];
  if (!entry.configured) {
    return 'not_configured';
  }
  if (entry.status === 'quota_exhausted' && entry.cooldownUntilMs > 0 && now >= entry.cooldownUntilMs) {
    return 'available';
  }
  return entry.status;
}

/**
 * Resolves configured, non-invalid, non-cooling-down keys in strict priority
 * order (1 -> 2 -> 3 -> 4). Expired cooldowns automatically become eligible again.
 */
export async function resolveEligibleGeminiKeyCandidates(options?: {
  excludeSlots?: readonly GeminiKeySlot[];
  now?: number;
}): Promise<ResolvedGeminiKeyCandidate[]> {
  await migrateLegacyGeminiKey();
  const excluded = new Set(options?.excludeSlots ?? []);
  const now = options?.now ?? Date.now();
  const candidates: ResolvedGeminiKeyCandidate[] = [];

  for (const slot of GEMINI_KEY_SLOTS) {
    if (excluded.has(slot)) {
      continue;
    }
    const rawKey = await readRawSlotKey(slot);
    if (!rawKey) {
      continue;
    }
    const state = useGeminiKeyStore.getState().slots[slot];
    if (!state.configured) {
      useGeminiKeyStore.getState().updateSlot(slot, {
        configured: true,
        maskedKey: maskGeminiApiKey(rawKey),
        status: 'available',
        cooldownUntilMs: 0,
        lastError: null,
      });
    } else if (state.status === 'invalid') {
      continue;
    } else if (state.status === 'quota_exhausted') {
      if (state.cooldownUntilMs > now) {
        continue;
      }
      // Cooldown expired — allow trying this slot again cleanly.
      useGeminiKeyStore.getState().updateSlot(slot, {
        status: 'available',
        cooldownUntilMs: 0,
        lastError: null,
      });
    }
    candidates.push({
      slot,
      apiKey: rawKey,
      maskedKey: maskGeminiApiKey(rawKey),
    });
  }

  return candidates;
}

/**
 * Returns a typed error describing why no eligible Gemini key could be resolved.
 */
export async function resolveNoEligibleKeyError(now = Date.now()): Promise<AiServiceError> {
  await migrateLegacyGeminiKey();
  let anyConfigured = false;
  let anyQuota = false;
  let anyInvalid = false;

  for (const slot of GEMINI_KEY_SLOTS) {
    const rawKey = await readRawSlotKey(slot);
    if (!rawKey) {
      continue;
    }
    anyConfigured = true;
    const entry = useGeminiKeyStore.getState().slots[slot];
    if (entry.status === 'quota_exhausted' && entry.cooldownUntilMs > now) {
      anyQuota = true;
    } else if (entry.status === 'invalid') {
      anyInvalid = true;
    }
  }

  if (!anyConfigured) {
    return new AiServiceError('missing_key', MISSING_KEY_MESSAGE);
  }
  if (anyQuota) {
    return new AiServiceError('quota', GEMINI_ALL_KEYS_EXHAUSTED_MESSAGE);
  }
  if (anyInvalid) {
    return new AiServiceError('invalid_key', GEMINI_ALL_KEYS_INVALID_MESSAGE);
  }
  return new AiServiceError('quota', GEMINI_ALL_KEYS_EXHAUSTED_MESSAGE);
}

/** Returns the first eligible Gemini key in priority order (1 -> 2 -> 3 -> 4). */
export async function getGeminiApiKey(): Promise<string | null> {
  const candidates = await resolveEligibleGeminiKeyCandidates();
  return candidates[0]?.apiKey ?? null;
}

/** Returns the first eligible Gemini key candidate (slot + apiKey + maskedKey). */
export async function getNextGeminiKeyCandidate(options?: {
  excludeSlots?: readonly GeminiKeySlot[];
  now?: number;
}): Promise<ResolvedGeminiKeyCandidate | null> {
  const candidates = await resolveEligibleGeminiKeyCandidates(options);
  return candidates[0] ?? null;
}

export async function saveGeminiApiKeySlot(slot: GeminiKeySlot, rawKey: string): Promise<string> {
  const trimmed = rawKey.trim();
  if (trimmed.length < 10) {
    throw new Error('Paste a complete Gemini API key from Google AI Studio.');
  }

  await SecureStore.setItemAsync(getSlotStorageId(slot), trimmed, SECURE_STORE_OPTIONS);
  if (slot === 1) {
    await SecureStore.deleteItemAsync(LEGACY_GEMINI_KEY_STORAGE_ID).catch(() => undefined);
  }

  consecutiveQuotaHits[slot] = 0;
  const masked = maskGeminiApiKey(trimmed);
  useGeminiKeyStore.getState().updateSlot(slot, {
    configured: true,
    maskedKey: masked,
    status: 'available',
    cooldownUntilMs: 0,
    lastError: null,
  });
  return masked;
}

export async function removeGeminiApiKeySlot(slot: GeminiKeySlot): Promise<void> {
  await SecureStore.deleteItemAsync(getSlotStorageId(slot));
  if (slot === 1) {
    await SecureStore.deleteItemAsync(LEGACY_GEMINI_KEY_STORAGE_ID).catch(() => undefined);
  }
  consecutiveQuotaHits[slot] = 0;
  useGeminiKeyStore.getState().updateSlot(slot, createEmptySlotState(slot));
}

export async function saveGeminiApiKey(rawKey: string): Promise<string> {
  return saveGeminiApiKeySlot(1, rawKey);
}

/** Clears all four API key slots and any legacy single-key entry. */
export async function removeGeminiApiKey(): Promise<void> {
  for (const slot of GEMINI_KEY_SLOTS) {
    await SecureStore.deleteItemAsync(getSlotStorageId(slot)).catch(() => undefined);
    consecutiveQuotaHits[slot] = 0;
  }
  await SecureStore.deleteItemAsync(LEGACY_GEMINI_KEY_STORAGE_ID).catch(() => undefined);
  useGeminiKeyStore.getState().setAllSlots(createInitialSlots());
}
