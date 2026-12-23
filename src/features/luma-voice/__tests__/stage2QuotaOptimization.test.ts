import type { Category, UserProfile } from '@/types/finance';

import {
  classifyLiveCloseError,
  DEFAULT_LIVE_IDLE_TIMEOUT_MS,
  DEFAULT_LIVE_MAX_OUTPUT_TOKENS,
  GeminiLiveClient,
  GeminiLiveError,
  getLiveQuotaCooldownRemainingMs,
  LIVE_QUOTA_COOLDOWN_BASE_MS,
  LIVE_QUOTA_COOLDOWN_MAX_MS,
  recordLiveQuotaError,
  resetLiveQuotaCooldown,
  type GeminiLiveCallbacks,
} from '../geminiLiveClient';
import { LocalVadGate } from '../localVadGate';
import type { LumaPendingAction } from '../lumaTools';
import {
  LumaVoiceSessionManager,
  type LumaSessionSnapshot,
} from '../lumaVoiceSessionManager';

class MockWebSocket {
  static instances: MockWebSocket[] = [];
  binaryType = '';
  sent: string[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((ev: { data: string }) => void) | null = null;
  onerror: ((ev?: { message?: string }) => void) | null = null;
  onclose: ((ev: { code: number; reason: string }) => void) | null = null;

  constructor(_url: string) {
    MockWebSocket.instances.push(this);
  }

  send(data: string) {
    this.sent.push(data);
  }

  close(code = 1000, reason = '') {
    this.onclose?.({ code, reason });
  }
}

const CATEGORIES: Category[] = [
  { id: 'food', name: 'Food', emoji: '🍔', color: '#0F5C55', isDefault: true },
];

const PROFILE: UserProfile = {
  name: 'Sahib Singh',
  currency: 'INR',
  monthlyIncome: 5000000,
  monthlyBudgetLimit: 500000,
  budgetCycleStartKey: '2026-12-01',
  onboardingDone: true,
  createdAt: null,
  balances: { bank: 250000, cash: 50000 },
};

function makePending(): LumaPendingAction {
  return {
    id: 'p1',
    requestKey: 'req_stage2_1',
    type: 'expense',
    amountMajor: 250,
    amountMinor: 25000,
    merchant: 'Chai',
    categoryId: 'food',
    categoryName: 'Food',
    account: 'cash',
    dateIso: '2026-12-22',
    note: 'Morning chai',
    prompt: 'Add ₹250 Chai?',
  };
}

function createSessionHarness(opts: {
  now?: () => number;
  persistPending?: jest.Mock;
  executeTool?: jest.Mock;
} = {}) {
  let liveCallbacks: GeminiLiveCallbacks | null = null;
  let micChunkCb: ((b64: string, lvl: number, durationMs?: number) => void) | null = null;
  let speakingChangeCb: ((speaking: boolean) => void) | null = null;

  const sentAudio: string[] = [];
  const sentTexts: string[] = [];
  const inputLevels: number[] = [];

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
    connect: jest.fn((p: { callbacks: GeminiLiveCallbacks }) => {
      liveCallbacks = p.callbacks;
    }),
    triggerOpeningGreeting: jest.fn(),
    sendAudioChunkBase64: jest.fn((b64: string) => sentAudio.push(b64)),
    sendTextTurn: jest.fn((t: string) => sentTexts.push(t)),
    sendToolResponses: jest.fn(),
    close: jest.fn(),
  };

  const audioInput = {
    ensurePermission: jest.fn(async () => true),
    start: jest.fn(
      async (cbs: {
        onPcmChunkBase64: (b64: string, lvl: number, durationMs?: number) => void;
        onLevel: (lvl: number) => void;
      }) => {
        micChunkCb = cbs.onPcmChunkBase64;
      }
    ),
    stop: jest.fn(async () => undefined),
    setMuted: jest.fn(),
  };

  const audioOutput = {
    initialize: jest.fn((cbs: { onSpeakingStateChange: (s: boolean) => void }) => {
      speakingChangeCb = cbs.onSpeakingStateChange;
    }),
    enqueuePcm24kBase64: jest.fn(),
    interrupt: jest.fn(),
    dispose: jest.fn(async () => undefined),
  };

  const manager = new LumaVoiceSessionManager({
    liveClient,
    audioInput,
    audioOutput,
    getApiKey: async () => 'AIzaTestKey',
    checkNetwork: async () => ({ isConnected: true, isInternetReachable: true }),
    executeTool: opts.executeTool ?? jest.fn(async () => ({ status: 'ok' })),
    persistPending:
      opts.persistPending ??
      jest.fn(async () => ({
        ok: true as const,
        status: 'saved' as const,
        message: 'Added ₹250 for Chai to your expenses.',
      })),
    now: opts.now,
    persistDiagnostic: () => undefined,
  });

  const start = () =>
    manager.start({
      profile: PROFILE,
      categories: CATEGORIES,
      budgets: [],
      model: 'gemini-live-1',
      voiceName: 'Aoede',
      callbacks: {
        onSnapshot: (patch) => {
          snapshot = { ...snapshot, ...patch };
        },
        onInputLevel: (lvl) => inputLevels.push(lvl),
        onOutputLevel: () => undefined,
      },
    });

  return {
    manager,
    start,
    liveClient,
    audioOutput,
    sentAudio,
    sentTexts,
    getSnapshot: () => snapshot,
    emitSetup: () => liveCallbacks?.onSetupComplete(),
    emitError: (kind: ConstructorParameters<typeof GeminiLiveError>[0], msg: string) =>
      liveCallbacks?.onError(new GeminiLiveError(kind, msg)),
    emitToolCall: (calls: { id: string; name: string; args?: Record<string, unknown> }[]) =>
      liveCallbacks?.onToolCall(calls),
    emitMicChunk: (b64: string, lvl: number, durationMs = 64) =>
      micChunkCb?.(b64, lvl, durationMs),
    emitSpeakingChange: (s: boolean) => speakingChangeCb?.(s),
  };
}

describe('Stage 2 — Local VAD, idle closure, greeting/turn savings, and quota cooldown', () => {
  beforeEach(() => {
    MockWebSocket.instances = [];
    resetLiveQuotaCooldown();
  });

  it('suppresses continuous silence and flushes ~300ms pre-roll on speech onset', () => {
    const vad = new LocalVadGate({ preRollMs: 300, hangoverMs: 800 });

    // Feed 8 silent chunks (512ms) — none sent, only most recent ~300ms kept
    for (let i = 1; i <= 8; i += 1) {
      const res = vad.process({
        base64Pcm: `S${i}`,
        level: 0.005,
        durationMs: 64,
        nowMs: i * 64,
      });
      expect(res.shouldSend).toBe(false);
      expect(res.chunks).toEqual([]);
    }

    // Quiet speech onset (0.04) flushes pre-roll chunks + current speech chunk in order
    const onset = vad.process({
      base64Pcm: 'SPEECH_1',
      level: 0.04,
      durationMs: 64,
      nowMs: 600,
    });
    expect(onset.shouldSend).toBe(true);
    expect(onset.transition).toBe('started');
    expect(onset.chunks).toEqual(['S5', 'S6', 'S7', 'S8', 'SPEECH_1']);
  });

  it('preserves quiet speech via hysteresis and bridges natural pauses before closing', () => {
    const vad = new LocalVadGate({ preRollMs: 256, hangoverMs: 800 });

    const start = vad.process({ base64Pcm: 'Q1', level: 0.04, durationMs: 64, nowMs: 1000 });
    expect(start.shouldSend).toBe(true);

    // Softer trailing syllable (0.025) stays active via continue threshold (0.02)
    const soft = vad.process({ base64Pcm: 'Q2', level: 0.025, durationMs: 64, nowMs: 1064 });
    expect(soft.shouldSend).toBe(true);
    expect(soft.chunks).toEqual(['Q2']);

    // Brief 500ms pause keeps streaming (inside 800ms hangover)
    const pause = vad.process({ base64Pcm: 'P1', level: 0.002, durationMs: 64, nowMs: 1564 });
    expect(pause.shouldSend).toBe(true);
    expect(pause.transition).toBe('none');

    // After hangover expires (>800ms after last speech), gate closes cleanly
    const afterHangover = vad.process({
      base64Pcm: 'SIL',
      level: 0.002,
      durationMs: 64,
      nowMs: 2000,
    });
    expect(afterHangover.shouldSend).toBe(false);
    expect(afterHangover.transition).toBe('ended');
  });

  it('closes idle Live sessions around 28s, sets maxOutputTokens, and ignores passive usageMetadata frames', () => {
    jest.useFakeTimers();
    try {
      expect(DEFAULT_LIVE_IDLE_TIMEOUT_MS).toBeGreaterThanOrEqual(25_000);
      expect(DEFAULT_LIVE_IDLE_TIMEOUT_MS).toBeLessThanOrEqual(30_000);

      const errors: GeminiLiveError[] = [];
      const client = new GeminiLiveClient();
      client.connect({
        apiKey: 'AIzaLiveKey',
        model: 'gemini-live-1',
        voiceName: 'Aoede',
        systemInstruction: 'Test',
        tools: [],
        WebSocketImpl: MockWebSocket as unknown as typeof WebSocket,
        callbacks: {
          onSetupComplete: () => undefined,
          onAudioChunk24k: () => undefined,
          onInputTranscript: () => undefined,
          onOutputTranscript: () => undefined,
          onInterrupted: () => undefined,
          onTurnComplete: () => undefined,
          onToolCall: () => undefined,
          onError: (e) => errors.push(e),
          onClose: () => undefined,
        },
      });

      const ws = MockWebSocket.instances[0]!;
      ws.onopen?.();
      const setup = JSON.parse(ws.sent[0]!) as {
        setup: { generationConfig: { maxOutputTokens?: number } };
      };
      expect(setup.setup.generationConfig.maxOutputTokens).toBe(DEFAULT_LIVE_MAX_OUTPUT_TOKENS);

      ws.onmessage?.({ data: JSON.stringify({ setupComplete: {} }) });

      // Passive usageMetadata at 15s must NOT extend the idle timer
      jest.advanceTimersByTime(15_000);
      ws.onmessage?.({ data: JSON.stringify({ usageMetadata: { totalTokenCount: 10 } }) });
      jest.advanceTimersByTime(13_001);

      expect(errors).toHaveLength(1);
      expect(errors[0]!.kind).toBe('timeout');
    } finally {
      jest.useRealTimers();
    }
  });

  it('skips Gemini greeting and redundant UI confirm/cancel text turns while gating silence', async () => {
    const persistPending = jest.fn(async () => ({
      ok: true as const,
      status: 'saved' as const,
      message: 'Added ₹250 for Chai to your expenses.',
    }));
    const h = createSessionHarness({ persistPending });
    await h.start();
    h.emitSetup();

    expect(h.liveClient.triggerOpeningGreeting).not.toHaveBeenCalled();
    expect(h.getSnapshot().lumaTranscript).toBe('Yes, Sahib. What can I do for you?');
    expect(h.getSnapshot().state).toBe('listening');

    // Silent mic chunks are not sent to Gemini Live
    h.emitMicChunk('SIL1', 0.002, 64);
    h.emitMicChunk('SIL2', 0.003, 64);
    expect(h.sentAudio).toEqual([]);

    // Speech onset flushes pre-roll + speech
    h.emitMicChunk('SP1', 0.12, 64);
    expect(h.sentAudio).toEqual(['SIL1', 'SIL2', 'SP1']);

    // Barge-in resets VAD and interrupts output cleanly
    h.emitSpeakingChange(true);
    h.manager.handleBargeIn();
    expect(h.audioOutput.interrupt).toHaveBeenCalled();
    h.emitMicChunk('SIL_AFTER_BARGE', 0.001, 64);
    expect(h.sentAudio).toEqual(['SIL1', 'SIL2', 'SP1']);

    // UI confirm and cancel update locally without extra Gemini text turns
    await h.manager.confirmPendingActionFromUi();
    expect(persistPending).toHaveBeenCalledTimes(1);
    expect(h.sentTexts).toEqual([]);
    expect(h.getSnapshot().lastSavedMessage).toBe('Added ₹250 for Chai to your expenses.');

    h.manager.cancelPendingActionFromUi();
    expect(h.sentTexts).toEqual([]);
    expect(h.getSnapshot().lumaTranscript).toContain('Cancelled');

    await h.manager.stop();
  });

  it('enforces bounded exponential quota cooldown without affecting network/model errors and preserves pending actions', async () => {
    let clock = 10_000;
    const now = () => clock;

    // 429 is classified as quota; ordinary network/model/invalid-request errors are NOT
    expect(classifyLiveCloseError(429, 'Too many requests').kind).toBe('quota');
    expect(classifyLiveCloseError(1006, 'Socket dropped').kind).toBe('network');
    expect(classifyLiveCloseError(400, 'INVALID_ARGUMENT').kind).toBe('unknown');
    expect(classifyLiveCloseError(1008, 'model not found').kind).toBe('model_unavailable');

    // Non-quota errors never trigger cooldown
    expect(recordLiveQuotaError(clock)).toBe(LIVE_QUOTA_COOLDOWN_BASE_MS);
    expect(recordLiveQuotaError(clock)).toBe(LIVE_QUOTA_COOLDOWN_BASE_MS * 2);
    expect(recordLiveQuotaError(clock)).toBe(LIVE_QUOTA_COOLDOWN_MAX_MS);
    expect(recordLiveQuotaError(clock)).toBe(LIVE_QUOTA_COOLDOWN_MAX_MS);
    resetLiveQuotaCooldown();
    expect(getLiveQuotaCooldownRemainingMs(clock)).toBe(0);

    // Stage a pending financial action, then hit quota error
    const pending = makePending();
    const h = createSessionHarness({
      now,
      executeTool: jest.fn(async (_name, _args, ctx) => {
        ctx.setPendingAction(pending);
        return { status: 'awaiting_confirmation' };
      }),
    });

    await h.start();
    h.emitSetup();
    h.emitToolCall([{ id: 't1', name: 'propose_transaction' }]);
    await new Promise((r) => setTimeout(r, 0));
    expect(h.manager.getPendingAction()).toEqual(pending);

    h.emitError('quota', 'Quota exceeded');
    expect(h.getSnapshot().errorKind).toBe('quota');
    expect(h.manager.getPendingAction()).toEqual(pending);

    // Immediate retry is blocked locally without opening another WebSocket
    const callsBefore = h.liveClient.connect.mock.calls.length;
    await h.start();
    expect(h.liveClient.connect.mock.calls.length).toBe(callsBefore);
    expect(h.getSnapshot().errorKind).toBe('quota');
    expect(h.getSnapshot().pendingAction).toEqual(pending);
    expect(h.getSnapshot().errorMessage).toContain('Wait about 30s');

    // Pending action remains confirmable via UI even while Live is in cooldown
    await h.manager.confirmPendingActionFromUi();
    expect(h.getSnapshot().lastSavedMessage).toBe('Added ₹250 for Chai to your expenses.');

    // Once cooldown expires, reconnect is allowed again
    clock += LIVE_QUOTA_COOLDOWN_BASE_MS + 1;
    await h.start();
    expect(h.liveClient.connect.mock.calls.length).toBe(callsBefore + 1);

    // Network error does NOT trigger quota cooldown
    h.emitError('network', 'Connection lost');
    expect(getLiveQuotaCooldownRemainingMs(clock)).toBe(0);
    await h.manager.stop();
  });
});
