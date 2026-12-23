import * as SecureStore from 'expo-secure-store';

import {
  DEFAULT_LIVE_MAX_OUTPUT_TOKENS,
  GeminiLiveClient,
  GeminiLiveError,
  resetLiveQuotaCooldown,
  type GeminiLiveCallbacks,
} from '../geminiLiveClient';
import {
  DEFAULT_VAD_HANGOVER_MS,
  DEFAULT_VAD_PRE_ROLL_MS,
  LocalVadGate,
} from '../localVadGate';
import {
  matchVoiceConfirmationIntent,
  type LumaPendingAction,
} from '../lumaTools';
import {
  LumaVoiceSessionManager,
  type LumaSessionSnapshot,
} from '../lumaVoiceSessionManager';
import {
  removeGeminiApiKey,
  resetGeminiKeyHealth,
  saveGeminiApiKeySlot,
} from '@/lib/ai';
import type { Category, UserProfile } from '@/types/finance';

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

function makePendingChai(): LumaPendingAction {
  return {
    id: 'p_chai_10',
    requestKey: 'rk_chai_10',
    type: 'expense',
    amountMajor: 10,
    amountMinor: 1000,
    merchant: 'Chai',
    categoryId: 'food',
    categoryName: 'Food',
    account: 'bank',
    dateIso: '2026-12-23',
    note: 'Chai',
    prompt: 'I found a ₹10 chai expense. Should I add it?',
  };
}

function createHarness(opts: {
  clock?: () => number;
  useRealKeyStore?: boolean;
  executeTool?: jest.Mock;
  persistPending?: jest.Mock;
  thinkingTimeoutMs?: number;
} = {}) {
  const connections: { apiKey?: string | null; systemInstruction: string; callbacks: GeminiLiveCallbacks }[] = [];
  let micChunkCb: ((b64: string, lvl: number, durationMs?: number) => void) | null = null;
  let speakingCb: ((speaking: boolean) => void) | null = null;
  const sentAudio: string[] = [];
  const sentStreamEnds: number[] = [];
  const sentToolResponses: { id: string; name: string; response: Record<string, unknown> }[][] = [];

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
    sendAudioStreamEnd: jest.fn(() => sentStreamEnds.push(sentAudio.length)),
    sendTextTurn: jest.fn(),
    sendToolResponses: jest.fn((r) => sentToolResponses.push(r)),
    close: jest.fn(),
  };

  const audioOutput = {
    initialize: jest.fn((cbs: { onSpeakingStateChange: (s: boolean) => void }) => {
      speakingCb = cbs.onSpeakingStateChange;
    }),
    enqueuePcm24kBase64: jest.fn(),
    interrupt: jest.fn(),
    dispose: jest.fn(async () => undefined),
  };

  const persistPending =
    opts.persistPending ??
    jest.fn(async () => ({
      ok: true as const,
      status: 'saved' as const,
      message: 'Added ₹10 for Chai to your expenses.',
    }));

  const manager = new LumaVoiceSessionManager({
    liveClient,
    audioInput: {
      ensurePermission: jest.fn(async () => true),
      start: jest.fn(async (cbs) => {
        micChunkCb = cbs.onPcmChunkBase64;
      }),
      stop: jest.fn(async () => undefined),
      setMuted: jest.fn(),
    },
    audioOutput,
    ...(opts.useRealKeyStore ? {} : { getApiKey: async () => 'AIzaReliabilityKey1' }),
    checkNetwork: async () => ({ isConnected: true, isInternetReachable: true }),
    executeTool: opts.executeTool ?? jest.fn(async () => ({ status: 'ok' })),
    persistPending,
    thinkingTimeoutMs: opts.thinkingTimeoutMs ?? 500,
    now: opts.clock,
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
        onInputLevel: () => undefined,
        onOutputLevel: () => undefined,
      },
    });

  const active = () => connections[connections.length - 1]!.callbacks;

  return {
    manager,
    start,
    connections,
    active,
    sentAudio,
    sentStreamEnds,
    sentToolResponses,
    audioOutput,
    persistPending,
    liveClient,
    getSnapshot: () => snapshot,
    emitMic: (b64: string, lvl: number, durationMs = 64) => micChunkCb?.(b64, lvl, durationMs),
    emitSpeaking: (s: boolean) => speakingCb?.(s),
  };
}

describe('Gemini Live conversation reliability and voice confirmation regressions', () => {
  beforeEach(async () => {
    MockWebSocket.instances = [];
    resetLiveQuotaCooldown();
    resetGeminiKeyHealth();
    await removeGeminiApiKey();
  });

  it('sends realtimeInput.audioStreamEnd JSON and uses adequate maxOutputTokens for native audio', () => {
    expect(DEFAULT_LIVE_MAX_OUTPUT_TOKENS).toBeGreaterThanOrEqual(512);
    const client = new GeminiLiveClient();
    client.connect({
      apiKey: 'AIzaTestKey',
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
        onError: () => undefined,
        onClose: () => undefined,
      },
    });

    const ws = MockWebSocket.instances[0]!;
    ws.onopen?.();
    ws.onmessage?.({ data: JSON.stringify({ setupComplete: {} }) });
    client.sendAudioChunkBase64('AAAA');
    client.sendAudioStreamEnd();

    expect(JSON.parse(ws.sent[2]!)).toEqual({ realtimeInput: { audioStreamEnd: true } });
    client.close();
  });

  it('handles "Who are you?" followed immediately by a second question via audioStreamEnd', async () => {
    let clock = 1_000;
    const h = createHarness({ clock: () => clock });
    await h.start();
    h.active().onSetupComplete();
    await Promise.resolve();

    // Turn 1: Ask "Who are you?"
    h.emitMic('SIL0', 0.004);
    clock += 64;
    h.emitMic('WHO1', 0.14);
    clock += 1000;
    h.emitMic('END1', 0.002);

    expect(h.sentAudio).toEqual(['SIL0', 'WHO1']);
    expect(h.sentStreamEnds).toHaveLength(1);
    expect(h.getSnapshot().state).toBe('thinking');

    h.active().onInputTranscript('Who are you?');
    h.active().onAudioChunk24k('ANS1');
    h.active().onOutputTranscript("I'm Luma, your personal finance assistant.");
    h.emitSpeaking(true);
    expect(h.getSnapshot().state).toBe('luma_speaking');
    h.emitSpeaking(false);
    h.active().onTurnComplete();
    expect(h.getSnapshot().state).toBe('listening');

    // Turn 2: Ask second question immediately after echo tail
    clock += 450;
    h.emitMic('Q2_1', 0.16);
    clock += 1000;
    h.emitMic('END2', 0.002);
    expect(h.sentStreamEnds).toHaveLength(2);
    expect(h.getSnapshot().state).toBe('thinking');

    h.active().onOutputTranscript('Your balance is ₹3,000.');
    h.active().onTurnComplete();
    expect(h.getSnapshot().lumaTranscript).toContain('₹3,000');
    expect(h.getSnapshot().state).toBe('listening');
    await h.manager.stop();
  });

  it('keeps quiet speech and natural 700ms mid-sentence pauses in one continuous turn', () => {
    expect(DEFAULT_VAD_PRE_ROLL_MS).toBeGreaterThanOrEqual(300);
    expect(DEFAULT_VAD_HANGOVER_MS).toBeGreaterThanOrEqual(900);

    const vad = new LocalVadGate();
    // Pre-roll silence
    expect(vad.process({ base64Pcm: 'PRE', level: 0.004, durationMs: 64, nowMs: 100 }).shouldSend).toBe(false);
    // Quiet speech (0.028 RMS) opens the gate with pre-roll attached
    const start = vad.process({ base64Pcm: 'ADD', level: 0.028, durationMs: 64, nowMs: 164 });
    expect(start.shouldSend).toBe(true);
    expect(start.transition).toBe('started');
    expect(start.chunks).toEqual(['PRE', 'ADD']);

    // 700ms natural pause ("Add a 10 rupee ... chai expense") stays in the SAME turn
    const pause = vad.process({ base64Pcm: 'PAUSE', level: 0.003, durationMs: 64, nowMs: 864 });
    expect(pause.shouldSend).toBe(true);
    expect(pause.transition).toBe('none');

    // Second phrase continues smoothly without re-triggering 'started'
    const resume = vad.process({ base64Pcm: 'CHAI', level: 0.032, durationMs: 64, nowMs: 928 });
    expect(resume.shouldSend).toBe(true);
    expect(resume.transition).toBe('none');

    // After full hangover silence, emits 'ended' cleanly
    const end = vad.process({ base64Pcm: 'SIL', level: 0.002, durationMs: 64, nowMs: 1950 });
    expect(end.transition).toBe('ended');
    expect(end.shouldSend).toBe(false);
  });

  it('confirms pending ₹10 chai expense exactly once via "Yes, add it." and handles cancel & ambiguous phrases safely', async () => {
    expect(matchVoiceConfirmationIntent('Yes, add it.')).toBe('confirm');
    expect(matchVoiceConfirmationIntent('confirm')).toBe('confirm');
    expect(matchVoiceConfirmationIntent('go ahead')).toBe('confirm');
    expect(matchVoiceConfirmationIntent('No, cancel it.')).toBe('cancel');
    expect(matchVoiceConfirmationIntent("don't add it")).toBe('cancel');
    expect(matchVoiceConfirmationIntent('Actually change it to 20')).toBeNull();
    expect(matchVoiceConfirmationIntent('Yes but make it cash 50')).toBeNull();

    let clock = 10_000;
    const pending = makePendingChai();
    const executeTool = jest.fn(async (name: string, _args: unknown, ctx: { setPendingAction: (a: LumaPendingAction | null) => void }) => {
      if (name === 'propose_transaction') {
        ctx.setPendingAction(pending);
        return { status: 'awaiting_confirmation', prompt: pending.prompt };
      }
      return { status: 'ok' };
    });

    const h = createHarness({ clock: () => clock, executeTool });
    await h.start();
    h.active().onSetupComplete();
    await Promise.resolve();

    // Stage pending ₹10 chai expense
    h.active().onToolCall([{ id: 't1', name: 'propose_transaction' }]);
    await new Promise((r) => setTimeout(r, 0));
    expect(h.manager.getPendingAction()).toEqual(pending);

    // User says "Yes, add it."
    h.emitMic('YES', 0.14);
    h.active().onInputTranscript('Yes, add it.');
    clock += 1000;
    h.emitMic('SIL_END', 0.002);
    await new Promise((r) => setTimeout(r, 0));

    expect(h.persistPending).toHaveBeenCalledTimes(1);
    expect(h.manager.getPendingAction()).toBeNull();
    expect(h.getSnapshot().lastSavedMessage).toBe('Added ₹10 for Chai to your expenses.');

    // Even if Gemini ALSO invokes confirm_pending_action right after, no duplicate write happens
    h.active().onToolCall([{ id: 't2', name: 'confirm_pending_action' }]);
    await new Promise((r) => setTimeout(r, 0));
    expect(h.persistPending).toHaveBeenCalledTimes(1);
    expect(h.sentToolResponses[h.sentToolResponses.length - 1]?.[0]?.response).toMatchObject({
      status: 'already_saved',
    });

    // Stage another pending expense and cancel via "No, cancel it."
    h.active().onToolCall([{ id: 't3', name: 'propose_transaction' }]);
    await new Promise((r) => setTimeout(r, 0));
    h.emitMic('NO', 0.12);
    h.active().onInputTranscript('No, cancel it.');
    clock += 1000;
    h.emitMic('SIL_END2', 0.002);
    await new Promise((r) => setTimeout(r, 0));

    expect(h.manager.getPendingAction()).toBeNull();
    expect(h.persistPending).toHaveBeenCalledTimes(1);
    expect(h.getSnapshot().lumaTranscript).toContain('Cancelled');
    await h.manager.stop();
  });

  it('supports barge-in interruption, empty-reply recovery, and quota failover preserving pendingAction', async () => {
    await saveGeminiApiKeySlot(1, 'AIzaRelKey1111111');
    await saveGeminiApiKeySlot(2, 'AIzaRelKey2222222');

    let clock = 20_000;
    const pending = makePendingChai();
    const h = createHarness({
      clock: () => clock,
      useRealKeyStore: true,
      executeTool: jest.fn(async (_n, _a, ctx) => {
        ctx.setPendingAction(pending);
        return { status: 'awaiting_confirmation' };
      }),
    });

    await h.start();
    h.active().onSetupComplete();
    await Promise.resolve();

    // 1. Empty assistant turn after a real VAD utterance shows honest recovery message
    h.emitMic('U1', 0.12);
    clock += 1000;
    h.emitMic('END', 0.002);
    expect(h.getSnapshot().state).toBe('thinking');
    h.active().onTurnComplete();
    expect(h.getSnapshot().lumaTranscript).toContain("Didn't catch a response");
    expect(h.getSnapshot().state).toBe('listening');

    // 2. Barge-in interrupts playback immediately
    h.emitSpeaking(true);
    h.manager.handleBargeIn();
    expect(h.audioOutput.interrupt).toHaveBeenCalled();
    expect(h.getSnapshot().state).toBe('interrupted');

    // 3. Stage pending action, hit quota on Key 1 -> failover to Key 2 preserving pendingAction
    h.active().onToolCall([{ id: 'tc_fail', name: 'propose_transaction' }]);
    await new Promise((r) => setTimeout(r, 0));
    h.active().onError(new GeminiLiveError('quota', 'RESOURCE_EXHAUSTED'));
    await new Promise((r) => setTimeout(r, 0));

    expect(h.connections).toHaveLength(2);
    expect(h.connections[1]!.apiKey).toBe('AIzaRelKey2222222');
    expect(h.manager.getPendingAction()).toEqual(pending);
    h.active().onSetupComplete();
    expect(h.getSnapshot().lumaTranscript).toContain('Reconnected using Key 2');
    expect(h.persistPending).not.toHaveBeenCalled();

    await h.manager.stop();
    expect(SecureStore.getItemAsync).toHaveBeenCalled();
  });
});
