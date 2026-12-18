import { appStorage } from '@/lib/storage';
import { TimeoutError } from '@/lib/utils/network';

import { AiServiceError } from './types';

const RATE_LIMIT_KEY = 'lumen:ai:rate_window';
const CACHE_PREFIX = 'lumen:ai:cache:';
const DEFAULT_WINDOW_MS = 60_000;
const DEFAULT_MAX_CALLS_PER_WINDOW = 12;
const DEFAULT_CACHE_TTL_MS = 1000 * 60 * 60 * 24;

export const QUOTA_FRIENDLY_MESSAGE = 'AI is resting, try again in a minute';
export const MISSING_KEY_MESSAGE = 'Connect your free Gemini key to use Luma AI.';
export const INVALID_KEY_MESSAGE = 'Your Gemini API key looks invalid or revoked. Check it in Settings.';

interface CachedEnvelope<T> {
  value: T;
  storedAt: number;
}

export function hashAiInput(raw: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < raw.length; i += 1) {
    hash ^= raw.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16);
}

export function getCachedAiValue<T>(key: string, ttlMs = DEFAULT_CACHE_TTL_MS): T | null {
  const serialized = appStorage.getString(`${CACHE_PREFIX}${key}`);
  if (!serialized) {
    return null;
  }
  try {
    const parsed = JSON.parse(serialized) as CachedEnvelope<T>;
    if (typeof parsed.storedAt !== 'number' || Date.now() - parsed.storedAt > ttlMs) {
      appStorage.remove(`${CACHE_PREFIX}${key}`);
      return null;
    }
    return parsed.value;
  } catch {
    appStorage.remove(`${CACHE_PREFIX}${key}`);
    return null;
  }
}

export function setCachedAiValue<T>(key: string, value: T): void {
  const envelope: CachedEnvelope<T> = { value, storedAt: Date.now() };
  appStorage.setString(`${CACHE_PREFIX}${key}`, JSON.stringify(envelope));
}

export function checkAndRecordAiRateLimit(
  maxCalls = DEFAULT_MAX_CALLS_PER_WINDOW,
  windowMs = DEFAULT_WINDOW_MS
): void {
  const now = Date.now();
  const raw = appStorage.getString(RATE_LIMIT_KEY);
  let timestamps: number[] = [];

  if (raw) {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        timestamps = parsed.filter(
          (item): item is number => typeof item === 'number' && now - item < windowMs
        );
      }
    } catch {
      timestamps = [];
    }
  }

  if (timestamps.length >= maxCalls) {
    throw new AiServiceError('quota', QUOTA_FRIENDLY_MESSAGE);
  }

  timestamps.push(now);
  appStorage.setString(RATE_LIMIT_KEY, JSON.stringify(timestamps));
}

export function resetAiRateLimit(): void {
  appStorage.remove(RATE_LIMIT_KEY);
}

export function isQuotaError(error: unknown): boolean {
  if (error instanceof AiServiceError && error.kind === 'quota') {
    return true;
  }
  const text = extractErrorText(error).toLowerCase();
  return (
    text.includes('429') ||
    text.includes('resource_exhausted') ||
    text.includes('resource-exhausted') ||
    text.includes('quota') ||
    text.includes('rate limit') ||
    text.includes('too many requests')
  );
}

export function isNonRetryableAiError(error: unknown): boolean {
  if (error instanceof AiServiceError) {
    return (
      error.kind === 'quota' ||
      error.kind === 'missing_key' ||
      error.kind === 'invalid_key' ||
      error.kind === 'unavailable' ||
      error.kind === 'offline'
    );
  }
  return isQuotaError(error);
}

export function mapToAiServiceError(error: unknown): AiServiceError {
  if (error instanceof AiServiceError) {
    return error;
  }
  if (isQuotaError(error)) {
    return new AiServiceError('quota', QUOTA_FRIENDLY_MESSAGE);
  }
  if (error instanceof TimeoutError) {
    return new AiServiceError('timeout', 'AI took too long to respond. Please try again.');
  }

  const text = extractErrorText(error);
  const lower = text.toLowerCase();
  if (
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('permission_denied') ||
    lower.includes('http 401') ||
    lower.includes('http 403')
  ) {
    return new AiServiceError('invalid_key', INVALID_KEY_MESSAGE);
  }
  if (
    lower.includes('network') ||
    lower.includes('offline') ||
    lower.includes('unable to resolve') ||
    lower.includes('failed to fetch')
  ) {
    return new AiServiceError('offline', 'You are offline. Requests will resume once connected.');
  }
  if (lower.includes('json') || lower.includes('schema') || lower.includes('zod')) {
    return new AiServiceError('validation', 'AI gave an unexpected format. Please try again.');
  }

  return new AiServiceError('unknown', text || 'Something went wrong with Gemini. Please try again.');
}

function extractErrorText(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  if (typeof error === 'string') {
    return error;
  }
  return '';
}
