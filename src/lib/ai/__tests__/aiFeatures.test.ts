import { tryParseLocalLearnedExpense } from '@/features/ai-log/magicLogApi';
import { buildCompactCoachContext } from '@/features/coach/coachContext';
import {
  buildMagicLogGeminiSchema,
  checkAndRecordAiRateLimit,
  DEFAULT_GEMINI_MODEL,
  flushAiOfflineQueue,
  generateStructuredJson,
  getCachedAiValue,
  getGeminiApiKey,
  getSelectedGeminiModel,
  hashAiInput,
  MagicLogOutputSchema,
  mapToAiServiceError,
  maskGeminiApiKey,
  matchKnownMerchantInText,
  MISSING_KEY_MESSAGE,
  QUOTA_FRIENDLY_MESSAGE,
  ReceiptScanOutputSchema,
  removeGeminiApiKey,
  resetAiRateLimit,
  resetSelectedGeminiModel,
  saveGeminiApiKey,
  setCachedAiValue,
  setSelectedGeminiModel,
  streamAiText,
  testGeminiApiKey,
  testSavedGeminiKey,
  useAiQueueStore,
  useGeminiKeyStore,
} from '@/lib/ai';
import { extractVisibleTextFromParts, parseGeminiSseBuffer } from '@/lib/ai/sseStream';
import { TimeoutError } from '@/lib/utils/network';
import type { Budget, Category, Goal, MonthlySummary, UserProfile } from '@/types/finance';

const SAMPLE_CATEGORIES: Category[] = [
  { id: 'food', name: 'Food', emoji: '🍔', color: '#0F5C55', isDefault: true, sortOrder: 1 },
  { id: 'transport', name: 'Transport', emoji: '🚕', color: '#3A7D76', isDefault: true, sortOrder: 2 },
  { id: 'income', name: 'Income', emoji: '💼', color: '#0F5C55', isDefault: true, sortOrder: 3 },
  { id: 'other', name: 'Other', emoji: '✨', color: '#5E706D', isDefault: true, sortOrder: 4 },
];

describe('Phase 4.1 BYOK Gemini, quota, keyStore, memory, offline queue, and coach context', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(async () => {
    resetAiRateLimit();
    resetSelectedGeminiModel();
    useAiQueueStore.setState({ entries: [] });
    await removeGeminiApiKey();
    globalThis.fetch = originalFetch;
  });

  test('stores BYOK key only in SecureStore, masks UI display to last 4 chars, and deletes cleanly', async () => {
    expect(useGeminiKeyStore.getState().hasKey).toBe(false);
    const masked = await saveGeminiApiKey('AIzaSyTestExampleKey9876');
    expect(masked).toBe('••••9876');
    expect(maskGeminiApiKey('AIzaSyTestExampleKey9876')).toBe('••••9876');
    expect(useGeminiKeyStore.getState().hasKey).toBe(true);
    expect(useGeminiKeyStore.getState().maskedKey).toBe('••••9876');
    expect(await getGeminiApiKey()).toBe('AIzaSyTestExampleKey9876');

    await removeGeminiApiKey();
    expect(useGeminiKeyStore.getState().hasKey).toBe(false);
    expect(await getGeminiApiKey()).toBeNull();
  });

  test('reads default model from config and allows overriding cleanly', () => {
    expect(getSelectedGeminiModel()).toBe(DEFAULT_GEMINI_MODEL);
    setSelectedGeminiModel('gemini-2.5-flash-lite');
    expect(getSelectedGeminiModel()).toBe('gemini-2.5-flash-lite');
  });

  test('sends BYOK key strictly via x-goog-api-key header (never query param) and validates JSON', async () => {
    await expect(
      generateStructuredJson({
        systemInstruction: 'Parse',
        responseSchema: buildMagicLogGeminiSchema(),
        parts: ['coffee 180'],
        validator: MagicLogOutputSchema,
      })
    ).rejects.toThrow(MISSING_KEY_MESSAGE);

    await saveGeminiApiKey('AIzaSyHeaderTest1234');
    const mockFetch = jest.fn(async (url: string, init?: RequestInit) => {
      expect(url).not.toContain('AIzaSyHeaderTest1234');
      expect((init?.headers as Record<string, string>)['x-goog-api-key']).toBe('AIzaSyHeaderTest1234');
      return {
        ok: true,
        status: 200,
        json: async () => ({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      items: [
                        {
                          amountMajor: 180,
                          type: 'expense',
                          categoryId: 'food',
                          merchant: 'Blue Tokai',
                          dateIso: '2026-12-16',
                          note: 'coffee 180',
                          confidence: 0.94,
                        },
                      ],
                    }),
                  },
                ],
              },
            },
          ],
        }),
      } as unknown as Response;
    });
    globalThis.fetch = mockFetch as unknown as typeof fetch;

    const result = await generateStructuredJson({
      systemInstruction: 'Parse',
      responseSchema: buildMagicLogGeminiSchema(),
      parts: ['coffee 180'],
      validator: MagicLogOutputSchema,
    });
    expect(result.items[0]?.merchant).toBe('Blue Tokai');
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  test('validates structured schemas, rate limits, MMKV cache, and quota/401 mapping', () => {
    const validReceipt = ReceiptScanOutputSchema.parse({
      merchant: 'Blue Tokai',
      dateIso: '2026-12-16',
      totalMajor: 420,
      taxMajor: 20,
      lineItems: [{ name: 'Iced Latte', amountMajor: 400 }],
      suggestedCategoryId: 'food',
      note: 'Coffee receipt',
      confidence: 0.95,
    });
    expect(validReceipt.totalMajor).toBe(420);

    for (let i = 0; i < 3; i += 1) {
      checkAndRecordAiRateLimit(3, 60_000);
    }
    expect(() => checkAndRecordAiRateLimit(3, 60_000)).toThrow(QUOTA_FRIENDLY_MESSAGE);
    expect(mapToAiServiceError(new Error('HTTP 429 RESOURCE_EXHAUSTED')).kind).toBe('quota');
    expect(mapToAiServiceError(new Error('HTTP 403 API_KEY_INVALID')).kind).toBe('invalid_key');
    expect(mapToAiServiceError(new TimeoutError()).kind).toBe('timeout');

    const key = `magic_${hashAiInput('spent 240 on biryani')}`;
    setCachedAiValue(key, ['biryani']);
    expect(getCachedAiValue<string[]>(key)).toEqual(['biryani']);
  });

  test('skips AI categorization when merchant exists in merchantMemory and flushes offline queue', async () => {
    const memory = { blue_tokai: 'food', uber: 'transport' };
    expect(matchKnownMerchantInText('Paid 180 at Blue Tokai kal', SAMPLE_CATEGORIES, memory)).toEqual({
      merchant: 'Blue Tokai',
      categoryId: 'food',
    });

    const fixedNow = new Date(2026, 11, 16, 12, 0, 0);
    const localParsed = tryParseLocalLearnedExpense('Paid 180 at Blue Tokai yesterday', SAMPLE_CATEGORIES, memory, fixedNow);
    expect(localParsed?.categoryId).toBe('food');
    expect(localParsed?.account).toBe('bank');
    expect(localParsed?.learnedFromMemory).toBe(true);

    const cashParsed = tryParseLocalLearnedExpense('Paid 180 at Blue Tokai cash', SAMPLE_CATEGORIES, memory, fixedNow);
    expect(cashParsed?.account).toBe('cash');

    const withdrewParsed = tryParseLocalLearnedExpense('withdrew 2000', SAMPLE_CATEGORIES, memory, fixedNow);
    expect(withdrewParsed).toMatchObject({
      amountMajor: 2000,
      type: 'transfer',
      account: 'bank',
      categoryId: 'transfer',
    });

    const entry = useAiQueueStore.getState().enqueue('chai 40', 'text');
    const processed = await flushAiOfflineQueue(SAMPLE_CATEGORIES, async () => [
      { amountMajor: 40, type: 'expense', categoryId: 'food', merchant: 'Chai Tapri', dateIso: '2026-12-16', note: 'chai 40', confidence: 0.9 },
    ]);
    expect(processed).toBe(1);
    expect(useAiQueueStore.getState().entries.find((e) => e.id === entry.id)?.status).toBe('ready');

    const profile: UserProfile = { name: 'Sahib Singh', currency: 'INR', monthlyIncome: 12000000, onboardingDone: true, createdAt: null };
    const summaries: MonthlySummary[] = [{ id: '2026-12', totalSpent: 450000, totalIncome: 12000000, byCategory: { food: 300000 }, hasPendingWrites: false }];
    const budgets: Budget[] = [{ id: '2026-12_food', categoryId: 'food', month: '2026-12', limit: 1000000, hasPendingWrites: false }];
    const goals: Goal[] = [{ id: 'g1', name: 'Emergency Fund', emoji: '🛡️', target: 5000000, saved: 2000000, deadline: null, hasPendingWrites: false }];

    const ctx = buildCompactCoachContext({
      profile,
      categories: SAMPLE_CATEGORIES,
      summaries,
      budgets,
      goals,
      recentExpenses: [{ merchant: 'Swiggy', amount: 120000 }],
      now: fixedNow,
    });
    expect(ctx.userName).toBe('Sahib');
    expect(ctx.topMerchants[0]).toEqual({ merchant: 'Swiggy', spent: 1200, count: 1 });
  });

  test('ignores Gemini thinking parts (thought: true), strips JSON fences, and aligns key test with structured pipeline', async () => {
    await saveGeminiApiKey('AIzaSyThinkTest5678');

    const seenBodies: Record<string, unknown>[] = [];
    globalThis.fetch = jest.fn(async (_url: string, init?: RequestInit) => {
      seenBodies.push(JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>);
      return {
        ok: true,
        status: 200,
        json: async () => ({
          candidates: [
            {
              content: {
                parts: [
                  { thought: true, text: 'Internal chain of thought that must be excluded' },
                  {
                    text: '```json\n{"status":"ok"}\n```',
                  },
                ],
              },
            },
          ],
        }),
      } as unknown as Response;
    }) as unknown as typeof fetch;

    await testSavedGeminiKey();
    await testGeminiApiKey('AIzaSyThinkTest5678');
    expect(seenBodies).toHaveLength(2);
    expect(seenBodies[0]?.systemInstruction).toBeDefined();
    expect((seenBodies[0]?.generationConfig as Record<string, unknown>)?.responseSchema).toBeDefined();

    // Verify extractVisibleTextFromParts & SSE buffer also filter out thought parts cleanly
    expect(
      extractVisibleTextFromParts([
        { thought: true, text: 'Hidden reasoning' },
        { text: 'Visible answer' },
      ])
    ).toBe('Visible answer');

    const ssePayload = [
      'data: {"candidates":[{"content":{"parts":[{"thought":true,"text":"Thinking..."},{"text":"Hello "}]}}]}\r',
      '',
      'data: {"candidates":[{"content":{"parts":[{"text":"Sahib."}]}}]}\r',
    ].join('\n');
    expect(parseGeminiSseBuffer(ssePayload)).toBe('Hello Sahib.');
  });

  test('streamAiText falls back to generateContent when XHR SSE transport fails', async () => {
    await saveGeminiApiKey('AIzaSyFallbackTest9012');

    const OriginalXhr = globalThis.XMLHttpRequest;
    class FailingXhr {
      status = 0;
      responseText = '';
      timeout = 0;
      onprogress: (() => void) | null = null;
      onload: (() => void) | null = null;
      ontimeout: (() => void) | null = null;
      onerror: (() => void) | null = null;
      open() {}
      setRequestHeader() {}
      abort() {}
      send() {
        setTimeout(() => this.onerror?.(), 0);
      }
    }
    globalThis.XMLHttpRequest = FailingXhr as unknown as typeof XMLHttpRequest;
    globalThis.fetch = jest.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        candidates: [{ content: { parts: [{ text: 'Fallback coach answer' }] } }],
      }),
    })) as unknown as typeof fetch;

    const chunks: string[] = [];
    try {
      const reply = await streamAiText({
        systemInstruction: 'Coach instructions',
        prompt: 'How am I doing?',
        onChunk: (txt) => chunks.push(txt),
      });
      expect(reply).toBe('Fallback coach answer');
      expect(chunks).toEqual(['Fallback coach answer']);
    } finally {
      globalThis.XMLHttpRequest = OriginalXhr;
    }
  });
});
