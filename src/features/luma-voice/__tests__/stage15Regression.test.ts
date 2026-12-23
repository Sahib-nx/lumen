import type { Category, UserProfile } from '@/types/finance';

import {
  buildLumaLiveSystemInstruction,
  GeminiLiveClient,
  type GeminiLiveCallbacks,
} from '../geminiLiveClient';
import {
  LumaVoiceSessionManager,
  type LumaSessionSnapshot,
} from '../lumaVoiceSessionManager';
import {
  buildOrbInjectScript,
  createOrbLevelThrottle,
  mapSessionToOrbState,
  parseOrbIncomingMessage,
} from '../orb/lumaOrbBridge';
import { VOICE_CORE_HTML } from '../orb/voiceCoreBundle';

const CATEGORIES: Category[] = [
  { id: 'food', name: 'Food', emoji: '🍔', color: '#0F5C55', isDefault: true },
  { id: 'personal_care', name: 'Personal Care', emoji: '🧴', color: '#6FC2B5', isDefault: false },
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

function createHarness(opts: {
  executeTool?: jest.Mock;
  persistPending?: jest.Mock;
  thinkingTimeoutMs?: number;
  noiseThinkingTimeoutMs?: number;
} = {}) {
  let liveCallbacks: GeminiLiveCallbacks | null = null;
  let micChunkCb: ((b64: string, lvl: number, durationMs?: number) => void) | null = null;
  let micLevelCb: ((lvl: number) => void) | null = null;
  let speakingChangeCb: ((speaking: boolean) => void) | null = null;
  let outputLevelCb: ((lvl: number) => void) | null = null;

  const sentAudio: string[] = [];
  const sentToolResponses: { id: string; name: string; response: Record<string, unknown> }[][] = [];
  const sentTexts: string[] = [];
  const inputLevels: number[] = [];
  const outputLevels: number[] = [];
  const stateHistory: string[] = [];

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
    sendToolResponses: jest.fn((r) => sentToolResponses.push(r)),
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
        micLevelCb = cbs.onLevel;
      }
    ),
    stop: jest.fn(async () => undefined),
    setMuted: jest.fn(),
  };

  const audioOutput = {
    initialize: jest.fn((cbs: { onPlaybackLevel: (lvl: number) => void; onSpeakingStateChange: (s: boolean) => void }) => {
      outputLevelCb = cbs.onPlaybackLevel;
      speakingChangeCb = cbs.onSpeakingStateChange;
    }),
    enqueuePcm24kBase64: jest.fn(),
    interrupt: jest.fn(),
    dispose: jest.fn(async () => undefined),
  };

  const executeTool = opts.executeTool ?? jest.fn(async () => ({ status: 'ok' }));
  const persistPending =
    opts.persistPending ??
    jest.fn(async () => ({
      ok: true as const,
      status: 'saved' as const,
      message: 'Added ₹250 for Hair comb to your expenses.',
    }));

  const manager = new LumaVoiceSessionManager({
    liveClient,
    audioInput,
    audioOutput,
    getApiKey: async () => 'AIzaTestKey',
    checkNetwork: async () => ({ isConnected: true, isInternetReachable: true }),
    executeTool,
    persistPending,
    thinkingTimeoutMs: opts.thinkingTimeoutMs ?? 120,
    noiseThinkingTimeoutMs: opts.noiseThinkingTimeoutMs ?? 60,
  });

  async function start() {
    await manager.start({
      profile: PROFILE,
      categories: CATEGORIES,
      budgets: [],
      model: 'gemini-live-1',
      voiceName: 'Aoede',
      callbacks: {
        onSnapshot: (patch) => {
          snapshot = { ...snapshot, ...patch };
          if (patch.state) stateHistory.push(patch.state);
        },
        onInputLevel: (lvl) => inputLevels.push(lvl),
        onOutputLevel: (lvl) => outputLevels.push(lvl),
      },
    });
  }

  return {
    manager,
    start,
    getSnapshot: () => snapshot,
    stateHistory,
    sentAudio,
    sentToolResponses,
    sentTexts,
    inputLevels,
    outputLevels,
    executeTool,
    persistPending,
    liveClient,
    audioOutput,
    emitSetup: () => liveCallbacks?.onSetupComplete(),
    emitInputTranscript: (text: string) => liveCallbacks?.onInputTranscript(text),
    emitOutputTranscript: (text: string) => liveCallbacks?.onOutputTranscript(text),
    emitAudioChunk: (b64: string) => liveCallbacks?.onAudioChunk24k(b64),
    emitTurnComplete: () => liveCallbacks?.onTurnComplete(),
    emitInterrupted: () => liveCallbacks?.onInterrupted(),
    emitToolCall: (calls: { id: string; name: string; args?: Record<string, unknown> }[]) =>
      liveCallbacks?.onToolCall(calls),
    emitMicChunk: (b64: string, lvl: number) => micChunkCb?.(b64, lvl),
    emitMicLevel: (lvl: number) => micLevelCb?.(lvl),
    emitSpeakingChange: (s: boolean) => speakingChangeCb?.(s),
    emitOutputLevel: (lvl: number) => outputLevelCb?.(lvl),
  };
}

describe('Stage 1.5 — Casual conversation recovery & offline custom Voice Core orb', () => {
  it('instructs Gemini Live to answer casual remarks like "So, you are Luma, huh?" without tools', () => {
    const prompt = buildLumaLiveSystemInstruction({
      firstName: 'Sahib',
      currencyCode: 'INR',
      currencySymbol: '₹',
      todayIso: '2026-12-20',
      categoryNames: ['Food', 'Personal Care'],
    });
    expect(prompt).toContain('So, you are Luma, huh?');
    expect(prompt).toContain('WITHOUT calling any tool');
    expect(prompt).toContain('propose_transaction');
  });

  it('handles "So, you are Luma, huh?" naturally with no tool call and returns to listening', async () => {
    const h = createHarness();
    await h.start();
    h.emitSetup();
    // Greeting completes
    h.emitOutputTranscript('Yes, Sahib. What can I do for you?');
    h.emitSpeakingChange(true);
    h.emitOutputLevel(0.6);
    h.emitSpeakingChange(false);
    h.emitTurnComplete();
    expect(h.getSnapshot().state).toBe('listening');

    // User asks the exact casual identity question
    h.emitInputTranscript('So, you are Luma, huh?');
    h.emitMicChunk('AAAA', 0.2);
    // Simulate response without any tool call
    h.emitAudioChunk('BBBB');
    h.emitOutputTranscript("That's right! I'm Luma, here to help you track money effortlessly.");
    h.emitSpeakingChange(true);
    expect(h.getSnapshot().state).toBe('luma_speaking');
    h.emitSpeakingChange(false);
    h.emitTurnComplete();

    expect(h.executeTool).not.toHaveBeenCalled();
    expect(h.getSnapshot().state).toBe('listening');
    expect(h.getSnapshot().lumaTranscript).toContain("I'm Luma");
    await h.manager.stop();
  });

  it('uses a local greeting on setup and recovers cleanly from a stalled model turn and room noise', async () => {
    jest.useFakeTimers();
    try {
      const h = createHarness({ thinkingTimeoutMs: 120, noiseThinkingTimeoutMs: 50 });
      await h.start();
      h.emitSetup();
      expect(h.liveClient.triggerOpeningGreeting).not.toHaveBeenCalled();
      expect(h.getSnapshot().state).toBe('listening');
      expect(h.getSnapshot().lumaTranscript).toBe('Yes, Sahib. What can I do for you?');

      // Stalled user utterance turn waits for full hangover, enters thinking, and recovers honestly
      h.emitInputTranscript('How much did I spend today?');
      h.emitMicChunk('VOICE', 0.25);
      expect(h.getSnapshot().state).toBe('user_speaking');
      jest.advanceTimersByTime(1000);
      h.emitMicChunk('SILENT', 0.005);
      expect(h.getSnapshot().state).toBe('thinking');
      jest.advanceTimersByTime(130);
      expect(h.getSnapshot().state).toBe('listening');
      expect(h.getSnapshot().lumaTranscript).toContain("Didn't catch a reply");

      // Brief noise spike with NO transcript also closes cleanly and recovers back to listening
      h.emitMicChunk('NOISE', 0.25);
      expect(h.getSnapshot().state).toBe('user_speaking');
      jest.advanceTimersByTime(1000);
      h.emitMicChunk('SILENT', 0.005);
      expect(h.getSnapshot().state).toBe('thinking');
      jest.advanceTimersByTime(130);
      expect(h.getSnapshot().state).toBe('listening');

      await h.manager.stop();
    } finally {
      jest.useRealTimers();
    }
  });

  it('handles empty tool calls, deduplicates tool IDs, and returns error response on tool failure', async () => {
    const failingTool = jest.fn(async () => {
      throw new Error('Firestore temporarily unavailable');
    });
    const h = createHarness({ executeTool: failingTool });
    await h.start();
    h.emitSetup();

    // Empty tool call array is safely ignored
    h.emitToolCall([]);
    expect(failingTool).not.toHaveBeenCalled();

    // Duplicate IDs execute only once and still send an error toolResponse so Gemini never hangs
    h.emitToolCall([
      { id: 'dup_1', name: 'get_budget_summary' },
      { id: 'dup_1', name: 'get_budget_summary' },
    ]);
    await Promise.resolve();
    await Promise.resolve();
    await new Promise((r) => setTimeout(r, 0));

    expect(failingTool).toHaveBeenCalledTimes(1);
    expect(h.sentToolResponses).toHaveLength(1);
    expect(h.sentToolResponses[0]?.[0]?.response).toMatchObject({
      status: 'error',
      message: 'Firestore temporarily unavailable',
    });

    // Duplicate call arriving in a second frame is also ignored
    h.emitToolCall([{ id: 'dup_1', name: 'get_budget_summary' }]);
    await new Promise((r) => setTimeout(r, 0));
    expect(failingTool).toHaveBeenCalledTimes(1);

    await h.manager.stop();
  });

  it('suppresses mic levels when muted and interrupts playback cleanly on barge-in', async () => {
    const h = createHarness();
    await h.start();
    h.emitSetup();
    h.emitTurnComplete();

    h.manager.setMuted(true);
    expect(h.getSnapshot().muted).toBe(true);
    expect(mapSessionToOrbState(h.getSnapshot().state, true).state).toBe('muted');
    h.emitMicLevel(0.8);
    expect(h.inputLevels[h.inputLevels.length - 1]).toBe(0);

    h.manager.setMuted(false);
    h.emitSpeakingChange(true);
    expect(h.getSnapshot().state).toBe('luma_speaking');
    h.manager.handleBargeIn();
    expect(h.audioOutput.interrupt).toHaveBeenCalled();
    expect(h.getSnapshot().state).toBe('interrupted');

    await h.manager.stop();
  });

  it('does not emit duplicate onTurnComplete when both generationComplete and turnComplete arrive', () => {
    let turns = 0;
    let mockWs: {
      onopen: (() => void) | null;
      onmessage: ((ev: { data: string }) => void) | null;
      send: () => void;
      close: () => void;
    } | null = null;

    class FakeWS {
      onopen: (() => void) | null = null;
      onmessage: ((ev: { data: string }) => void) | null = null;
      onerror = null;
      onclose = null;
      binaryType = '';
      constructor() {
        mockWs = this;
      }
      send() {
        return undefined;
      }
      close() {
        return undefined;
      }
    }

    const client = new GeminiLiveClient();
    client.connect({
      apiKey: 'AIzaTest',
      model: 'gemini-live-1',
      voiceName: 'Aoede',
      systemInstruction: 'Test',
      tools: [],
      WebSocketImpl: FakeWS as unknown as typeof WebSocket,
      callbacks: {
        onSetupComplete: () => undefined,
        onAudioChunk24k: () => undefined,
        onInputTranscript: () => undefined,
        onOutputTranscript: () => undefined,
        onInterrupted: () => undefined,
        onTurnComplete: () => {
          turns += 1;
        },
        onToolCall: () => undefined,
        onError: () => undefined,
        onClose: () => undefined,
      },
    });

    mockWs!.onopen?.();
    mockWs!.onmessage?.({ data: JSON.stringify({ setupComplete: {} }) });
    mockWs!.onmessage?.({ data: JSON.stringify({ toolCall: { functionCalls: [] } }) });
    mockWs!.onmessage?.({
      data: JSON.stringify({ serverContent: { outputTranscription: { text: 'Hi!' } } }),
    });
    mockWs!.onmessage?.({ data: JSON.stringify({ serverContent: { generationComplete: true } }) });
    mockWs!.onmessage?.({ data: JSON.stringify({ serverContent: { turnComplete: true } }) });

    expect(turns).toBe(1);
    client.close();
  });

  it('bundles the new Luna Voice Core orb 100% offline with all 8 states, shockwaves, no fake audio, and throttled bridge', () => {
    expect(VOICE_CORE_HTML).not.toMatch(/https?:\/\/cdn\.jsdelivr\.net/i);
    expect(VOICE_CORE_HTML).not.toMatch(/https?:\/\/fonts\.googleapis\.com/i);
    expect(VOICE_CORE_HTML).not.toContain('getUserMedia');
    expect(VOICE_CORE_HTML).not.toContain('SpeechRecognition');
    expect(VOICE_CORE_HTML).not.toContain('speechSynthesis');
    expect(VOICE_CORE_HTML).not.toContain('function sim(');
    expect(VOICE_CORE_HTML).toContain('window.lumaOrb');
    expect(VOICE_CORE_HTML).toContain('UnrealBloomPass');
    expect(VOICE_CORE_HTML).toContain('tintTo');
    expect(VOICE_CORE_HTML).toContain('nebRT');
    expect(VOICE_CORE_HTML).toContain('uRb[8]');
    expect(VOICE_CORE_HTML).toContain('function govern(');
    expect(VOICE_CORE_HTML).toContain('thinking');
    expect(VOICE_CORE_HTML).toContain('muted');
    expect(VOICE_CORE_HTML).toContain('connecting');
    expect(VOICE_CORE_HTML).toContain('error');

    expect(mapSessionToOrbState('idle', false).state).toBe('idle');
    expect(mapSessionToOrbState('connecting', false).state).toBe('connecting');
    expect(mapSessionToOrbState('listening', false).state).toBe('listening');
    expect(mapSessionToOrbState('user_speaking', false).state).toBe('listening');
    expect(mapSessionToOrbState('thinking', false).state).toBe('thinking');
    expect(mapSessionToOrbState('luma_speaking', false).state).toBe('talking');
    expect(mapSessionToOrbState('interrupted', false).state).toBe('interrupted');
    expect(mapSessionToOrbState('listening', true).state).toBe('muted');
    expect(mapSessionToOrbState('error', false).state).toBe('error');

    expect(buildOrbInjectScript({ type: 'state', state: 'thinking', label: 'Thinking' })).toContain(
      'window.lumaOrb.receive'
    );
    expect(parseOrbIncomingMessage(JSON.stringify({ type: 'ready' }))).toEqual({ type: 'ready' });
    expect(
      parseOrbIncomingMessage(JSON.stringify({ type: 'webgl_error', message: 'lost' }))
    ).toEqual({ type: 'webgl_error', message: 'lost' });

    const throttle = createOrbLevelThrottle(33, 0.02);
    expect(throttle.shouldSend(0.4, 100).send).toBe(true);
    expect(throttle.shouldSend(0.41, 110).send).toBe(false);
    expect(throttle.shouldSend(0.55, 140).send).toBe(true);
    // True silence (0) always passes immediately
    expect(throttle.shouldSend(0, 145).send).toBe(true);
  });
});
