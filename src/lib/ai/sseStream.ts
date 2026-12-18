import { INVALID_KEY_MESSAGE, QUOTA_FRIENDLY_MESSAGE } from './cacheAndQuota';
import { AiServiceError } from './types';

export interface GeminiContentPart {
  text?: string;
  thought?: boolean;
}

export interface GeminiStreamCandidateChunk {
  candidates?: {
    content?: { parts?: GeminiContentPart[] };
    finishReason?: string;
  }[];
  error?: { code?: number; message?: string; status?: string };
}

/**
 * Extracts only user-visible answer text from Gemini parts, skipping internal
 * reasoning segments marked with `thought: true` (Gemini 2.5 / 3.x models).
 */
export function extractVisibleTextFromParts(parts?: readonly GeminiContentPart[]): string {
  if (!Array.isArray(parts) || parts.length === 0) {
    return '';
  }
  return parts
    .filter((part) => part.thought !== true && typeof part.text === 'string')
    .map((part) => part.text ?? '')
    .join('');
}

export function stripMarkdownJsonFences(raw: string): string {
  const trimmed = raw.trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  return fenced?.[1]?.trim() ?? trimmed;
}

export function parseGeminiHttpError(
  status: number,
  body: GeminiStreamCandidateChunk | null
): AiServiceError {
  const msg = body?.error?.message ?? '';
  const apiStatus = body?.error?.status ?? '';
  const lowerMsg = msg.toLowerCase();
  if (status === 429 || apiStatus === 'RESOURCE_EXHAUSTED') {
    return new AiServiceError('quota', QUOTA_FRIENDLY_MESSAGE);
  }
  if (
    status === 401 ||
    status === 403 ||
    lowerMsg.includes('api key') ||
    lowerMsg.includes('api_key_invalid') ||
    apiStatus === 'PERMISSION_DENIED'
  ) {
    return new AiServiceError('invalid_key', INVALID_KEY_MESSAGE);
  }
  if (status === 404 || apiStatus === 'NOT_FOUND') {
    return new AiServiceError(
      'unavailable',
      'Selected Gemini model is unavailable. Switch model or tap Reset to Default in Settings.'
    );
  }
  return new AiServiceError('unknown', msg || `Gemini request failed (HTTP ${status}).`);
}

export interface ParsedGeminiSseResult {
  text: string;
  streamError?: AiServiceError;
  finishReason?: string;
}

export function parseGeminiSseDetailed(raw: string): ParsedGeminiSseResult {
  let combined = '';
  let streamError: AiServiceError | undefined;
  let finishReason: string | undefined;

  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith('data:')) {
      continue;
    }
    const jsonSlice = trimmed.slice(5).trim();
    if (!jsonSlice || jsonSlice === '[DONE]') {
      continue;
    }
    try {
      const chunk = JSON.parse(jsonSlice) as GeminiStreamCandidateChunk;
      if (chunk.error) {
        streamError = parseGeminiHttpError(chunk.error.code ?? 400, chunk);
        continue;
      }
      const candidate = chunk.candidates?.[0];
      if (candidate?.finishReason) {
        finishReason = candidate.finishReason;
      }
      combined += extractVisibleTextFromParts(candidate?.content?.parts);
    } catch {
      // Partial SSE frame; completed on subsequent progress event.
    }
  }
  return { text: combined, streamError, finishReason };
}

export function parseGeminiSseBuffer(raw: string): string {
  return parseGeminiSseDetailed(raw).text;
}

export function executeGeminiXhrStream(params: {
  url: string;
  apiKey: string;
  payloadJson: string;
  timeoutMs: number;
  overallTimeoutMs?: number;
  onChunk: (accumulatedText: string) => void;
}): Promise<string> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    let lastEmitted = '';
    let settled = false;
    const idleTimeoutMs = params.timeoutMs;
    const overallTimeoutMs = Math.max(params.overallTimeoutMs ?? idleTimeoutMs * 3, idleTimeoutMs);

    let idleTimer: ReturnType<typeof setTimeout> | undefined;
    let overallTimer: ReturnType<typeof setTimeout> | undefined;

    const cleanup = () => {
      if (idleTimer) clearTimeout(idleTimer);
      if (overallTimer) clearTimeout(overallTimer);
    };

    const failWith = (err: AiServiceError) => {
      if (settled) return;
      settled = true;
      cleanup();
      try {
        xhr.abort();
      } catch {
        // Ignore abort errors
      }
      reject(err);
    };

    const resetIdleTimer = () => {
      if (idleTimer) clearTimeout(idleTimer);
      idleTimer = setTimeout(() => {
        failWith(new AiServiceError('timeout', 'AI took too long to respond. Please try again.'));
      }, idleTimeoutMs);
    };

    overallTimer = setTimeout(() => {
      failWith(new AiServiceError('timeout', 'AI response timed out before finishing.'));
    }, overallTimeoutMs);

    resetIdleTimer();

    xhr.open('POST', params.url, true);
    xhr.timeout = overallTimeoutMs;
    xhr.setRequestHeader('Content-Type', 'application/json');
    xhr.setRequestHeader('x-goog-api-key', params.apiKey);

    xhr.onprogress = () => {
      resetIdleTimer();
      if (xhr.status >= 200 && xhr.status < 300 && xhr.responseText) {
        const { text, streamError } = parseGeminiSseDetailed(xhr.responseText);
        if (streamError && !text) {
          failWith(streamError);
          return;
        }
        if (text && text !== lastEmitted) {
          lastEmitted = text;
          params.onChunk(text);
        }
      }
    };

    xhr.onload = () => {
      if (settled) return;
      if (xhr.status < 200 || xhr.status >= 300) {
        let parsed: GeminiStreamCandidateChunk | null = null;
        try {
          parsed = JSON.parse(xhr.responseText) as GeminiStreamCandidateChunk;
        } catch {
          parsed = null;
        }
        failWith(parseGeminiHttpError(xhr.status, parsed));
        return;
      }

      const detailed = parseGeminiSseDetailed(xhr.responseText || '');
      const finalText = detailed.text || lastEmitted;
      if (detailed.streamError && !finalText) {
        failWith(detailed.streamError);
        return;
      }
      if (finalText && finalText !== lastEmitted) {
        params.onChunk(finalText);
      }

      settled = true;
      cleanup();
      resolve(finalText.trim());
    };

    xhr.ontimeout = () =>
      failWith(new AiServiceError('timeout', 'AI took too long to respond. Please try again.'));
    xhr.onerror = () =>
      failWith(new AiServiceError('unknown', 'Streaming connection interrupted while contacting Gemini.'));

    xhr.send(params.payloadJson);
  });
}
