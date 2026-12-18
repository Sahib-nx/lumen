export interface RetryOptions {
  timeoutMs?: number;
  maxRetries?: number;
  baseDelayMs?: number;
}

export class TimeoutError extends Error {
  constructor(message = 'Request timed out before the server responded. Please try again.') {
    super(message);
    this.name = 'TimeoutError';
  }
}

export class RequestAbortedError extends Error {
  constructor(message = 'Request was cancelled.') {
    super(message);
    this.name = 'RequestAbortedError';
  }
}

export interface FetchWithTimeoutInit extends RequestInit {
  timeoutMs?: number;
  timeoutMessage?: string;
}

/**
 * Runs fetch() with an AbortController-backed timeout and optional external cancellation signal
 * so stalled Android HTTP requests actually abort instead of continuing in the background.
 */
export async function fetchWithTimeout(
  input: string,
  init: FetchWithTimeoutInit = {}
): Promise<Response> {
  const { timeoutMs = 15_000, timeoutMessage, signal: externalSignal, ...fetchInit } = init;

  if (externalSignal?.aborted) {
    throw new RequestAbortedError();
  }

  const controller = new AbortController();
  let timedOut = false;
  let externallyAborted = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const onExternalAbort = () => {
    externallyAborted = true;
    controller.abort();
  };

  if (externalSignal) {
    externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }

  const abortRacePromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
      reject(new TimeoutError(timeoutMessage));
    }, timeoutMs);

    if (externalSignal) {
      externalSignal.addEventListener('abort', () => reject(new RequestAbortedError()), {
        once: true,
      });
    }
  });

  try {
    return await Promise.race([
      fetch(input, { ...fetchInit, signal: controller.signal }),
      abortRacePromise,
    ]);
  } catch (error: unknown) {
    if (externallyAborted || externalSignal?.aborted) {
      throw new RequestAbortedError();
    }
    if (timedOut || (error instanceof Error && error.name === 'AbortError' && !externallyAborted)) {
      throw error instanceof TimeoutError ? error : new TimeoutError(timeoutMessage);
    }
    throw error;
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}

/**
 * Runs an async operation with a strict timeout (default 15s).
 */
export async function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs = 15000,
  timeoutMessage?: string
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new TimeoutError(timeoutMessage)), timeoutMs);
  });

  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}

/**
 * Runs an async operation with timeout (15s default) and exponential backoff retries (up to 3 tries).
 */
export async function withTimeoutAndRetry<T>(
  operation: () => Promise<T>,
  options: RetryOptions = {}
): Promise<T> {
  const timeoutMs = options.timeoutMs ?? 15000;
  const maxRetries = options.maxRetries ?? 3;
  const baseDelayMs = options.baseDelayMs ?? 500;

  let lastError: unknown;

  for (let attempt = 0; attempt < maxRetries; attempt += 1) {
    try {
      return await withTimeout(operation(), timeoutMs);
    } catch (error: unknown) {
      lastError = error;
      if (attempt < maxRetries - 1) {
        const delay = baseDelayMs * Math.pow(2, attempt);
        await new Promise((resolve) => setTimeout(resolve, delay));
      }
    }
  }

  throw lastError;
}
