import { INVALID_KEY_MESSAGE, QUOTA_FRIENDLY_MESSAGE } from './cacheAndQuota';
import { AiServiceError } from './types';

interface GeminiStreamCandidateChunk {
  candidates?: {
    content?: { parts?: { text?: string }[] };
  }[];
  error?: { message?: string; status?: string };
}

export function parseGeminiHttpError(
  status: number,
  body: GeminiStreamCandidateChunk | null
): AiServiceError {
  const msg = body?.error?.message ?? '';
  const apiStatus = body?.error?.status ?? '';
  if (status === 429 || apiStatus === 'RESOURCE_EXHAUSTED') {
    return new AiServiceError('quota', QUOTA_FRIENDLY_MESSAGE);
  }
  if (
    status === 401 ||
    status === 403 ||
    msg.toLowerCase().includes('api key') ||
    msg.toLowerCase().includes('api_key_invalid')
  ) {
    return new AiServiceError('invalid_key', INVALID_KEY_MESSAGE);
  }
  return new AiServiceError('unknown', msg || `Gemini request failed (HTTP ${status}).`);
}

export function parseGeminiSseBuffer(raw: string): string {
  let combined = '';
  for (const line of raw.split('\n')) {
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
      const chunkText =
        chunk.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
      combined += chunkText;
    } catch {
      // Partial SSE frame; completed on subsequent progress event.
    }
  }
  return combined;
}

export function executeGeminiXhrStream(params: {
  url: string;
  apiKey: string;
  payloadJson: string;
  timeoutMs: number;
  onChunk: (accumulatedText: string) => void;
}): Promise<string> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    let lastEmitted = '';
    xhr.open('POST', params.url, true);
    xhr.timeout = params.timeoutMs;
    xhr.setRequestHeader('Content-Type', 'application/json');
    xhr.setRequestHeader('x-goog-api-key', params.apiKey);

    xhr.onprogress = () => {
      if (xhr.status >= 200 && xhr.status < 300 && xhr.responseText) {
        const text = parseGeminiSseBuffer(xhr.responseText);
        if (text && text !== lastEmitted) {
          lastEmitted = text;
          params.onChunk(text);
        }
      }
    };

    xhr.onload = () => {
      if (xhr.status < 200 || xhr.status >= 300) {
        let parsed: GeminiStreamCandidateChunk | null = null;
        try {
          parsed = JSON.parse(xhr.responseText) as GeminiStreamCandidateChunk;
        } catch {
          parsed = null;
        }
        reject(parseGeminiHttpError(xhr.status, parsed));
        return;
      }
      const finalText = parseGeminiSseBuffer(xhr.responseText || '') || lastEmitted;
      if (finalText && finalText !== lastEmitted) {
        params.onChunk(finalText);
      }
      resolve(finalText.trim());
    };

    xhr.ontimeout = () =>
      reject(new AiServiceError('timeout', 'AI took too long to respond. Please try again.'));
    xhr.onerror = () =>
      reject(new AiServiceError('offline', 'Network error while streaming response.'));

    xhr.send(params.payloadJson);
  });
}
