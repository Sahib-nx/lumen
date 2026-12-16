import { withTimeoutAndRetry } from '../network';

describe('withTimeoutAndRetry', () => {
  it('retries transient failures and succeeds on a later attempt', async () => {
    let attempts = 0;
    const result = await withTimeoutAndRetry(
      async () => {
        attempts += 1;
        if (attempts < 2) {
          throw new Error('temporary failure');
        }
        return 'ok';
      },
      { maxRetries: 3, baseDelayMs: 5, timeoutMs: 500 }
    );
    expect(result).toBe('ok');
    expect(attempts).toBe(2);
  });
});
