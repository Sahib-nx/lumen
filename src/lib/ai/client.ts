import NetInfo from '@react-native-community/netinfo';
import {
  getGenerativeModel,
  type GenerateContentStreamResult,
  type ObjectSchema,
  type Part,
} from '@react-native-firebase/ai';
import type { z } from 'zod';

import { requireFirebaseServices } from '@/lib/firebase';
import { withTimeout } from '@/lib/utils/network';

import {
  checkAndRecordAiRateLimit,
  getCachedAiValue,
  isQuotaError,
  mapToAiServiceError,
  setCachedAiValue,
} from './cacheAndQuota';
import { AiServiceError } from './types';

const AI_TIMEOUT_MS = 15_000;
const AI_MAX_RETRIES = 3;
const AI_BASE_DELAY_MS = 600;

export interface StructuredAiRequest<T> {
  cacheKey?: string;
  cacheTtlMs?: number;
  systemInstruction: string;
  responseSchema: ObjectSchema;
  parts: (string | Part)[];
  validator: z.ZodType<T>;
}

async function assertDeviceOnline(): Promise<void> {
  const state = await NetInfo.fetch();
  if (state.isConnected === false || state.isInternetReachable === false) {
    throw new AiServiceError('offline', 'You are offline. AI requests will resume when back online.');
  }
}

async function executeWithBackoff<T>(operation: () => Promise<T>): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt < AI_MAX_RETRIES; attempt += 1) {
    try {
      return await withTimeout(operation(), AI_TIMEOUT_MS);
    } catch (error: unknown) {
      lastError = error;
      if (isQuotaError(error)) {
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
 * Generates and strictly Zod-validates structured JSON from Gemini via Firebase AI Logic.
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

  const { ai, config } = requireFirebaseServices();
  const model = getGenerativeModel(ai, {
    model: config.geminiModel,
    systemInstruction: request.systemInstruction,
    generationConfig: {
      responseMimeType: 'application/json',
      responseSchema: request.responseSchema,
    },
  });

  const validated = await executeWithBackoff(async () => {
    const result = await model.generateContent(request.parts);
    const rawText = result.response.text();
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
}

/**
 * Streams a natural language AI Coach response from Gemini via Firebase AI Logic.
 */
export async function startAiTextStream(
  request: StreamTextRequest
): Promise<GenerateContentStreamResult> {
  await assertDeviceOnline();
  checkAndRecordAiRateLimit();

  const { ai, config } = requireFirebaseServices();
  const model = getGenerativeModel(ai, {
    model: config.geminiModel,
    systemInstruction: request.systemInstruction,
  });

  try {
    return await executeWithBackoff(() => model.generateContentStream(request.prompt));
  } catch (error: unknown) {
    throw mapToAiServiceError(error);
  }
}
