import NetInfo from '@react-native-community/netinfo';
import type { z } from 'zod';

import { withTimeout } from '@/lib/utils/network';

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
import { executeGeminiXhrStream, parseGeminiHttpError } from './sseStream';
import { AiServiceError, type GeminiRestPart } from './types';

const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';
const AI_TIMEOUT_MS = 15_000;
const AI_MAX_RETRIES = 3;
const AI_BASE_DELAY_MS = 600;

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
    content?: { parts?: { text?: string }[] };
  }[];
  error?: { message?: string; status?: string };
}

async function assertDeviceOnline(): Promise<void> {
  const state = await NetInfo.fetch();
  if (state.isConnected === false || state.isInternetReachable === false) {
    throw new AiServiceError('offline', 'You are offline. Requests will resume when back online.');
  }
}

async function executeWithBackoff<T>(operation: () => Promise<T>): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt < AI_MAX_RETRIES; attempt += 1) {
    try {
      return await withTimeout(operation(), AI_TIMEOUT_MS);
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
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-goog-api-key': apiKey,
    },
    body: JSON.stringify(payload),
  });

  const parsed = (await response.json().catch(() => null)) as GeminiCandidateResponse | null;
  if (!response.ok) {
    throw parseGeminiHttpError(response.status, parsed);
  }

  const text = parsed?.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
  if (!text) {
    throw new AiServiceError('validation', 'Gemini returned an empty response.');
  }
  return text;
}

/**
 * Validates a user-supplied Gemini API key via x-goog-api-key header.
 */
export async function testGeminiApiKey(candidateKey: string): Promise<void> {
  const trimmed = candidateKey.trim();
  if (!trimmed) {
    throw new AiServiceError('missing_key', MISSING_KEY_MESSAGE);
  }
  await assertDeviceOnline();

  const model = getSelectedGeminiModel();
  try {
    await withTimeout(
      postGeminiGenerate(trimmed, model, {
        contents: [{ role: 'user', parts: [{ text: 'Reply with OK' }] }],
        generationConfig: { maxOutputTokens: 8 },
      }),
      AI_TIMEOUT_MS
    );
  } catch (error: unknown) {
    throw mapToAiServiceError(error);
  }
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
    const parsedJson: unknown = JSON.parse(rawText);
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
 * Streams a Gemini response via SSE (`alt=sse`) using the user's BYOK x-goog-api-key header.
 */
export async function streamAiText(request: StreamTextRequest): Promise<string> {
  const apiKey = await getGeminiApiKey();
  if (!apiKey) {
    throw new AiServiceError('missing_key', MISSING_KEY_MESSAGE);
  }

  await assertDeviceOnline();
  checkAndRecordAiRateLimit();

  const model = getSelectedGeminiModel();
  const url = `${GEMINI_API_BASE}/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`;
  const payloadJson = JSON.stringify({
    systemInstruction: { parts: [{ text: request.systemInstruction }] },
    contents: [{ role: 'user', parts: [{ text: request.prompt }] }],
  });

  return executeWithBackoff(() =>
    executeGeminiXhrStream({
      url,
      apiKey,
      payloadJson,
      timeoutMs: AI_TIMEOUT_MS,
      onChunk: request.onChunk,
    })
  );
}
