import NetInfo from '@react-native-community/netinfo';
import type { z } from 'zod';

import { fetchWithTimeout, withTimeout } from '@/lib/utils/network';

import {
  checkAndRecordAiRateLimit,
  getCachedAiValue,
  isNonRetryableAiError,
  mapToAiServiceError,
  MISSING_KEY_MESSAGE,
  setCachedAiValue,
} from './cacheAndQuota';
import { getSelectedGeminiModel } from './config';
import {
  type GeminiKeySlot,
  GEMINI_ALL_KEYS_EXHAUSTED_MESSAGE,
  getGeminiApiKeyForSlot,
  getNextGeminiKeyCandidate,
  markGeminiKeyAvailable,
  markGeminiKeyInvalid,
  markGeminiKeyQuotaExhausted,
  markGeminiKeyTesting,
  redactGeminiSecret,
  resolveNoEligibleKeyError,
  useGeminiKeyStore,
} from './keyStore';
import type { GeminiSchemaNode } from './schemas';
import {
  executeGeminiXhrStream,
  extractVisibleTextFromParts,
  type GeminiContentPart,
  parseGeminiHttpError,
  stripMarkdownJsonFences,
} from './sseStream';
import { AiServiceError, type GeminiRestPart } from './types';

const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';
const AI_TIMEOUT_MS = 20_000;
const STREAM_IDLE_TIMEOUT_MS = 20_000;
const STREAM_OVERALL_TIMEOUT_MS = 45_000;
const AI_MAX_RETRIES = 2;
const AI_BASE_DELAY_MS = 500;
const MAX_KEY_FALLBACK_ATTEMPTS = 4;

interface GeminiGeneratePayload {
  systemInstruction?: { parts: [{ text: string }] };
  contents: { role: 'user'; parts: GeminiRestPart[] }[];
  generationConfig?: {
    responseMimeType?: string;
    responseSchema?: GeminiSchemaNode;
    maxOutputTokens?: number;
  };
}

interface GeminiCandidateResponse {
  candidates?: {
    content?: { parts?: GeminiContentPart[] };
    finishReason?: string;
  }[];
  error?: { code?: number; message?: string; status?: string };
}

async function assertDeviceOnline(): Promise<void> {
  const state = await NetInfo.fetch();
  if (state.isConnected === false || state.isInternetReachable === false) {
    throw new AiServiceError('offline', 'You are offline. Requests will resume when back online.');
  }
}

async function executeWithBackoff<T>(
  operation: () => Promise<T>,
  timeoutMs: number = AI_TIMEOUT_MS
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt < AI_MAX_RETRIES; attempt += 1) {
    try {
      return await withTimeout(operation(), timeoutMs);
    } catch (error: unknown) {
      lastError = error;
      if (isNonRetryableAiError(error)) {
        throw mapToAiServiceError(error);
      }
      if (attempt < AI_MAX_RETRIES - 1) {
        const delayMs = AI_BASE_DELAY_MS * Math.pow(2, attempt);
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
    }
  }
  throw mapToAiServiceError(lastError);
}

/**
 * Shared key-fallback executor for all Gemini REST callers.
 * - Selects configured, healthy keys in strict order (1 -> 2 -> 3 -> 4).
 * - Rotates ONLY on genuine `quota` errors (marking the slot with bounded cooldown).
 * - Marks `invalid_key` slots invalid without retrying or rotating.
 * - Never rotates on network, offline, validation, malformed, model-unavailable, or server errors.
 * - Redacts any secret strings from thrown error messages.
 */
async function executeWithKeyFallback<T>(
  operation: (apiKey: string, slot: GeminiKeySlot) => Promise<T>
): Promise<T> {
  const attemptedSlots: GeminiKeySlot[] = [];
  let sawQuotaFailure = false;

  for (let round = 0; round < MAX_KEY_FALLBACK_ATTEMPTS; round += 1) {
    const candidate = await getNextGeminiKeyCandidate({ excludeSlots: attemptedSlots });
    if (!candidate) {
      if (attemptedSlots.length === 0) {
        throw await resolveNoEligibleKeyError();
      }
      if (sawQuotaFailure) {
        throw new AiServiceError('quota', GEMINI_ALL_KEYS_EXHAUSTED_MESSAGE);
      }
      throw await resolveNoEligibleKeyError();
    }

    attemptedSlots.push(candidate.slot);
    try {
      const result = await operation(candidate.apiKey, candidate.slot);
      markGeminiKeyAvailable(candidate.slot);
      return result;
    } catch (error: unknown) {
      const mapped = mapToAiServiceError(error);
      const safeMessage = redactGeminiSecret(mapped.message, candidate.apiKey);
      const safeError = new AiServiceError(mapped.kind, safeMessage);

      if (safeError.kind === 'quota') {
        sawQuotaFailure = true;
        markGeminiKeyQuotaExhausted(candidate.slot, Date.now(), safeMessage);
        continue;
      }

      if (safeError.kind === 'invalid_key') {
        markGeminiKeyInvalid(candidate.slot, safeMessage);
        throw safeError;
      }

      throw safeError;
    }
  }

  throw sawQuotaFailure
    ? new AiServiceError('quota', GEMINI_ALL_KEYS_EXHAUSTED_MESSAGE)
    : await resolveNoEligibleKeyError();
}

async function postGeminiGenerate(
  apiKey: string,
  model: string,
  payload: GeminiGeneratePayload
): Promise<string> {
  const url = `${GEMINI_API_BASE}/${encodeURIComponent(model)}:generateContent`;
  const response = await fetchWithTimeout(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey,
    },
    body: JSON.stringify(payload),
    timeoutMs: AI_TIMEOUT_MS,
    timeoutMessage: 'Gemini took too long to respond. Please try again.',
  });

  const parsed = (await response.json().catch(() => null)) as GeminiCandidateResponse | null;
  if (!response.ok) {
    throw parseGeminiHttpError(response.status, parsed);
  }

  const candidate = parsed?.candidates?.[0];
  const text = extractVisibleTextFromParts(candidate?.content?.parts);
  if (!text.trim()) {
    const finish = candidate?.finishReason;
    if (finish === 'SAFETY' || finish === 'PROHIBITED_CONTENT' || finish === 'BLOCKLIST') {
      throw new AiServiceError(
        'validation',
        'Gemini withheld this response for safety rules. Try rephrasing your note.'
      );
    }
    if (finish === 'MAX_TOKENS') {
      throw new AiServiceError(
        'validation',
        'Gemini reached its output limit before finishing. Please try a shorter request.'
      );
    }
    throw new AiServiceError('validation', 'Gemini returned an empty response.');
  }
  return text;
}

const KEY_VERIFY_SCHEMA: GeminiSchemaNode = {
  type: 'OBJECT',
  required: ['status'],
  properties: {
    status: { type: 'STRING' },
  },
};

/**
 * Validates a user-supplied Gemini API key against the same selected model,
 * systemInstruction, and structured JSON responseSchema path used by Lumen AI features.
 */
export async function testGeminiApiKey(candidateKey: string): Promise<void> {
  const trimmed = candidateKey.trim();
  if (!trimmed) {
    throw new AiServiceError('missing_key', MISSING_KEY_MESSAGE);
  }
  await assertDeviceOnline();

  const model = getSelectedGeminiModel();
  try {
    await executeWithBackoff(async () => {
      const raw = await postGeminiGenerate(trimmed, model, {
        systemInstruction: {
          parts: [{ text: 'Respond strictly as JSON matching the schema.' }],
        },
        contents: [{ role: 'user', parts: [{ text: 'Set status to ok.' }] }],
        generationConfig: {
          responseMimeType: 'application/json',
          responseSchema: KEY_VERIFY_SCHEMA,
          maxOutputTokens: 64,
        },
      });
      const parsed = JSON.parse(stripMarkdownJsonFences(raw)) as { status?: unknown };
      if (!parsed || typeof parsed.status !== 'string' || parsed.status.trim().length === 0) {
        throw new AiServiceError('validation', 'Gemini structured response check failed.');
      }
    });
  } catch (error: unknown) {
    const mapped = mapToAiServiceError(error);
    throw new AiServiceError(mapped.kind, redactGeminiSecret(mapped.message, trimmed));
  }
}

/**
 * Tests one specific configured key slot and updates its status badge cleanly
 * (`testing` -> `available` | `quota_exhausted` | `invalid`).
 */
export async function testGeminiApiKeySlot(slot: GeminiKeySlot): Promise<void> {
  const storedKey = await getGeminiApiKeyForSlot(slot);
  if (!storedKey) {
    throw new AiServiceError('missing_key', MISSING_KEY_MESSAGE);
  }
  const previousState = useGeminiKeyStore.getState().slots[slot];
  markGeminiKeyTesting(slot);
  try {
    await testGeminiApiKey(storedKey);
    markGeminiKeyAvailable(slot);
  } catch (error: unknown) {
    const mapped = mapToAiServiceError(error);
    const safeMessage = redactGeminiSecret(mapped.message, storedKey);
    if (mapped.kind === 'quota') {
      markGeminiKeyQuotaExhausted(slot, Date.now(), safeMessage);
    } else if (mapped.kind === 'invalid_key') {
      markGeminiKeyInvalid(slot, safeMessage);
    } else {
      // Restore prior status on transient network/offline/server errors.
      useGeminiKeyStore.getState().updateSlot(slot, {
        status: previousState.status === 'testing' ? 'available' : previousState.status,
        cooldownUntilMs: previousState.cooldownUntilMs,
        lastError: previousState.lastError,
      });
    }
    throw new AiServiceError(mapped.kind, safeMessage);
  }
}

/**
 * Verifies the primary saved API key slot (or first configured eligible key).
 */
export async function testSavedGeminiKey(): Promise<void> {
  const candidate = await getNextGeminiKeyCandidate();
  if (!candidate) {
    throw await resolveNoEligibleKeyError();
  }
  await testGeminiApiKeySlot(candidate.slot);
}

export interface StructuredAiRequest<T> {
  cacheKey?: string;
  cacheTtlMs?: number;
  systemInstruction: string;
  responseSchema: GeminiSchemaNode;
  parts: (string | GeminiRestPart)[];
  validator: z.ZodType<T>;
}

/**
 * Generates and strictly Zod-validates structured JSON from Gemini REST API using
 * the shared 4-key resolver with quota-only automatic fallback.
 */
export async function generateStructuredJson<T>(request: StructuredAiRequest<T>): Promise<T> {
  if (request.cacheKey) {
    const cached = getCachedAiValue<T>(request.cacheKey, request.cacheTtlMs);
    if (cached !== null) {
      return cached;
    }
  }

  await assertDeviceOnline();
  checkAndRecordAiRateLimit();

  const model = getSelectedGeminiModel();
  const normalizedParts: GeminiRestPart[] = request.parts.map((part) =>
    typeof part === 'string' ? { text: part } : part
  );

  const validated = await executeWithKeyFallback(async (apiKey) =>
    executeWithBackoff(async () => {
      const rawText = await postGeminiGenerate(apiKey, model, {
        systemInstruction: { parts: [{ text: request.systemInstruction }] },
        contents: [{ role: 'user', parts: normalizedParts }],
        generationConfig: {
          responseMimeType: 'application/json',
          responseSchema: request.responseSchema,
        },
      });
      const parsedJson: unknown = JSON.parse(stripMarkdownJsonFences(rawText));
      return request.validator.parse(parsedJson);
    })
  );

  if (request.cacheKey) {
    setCachedAiValue(request.cacheKey, validated);
  }
  return validated;
}

export interface StreamTextRequest {
  systemInstruction: string;
  prompt: string;
  onChunk: (accumulatedText: string) => void;
}

/**
 * Streams a Gemini response via SSE (`alt=sse`) using the shared 4-key resolver
 * with quota-only automatic fallback, falling back to `:generateContent` if XHR SSE fails.
 */
export async function streamAiText(request: StreamTextRequest): Promise<string> {
  await assertDeviceOnline();
  checkAndRecordAiRateLimit();

  const model = getSelectedGeminiModel();
  const payload: GeminiGeneratePayload = {
    systemInstruction: { parts: [{ text: request.systemInstruction }] },
    contents: [{ role: 'user', parts: [{ text: request.prompt }] }],
  };
  const sseUrl = `${GEMINI_API_BASE}/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`;
  const payloadJson = JSON.stringify(payload);

  return executeWithKeyFallback(async (apiKey) => {
    let streamedAnyChunk = false;

    try {
      const streamed = await executeGeminiXhrStream({
        url: sseUrl,
        apiKey,
        payloadJson,
        timeoutMs: STREAM_IDLE_TIMEOUT_MS,
        overallTimeoutMs: STREAM_OVERALL_TIMEOUT_MS,
        onChunk: (text) => {
          if (text.trim().length > 0) {
            streamedAnyChunk = true;
          }
          request.onChunk(text);
        },
      });
      if (streamed.trim().length > 0) {
        return streamed;
      }
    } catch (error: unknown) {
      const mapped = mapToAiServiceError(error);
      if (isNonRetryableAiError(mapped) || streamedAnyChunk) {
        throw mapped;
      }
    }

    const fallbackText = await executeWithBackoff(() =>
      postGeminiGenerate(apiKey, model, payload)
    );
    const trimmedFallback = fallbackText.trim();
    request.onChunk(trimmedFallback);
    return trimmedFallback;
  });
}
