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
import { getGeminiApiKey } from './keyStore';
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
}

/**
 * Verifies the API key currently stored in SecureStore through the production assistant request path.
 */
export async function testSavedGeminiKey(): Promise<void> {
  const storedKey = await getGeminiApiKey();
  if (!storedKey) {
    throw new AiServiceError('missing_key', MISSING_KEY_MESSAGE);
  }
  await testGeminiApiKey(storedKey);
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
 * Generates and strictly Zod-validates structured JSON from Gemini REST API using the user's BYOK key.
 */
export async function generateStructuredJson<T>(request: StructuredAiRequest<T>): Promise<T> {
  if (request.cacheKey) {
    const cached = getCachedAiValue<T>(request.cacheKey, request.cacheTtlMs);
    if (cached !== null) {
      return cached;
    }
  }

  const apiKey = await getGeminiApiKey();
  if (!apiKey) {
    throw new AiServiceError('missing_key', MISSING_KEY_MESSAGE);
  }

  await assertDeviceOnline();
  checkAndRecordAiRateLimit();

  const model = getSelectedGeminiModel();
  const normalizedParts: GeminiRestPart[] = request.parts.map((part) =>
    typeof part === 'string' ? { text: part } : part
  );

  const validated = await executeWithBackoff(async () => {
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
  });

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
 * Streams a Gemini response via SSE (`alt=sse`) using the user's BYOK x-goog-api-key header,
 * falling back cleanly to standard `:generateContent` if XHR SSE fails on Android.
 */
export async function streamAiText(request: StreamTextRequest): Promise<string> {
  const apiKey = await getGeminiApiKey();
  if (!apiKey) {
    throw new AiServiceError('missing_key', MISSING_KEY_MESSAGE);
  }

  await assertDeviceOnline();
  checkAndRecordAiRateLimit();

  const model = getSelectedGeminiModel();
  const payload: GeminiGeneratePayload = {
    systemInstruction: { parts: [{ text: request.systemInstruction }] },
    contents: [{ role: 'user', parts: [{ text: request.prompt }] }],
  };
  const sseUrl = `${GEMINI_API_BASE}/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`;
  const payloadJson = JSON.stringify(payload);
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
}
