import NetInfo from '@react-native-community/netinfo';
import * as SecureStore from 'expo-secure-store';

import {
  resetLiveQuotaCooldown,
  type GeminiLiveCallbacks,
} from '@/features/luma-voice/geminiLiveClient';
import type { LumaPendingAction } from '@/features/luma-voice/lumaTools';
import {
  LumaVoiceSessionManager,
  type LumaSessionSnapshot,
} from '@/features/luma-voice/lumaVoiceSessionManager';
import {
  buildMagicLogGeminiSchema,
  GEMINI_ALL_KEYS_EXHAUSTED_MESSAGE,
  GEMINI_KEY_COOLDOWN_BASE_MS,
  generateStructuredJson,
  getGeminiApiKeyForSlot,
  getGeminiKeySlotHealth,
  hydrateGeminiKeyStatus,
  MagicLogOutputSchema,
  markGeminiKeyQuotaExhausted,
  migrateLegacyGeminiKey,
  redactGeminiSecret,
  removeGeminiApiKey,
  removeGeminiApiKeySlot,
  resetAiRateLimit,
  resetGeminiKeyHealth,
  resolveEligibleGeminiKeyCandidates,
  saveGeminiApiKeySlot,
  testGeminiApiKeySlot,
  useGeminiKeyStore,
} from '@/lib/ai';
import type { Category, UserProfile } from '@/types/finance';

const LEGACY_KEY_ID = 'lumen.byok.gemini_api_key';

function makeOkMagicLogResponse(merchant = 'Chai') {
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
                      amountMajor: 50,
                      type: 'expense',
                      categoryId: 'food',
                      merchant,
                      dateIso: '2026-12-23',
                      note: 'chai 50',
                      confidence: 0.95,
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
}

function makeErrorResponse(status: number, apiStatus: string, message: string) {
  return {
    ok: false,
    status,
    json: async () => ({ error: { code: status, status: apiStatus, message } }),
  } as unknown as Response;
}

describe('Stage 3 — Four-slot SecureStore Gemini keys, migration, and automatic failover', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(async () => {
    jest.clearAllMocks();
    resetAiRateLimit();
    resetGeminiKeyHealth();
    resetLiveQuotaCooldown();
    await removeGeminiApiKey();
    (NetInfo.fetch as jest.Mock).mockResolvedValue({
      isConnected: true,
      isInternetReachable: true,
    });
    globalThis.fetch = originalFetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('migrates legacy single key into Slot 1 idempotently without overwriting existing Slot 1', async () => {
    // 1. Legacy key migrates into Slot 1 when Slot 1 is empty
    await SecureStore.setItemAsync(LEGACY_KEY_ID, 'AIzaLegacyKey0001');
    await hydrateGeminiKeyStatus();
    expect(await getGeminiApiKeyForSlot(1)).toBe('AIzaLegacyKey0001');
    expect(await SecureStore.getItemAsync(LEGACY_KEY_ID)).toBeNull();
    expect(useGeminiKeyStore.getState().slots[1]).toMatchObject({
      configured: true,
      maskedKey: '••••0001',
      status: 'available',
    });

    // 2. If Slot 1 already has a key, migration never overwrites it
    await saveGeminiApiKeySlot(1, 'AIzaPrimaryNew1111');
    await SecureStore.setItemAsync(LEGACY_KEY_ID, 'AIzaOldLegacy9999');
    await migrateLegacyGeminiKey();
    expect(await getGeminiApiKeyForSlot(1)).toBe('AIzaPrimaryNew1111');
    expect(await SecureStore.getItemAsync(LEGACY_KEY_ID)).toBeNull();
  });

  it('stores all 4 slots with AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY, masks display, and clears individually', async () => {
    await saveGeminiApiKeySlot(1, 'AIzaSlotOne111111');
    await saveGeminiApiKeySlot(2, 'AIzaSlotTwo222222');
    await saveGeminiApiKeySlot(3, 'AIzaSlotThree3333');
    await saveGeminiApiKeySlot(4, 'AIzaSlotFour44444');

    expect(SecureStore.setItemAsync).toHaveBeenCalledWith(
      'lumen.byok.gemini_api_key.slot_1',
      'AIzaSlotOne111111',
      { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY }
    );

    const storeState = useGeminiKeyStore.getState();
    const serializedStore = JSON.stringify(storeState.slots);
    expect(serializedStore).not.toContain('AIzaSlotOne111111');
    expect(storeState.slots[1].maskedKey).toBe('••••1111');
    expect(storeState.slots[4].maskedKey).toBe('••••4444');
    expect(redactGeminiSecret('Failed with AIzaSlotOne111111', 'AIzaSlotOne111111')).toBe(
      'Failed with [redacted]'
    );

    await removeGeminiApiKeySlot(2);
    expect(useGeminiKeyStore.getState().slots[2].configured).toBe(false);
    expect(useGeminiKeyStore.getState().slots[2].status).toBe('not_configured');
    const ordered = await resolveEligibleGeminiKeyCandidates();
    expect(ordered.map((c) => c.slot)).toEqual([1, 3, 4]);
  });

  it('rotates strictly in order 1 -> 2 -> 3 -> 4 only on genuine quota errors and reports all exhausted honestly', async () => {
    await saveGeminiApiKeySlot(1, 'AIzaKeyOne1111111');
    await saveGeminiApiKeySlot(2, 'AIzaKeyTwo2222222');
    await saveGeminiApiKeySlot(3, 'AIzaKeyThree33333');

    const usedKeys: string[] = [];
    globalThis.fetch = jest.fn(async (_url: string, init?: RequestInit) => {
      const k = (init?.headers as Record<string, string>)['x-goog-api-key'] ?? '';
      usedKeys.push(k);
      if (k === 'AIzaKeyOne1111111' || k === 'AIzaKeyTwo2222222') {
        return makeErrorResponse(429, 'RESOURCE_EXHAUSTED', 'Quota exceeded');
      }
      return makeOkMagicLogResponse('Samosa');
    }) as unknown as typeof fetch;

    const result = await generateStructuredJson({
      systemInstruction: 'Parse',
      responseSchema: buildMagicLogGeminiSchema(),
      parts: ['samosa 50'],
      validator: MagicLogOutputSchema,
    });

    expect(result.items[0]?.merchant).toBe('Samosa');
    expect(usedKeys).toEqual(['AIzaKeyOne1111111', 'AIzaKeyTwo2222222', 'AIzaKeyThree33333']);
    expect(useGeminiKeyStore.getState().slots[1].status).toBe('quota_exhausted');
    expect(useGeminiKeyStore.getState().slots[2].status).toBe('quota_exhausted');
    expect(useGeminiKeyStore.getState().slots[3].status).toBe('available');

    // Now exhaust slot 3 too — should report honest all-keys-exhausted message
    globalThis.fetch = jest.fn(async () =>
      makeErrorResponse(429, 'RESOURCE_EXHAUSTED', 'Quota exceeded')
    ) as unknown as typeof fetch;

    await expect(
      generateStructuredJson({
        systemInstruction: 'Parse',
        responseSchema: buildMagicLogGeminiSchema(),
        parts: ['samosa 50'],
        validator: MagicLogOutputSchema,
      })
    ).rejects.toThrow(GEMINI_ALL_KEYS_EXHAUSTED_MESSAGE);
  });

  it('does NOT rotate on network, malformed request, server 500, or invalid key errors and marks invalid keys', async () => {
    await saveGeminiApiKeySlot(1, 'AIzaKeyPrimary111');
    await saveGeminiApiKeySlot(2, 'AIzaKeyBackup2222');

    // 1. Malformed / 400 error does not rotate
    const badReqFetch = jest.fn(async () =>
      makeErrorResponse(400, 'INVALID_ARGUMENT', 'Malformed request payload')
    );
    globalThis.fetch = badReqFetch as unknown as typeof fetch;
    await expect(
      generateStructuredJson({
        systemInstruction: 'Parse',
        responseSchema: buildMagicLogGeminiSchema(),
        parts: ['test'],
        validator: MagicLogOutputSchema,
      })
    ).rejects.toThrow('Malformed request payload');
    // Only Slot 1 should ever be attempted (even across retries inside executeWithBackoff)
    for (const call of badReqFetch.mock.calls) {
      expect(((call as unknown as [string, RequestInit])[1].headers as Record<string, string>)['x-goog-api-key']).toBe(
        'AIzaKeyPrimary111'
      );
    }

    // 2. Invalid key marks Slot 1 invalid and does not rotate to Slot 2 on that call
    const invalidFetch = jest.fn(async () =>
      makeErrorResponse(401, 'UNAUTHENTICATED', 'API_KEY_INVALID for AIzaKeyPrimary111')
    );
    globalThis.fetch = invalidFetch as unknown as typeof fetch;
    await expect(
      generateStructuredJson({
        systemInstruction: 'Parse',
        responseSchema: buildMagicLogGeminiSchema(),
        parts: ['test'],
        validator: MagicLogOutputSchema,
      })
    ).rejects.toThrow(/invalid/i);
    expect(useGeminiKeyStore.getState().slots[1].status).toBe('invalid');
    expect(invalidFetch).toHaveBeenCalledTimes(1);

    // Subsequent call skips Slot 1 (invalid) and uses Slot 2 directly
    const usedAfterInvalid: string[] = [];
    globalThis.fetch = jest.fn(async (_url: string, init?: RequestInit) => {
      usedAfterInvalid.push((init?.headers as Record<string, string>)['x-goog-api-key'] ?? '');
      return makeOkMagicLogResponse('Coffee');
    }) as unknown as typeof fetch;
    await generateStructuredJson({
      systemInstruction: 'Parse',
      responseSchema: buildMagicLogGeminiSchema(),
      parts: ['coffee 50'],
      validator: MagicLogOutputSchema,
    });
    expect(usedAfterInvalid).toEqual(['AIzaKeyBackup2222']);
  });

  it('re-enables a quota-exhausted key once cooldown expires and protects concurrent requests', async () => {
    await saveGeminiApiKeySlot(1, 'AIzaKeyCool111111');
    await saveGeminiApiKeySlot(2, 'AIzaKeyCool222222');

    const startNow = 100_000;
    markGeminiKeyQuotaExhausted(1, startNow);
    expect(getGeminiKeySlotHealth(1, startNow + 1000)).toBe('quota_exhausted');
    expect(getGeminiKeySlotHealth(1, startNow + GEMINI_KEY_COOLDOWN_BASE_MS + 1)).toBe('available');

    // Concurrent requests: slot 1 fails once with 429; neither loops back to slot 1
    let slot1Hits = 0;
    let slot2Hits = 0;
    resetGeminiKeyHealth();
    globalThis.fetch = jest.fn(async (_url: string, init?: RequestInit) => {
      const key = (init?.headers as Record<string, string>)['x-goog-api-key'];
      if (key === 'AIzaKeyCool111111') {
        slot1Hits += 1;
        return makeErrorResponse(429, 'RESOURCE_EXHAUSTED', 'Rate limited');
      }
      slot2Hits += 1;
      return makeOkMagicLogResponse('Tea');
    }) as unknown as typeof fetch;

    const [r1, r2] = await Promise.all([
      generateStructuredJson({
        systemInstruction: 'Parse',
        responseSchema: buildMagicLogGeminiSchema(),
        parts: ['tea 1'],
        validator: MagicLogOutputSchema,
      }),
      generateStructuredJson({
        systemInstruction: 'Parse',
        responseSchema: buildMagicLogGeminiSchema(),
        parts: ['tea 2'],
        validator: MagicLogOutputSchema,
      }),
    ]);

    expect(r1.items[0]?.merchant).toBe('Tea');
    expect(r2.items[0]?.merchant).toBe('Tea');
    expect(slot1Hits).toBeLessThanOrEqual(2);
    expect(slot2Hits).toBe(2);
  });

  it('updates slot status cleanly during explicit testGeminiApiKeySlot calls', async () => {
    await saveGeminiApiKeySlot(2, 'AIzaTestSlot22222');
    globalThis.fetch = jest.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        candidates: [{ content: { parts: [{ text: JSON.stringify({ status: 'ok' }) }] } }],
      }),
    })) as unknown as typeof fetch;

    await testGeminiApiKeySlot(2);
    expect(useGeminiKeyStore.getState().slots[2].status).toBe('available');

    globalThis.fetch = jest.fn(async () =>
      makeErrorResponse(403, 'PERMISSION_DENIED', 'API_KEY_INVALID')
    ) as unknown as typeof fetch;
    await expect(testGeminiApiKeySlot(2)).rejects.toThrow();
    expect(useGeminiKeyStore.getState().slots[2].status).toBe('invalid');

    // Transient offline check must preserve prior 'invalid' status instead of resetting to 'available'
    (NetInfo.fetch as jest.Mock).mockResolvedValueOnce({
      isConnected: false,
      isInternetReachable: false,
    });
    await expect(testGeminiApiKeySlot(2)).rejects.toThrow(/offline/i);
    expect(useGeminiKeyStore.getState().slots[2].status).toBe('invalid');
  });

  it('fails over Gemini Live on quota error without losing pendingAction, replaying audio, or claiming uninterrupted session', async () => {
    await saveGeminiApiKeySlot(1, 'AIzaLiveKey111111');
    await saveGeminiApiKeySlot(2, 'AIzaLiveKey222222');

    const emitMic = (b64: string, lvl: number, durationMs = 64) => {
      micCb?.(b64, lvl, durationMs);
    };
    const connections: { apiKey?: string | null; systemInstruction: string; callbacks: GeminiLiveCallbacks }[] = [];
    const sentAudio: string[] = [];
    let micCb: ((b64: string, lvl: number, durationMs?: number) => void) | null = null;
    let snapshot: LumaSessionSnapshot = {
      state: 'idle',
      muted: false,
      userTranscript: '',
      lumaTranscript: '',
      pendingAction: null,
      lastSavedMessage: null,
      errorKind: null,
      errorMessage: null,
    };

    const liveClient = {
      connect: jest.fn((p: { apiKey?: string | null; systemInstruction: string; callbacks: GeminiLiveCallbacks }) => {
        connections.push(p);
      }),
      triggerOpeningGreeting: jest.fn(),
      sendAudioChunkBase64: jest.fn((b64: string) => sentAudio.push(b64)),
      sendTextTurn: jest.fn(),
      sendToolResponses: jest.fn(),
      close: jest.fn(),
    };

    const pending: LumaPendingAction = {
      id: 'pend_1',
      requestKey: 'rk_live_failover_1',
      type: 'expense',
      amountMajor: 200,
      amountMinor: 20000,
      merchant: 'Metro',
      categoryId: 'transport',
      categoryName: 'Transport',
      account: 'bank',
      dateIso: '2026-12-23',
      note: 'Metro card',
      prompt: 'Add ₹200 Metro?',
    };

    const persistPending = jest.fn(async () => ({
      ok: true as const,
      status: 'saved' as const,
      message: 'Added ₹200 for Metro to your expenses.',
    }));

    const manager = new LumaVoiceSessionManager({
      liveClient,
      audioInput: {
        ensurePermission: jest.fn(async () => true),
        start: jest.fn(async (cbs) => {
          micCb = cbs.onPcmChunkBase64;
        }),
        stop: jest.fn(async () => undefined),
        setMuted: jest.fn(),
      },
      audioOutput: {
        initialize: jest.fn(),
        enqueuePcm24kBase64: jest.fn(),
        interrupt: jest.fn(),
        dispose: jest.fn(async () => undefined),
      },
      checkNetwork: async () => ({ isConnected: true, isInternetReachable: true }),
      executeTool: jest.fn(async (_name, _args, ctx) => {
        ctx.setPendingAction(pending);
        return { status: 'awaiting_confirmation' };
      }),
      persistPending,
      persistDiagnostic: () => undefined,
    });

    const profile: UserProfile = {
      name: 'Sahib',
      currency: 'INR',
      monthlyIncome: 5000000,
      monthlyBudgetLimit: 500000,
      budgetCycleStartKey: '2026-12-01',
      onboardingDone: true,
      createdAt: null,
      balances: { bank: 200000, cash: 50000 },
    };
    const categories: Category[] = [
      { id: 'transport', name: 'Transport', emoji: '🚇', color: '#0F5C55', isDefault: true },
    ];

    await manager.start({
      profile,
      categories,
      budgets: [],
      model: 'gemini-live-1',
      voiceName: 'Aoede',
      callbacks: {
        onSnapshot: (patch) => {
          snapshot = { ...snapshot, ...patch };
        },
        onInputLevel: () => undefined,
        onOutputLevel: () => undefined,
      },
    });

    expect(connections).toHaveLength(1);
    expect(connections[0]!.apiKey).toBe('AIzaLiveKey111111');
    connections[0]!.callbacks.onSetupComplete();
    await Promise.resolve();

    // Speak once and stage pending transaction
    emitMic('AUDIO_OLD', 0.2, 64);
    connections[0]!.callbacks.onInputTranscript('Add 200 for Metro');
    connections[0]!.callbacks.onToolCall([{ id: 'tc1', name: 'propose_transaction' }]);
    connections[0]!.callbacks.onTurnComplete();
    await new Promise((r) => setTimeout(r, 0));

    const audioCountBeforeFailover = sentAudio.length;
    expect(manager.getPendingAction()).toEqual(pending);

    // Key 1 hits genuine quota error -> triggers failover to Key 2
    connections[0]!.callbacks.onError(
      Object.assign(new Error('Quota exceeded'), { kind: 'quota' as const, name: 'GeminiLiveError' })
    );
    await new Promise((r) => setTimeout(r, 0));

    expect(connections).toHaveLength(2);
    expect(connections[1]!.apiKey).toBe('AIzaLiveKey222222');
    expect(connections[1]!.systemInstruction).toContain('Do NOT claim the connection was uninterrupted');
    expect(connections[1]!.systemInstruction).toContain('Add ₹200 Metro?');
    expect(snapshot.lumaTranscript).toContain('reconnecting with Key 2');
    expect(liveClient.close).toHaveBeenCalled();

    // Reconnect setup finishes honestly without replaying audio or re-executing pending write
    connections[1]!.callbacks.onSetupComplete();
    expect(snapshot.lumaTranscript).toContain('Reconnected using Key 2');
    expect(sentAudio.length).toBe(audioCountBeforeFailover);
    expect(persistPending).not.toHaveBeenCalled();
    expect(manager.getPendingAction()).toEqual(pending);

    // Confirming pending action saves exactly once
    await manager.confirmPendingActionFromUi();
    expect(persistPending).toHaveBeenCalledTimes(1);
    await manager.stop();
  });
});
