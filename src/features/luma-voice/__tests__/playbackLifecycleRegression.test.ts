import { Platform } from 'react-native';
import { doc, getDocs, increment, Timestamp, writeBatch } from '@react-native-firebase/firestore';

import { useAuthStore } from '@/features/auth/authStore';
import { computeThirtyDayBudgetMetrics } from '@/features/budgets/budgetMath';
import {
  clearAiCommandDedupeCache,
  clearTransactionRequestDedupeCache,
} from '@/features/transactions/api';
import type { Category, UserProfile } from '@/types/finance';

import { AudioOutputManager } from '../audioOutputManager';
import {
  DEFAULT_LIVE_MAX_OUTPUT_TOKENS,
  GeminiLiveClient,
  type GeminiLiveCallbacks,
} from '../geminiLiveClient';
import { clearLumaActionDedupeCache, executeLumaToolCall } from '../lumaTools';
import {
  LumaVoiceSessionManager,
  type LumaSessionSnapshot,
} from '../lumaVoiceSessionManager';
import { bytesToBase64, int16PcmToBase64 } from '../pcmAudio';

jest.mock('@/lib/firebase', () => ({
  getFirebaseServices: jest.fn(() => ({
    app: {},
    auth: {},
    firestore: {},
    appCheck: null,
    config: {},
  })),
  requireFirebaseServices: jest.fn(() => ({
    app: {},
    auth: {},
    firestore: {},
    appCheck: null,
    config: {},
  })),
}));

const mockAudioNodes: {
  enqueueBuffer: jest.Mock;
  clearBuffers: jest.Mock;
  start: jest.Mock;
  stop: jest.Mock;
  connect: jest.Mock;
  disconnect: jest.Mock;
  onbufferended: ((ev: { bufferId: string; isLastBufferInQueue: boolean }) => void) | null;
}[] = [];

const mockDecodeOrder: string[] = [];
let mockNextBufferId = 1;
let mockShouldFailDecode = false;
let mockDecodeDelayMs = 0;

jest.mock('react-native-audio-api', () => ({
  AudioContext: class MockAudioContext {
    destination = {};
    createBufferQueueSource() {
      const node = {
        enqueueBuffer: jest.fn(() => `buf_${mockNextBufferId++}`),
        clearBuffers: jest.fn(),
        start: jest.fn(),
        stop: jest.fn(),
        connect: jest.fn(),
        disconnect: jest.fn(),
        onbufferended: null,
      };
      mockAudioNodes.push(node);
      return node;
    }
    async decodePCMInBase64(b64: string) {
      if (mockDecodeDelayMs > 0) {
        await new Promise((r) => setTimeout(r, mockDecodeDelayMs));
      }
      if (mockShouldFailDecode) {
        throw new Error('Native decoder error');
      }
      mockDecodeOrder.push(b64);
      return { raw: b64 };
    }
    async resume() {
      return undefined;
    }
    async close() {
      return undefined;
    }
  },
}));

function makePcmChunk(durationMs: number, sampleVal = 6000): string {
  const sampleCount = Math.max(1, Math.round((24_000 * durationMs) / 1000));
  const samples = new Int16Array(sampleCount).fill(sampleVal);
  return int16PcmToBase64(samples);
}

const CATEGORIES: Category[] = [
  { id: 'food', name: 'Food', emoji: '🍔', color: '#0F5C55', isDefault: true },
  { id: 'other', name: 'Other', emoji: '✨', color: '#0F5C55', isDefault: true },
];

const BUDGET_PROFILE: UserProfile = {
  name: 'Sahib',
  currency: 'INR',
  monthlyIncome: 5000000,
  monthlyBudgetLimit: 498000, // ~₹166/day over 30 days
  budgetCycleStartKey: '2026-12-01',
  onboardingDone: true,
  createdAt: null,
  balances: { bank: 2000000, cash: 500000 },
};

function createSessionHarness() {
  let activeCallbacks: GeminiLiveCallbacks | null = null;
  let activeIsPlaybackActive: (() => boolean) | undefined;
  let audioCallbacks: {
    onPlaybackLevel: (level: number) => void;
    onSpeakingStateChange: (speaking: boolean) => void;
    onError: (msg: string) => void;
  } | null = null;
  let micChunkCb: ((b64: string, level: number, durationMs?: number) => void) | null = null;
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
  const stateHistory: LumaSessionSnapshot['state'][] = [];
  const audioInterrupt = jest.fn();
  const audioEnqueue = jest.fn();
  const sendAudioChunkBase64 = jest.fn();
  const sendToolResponses = jest.fn();
  const close = jest.fn();

  const manager = new LumaVoiceSessionManager({
    liveClient: {
      connect: jest.fn((params) => {
        activeCallbacks = params.callbacks;
        activeIsPlaybackActive = params.isPlaybackActive;
      }),
      triggerOpeningGreeting: jest.fn(),
      sendAudioChunkBase64,
      sendAudioStreamEnd: jest.fn(),
      sendTextTurn: jest.fn(),
      sendToolResponses,
      close,
    },
    audioInput: {
      ensurePermission: jest.fn(async () => true),
      start: jest.fn(async (cbs) => {
        micChunkCb = cbs.onPcmChunkBase64;
      }),
      stop: jest.fn(async () => undefined),
      setMuted: jest.fn(),
    },
    audioOutput: {
      initialize: jest.fn((cbs) => {
        audioCallbacks = cbs;
      }),
      enqueuePcm24kBase64: audioEnqueue,
      interrupt: audioInterrupt,
      dispose: jest.fn(async () => undefined),
    },
    getApiKey: async () => 'AIzaTestKey',
    checkNetwork: async () => ({ isConnected: true, isInternetReachable: true }),
    persistDiagnostic: jest.fn(),
    executeTool: executeLumaToolCall,
  });

  return {
    manager,
    sendAudioChunkBase64,
    sendToolResponses,
    audioEnqueue,
    audioInterrupt,
    close,
    stateHistory,
    getSnapshot: () => snapshot,
    getLive: () => activeCallbacks!,
    isPlaybackActive: () => activeIsPlaybackActive?.() ?? false,
    setSpeaking: (speaking: boolean) => audioCallbacks?.onSpeakingStateChange(speaking),
    emitAudioError: (msg: string) => audioCallbacks?.onError(msg),
    emitMic: (level: number) => micChunkCb?.(bytesToBase64(new Uint8Array(640)), level, 20),
    start: async () => {
      await manager.start({
        profile: BUDGET_PROFILE,
        categories: CATEGORIES,
        budgets: [],
        model: 'gemini-live-1' as never,
        voiceName: 'Aoede' as never,
        callbacks: {
          onSnapshot: (patch) => {
            snapshot = { ...snapshot, ...patch };
            if (patch.state) stateHistory.push(patch.state);
          },
          onInputLevel: () => undefined,
          onOutputLevel: () => undefined,
        },
      });
      activeCallbacks?.onSetupComplete();
    },
  };
}

describe('Luma Live playback lifecycle & response completion regression', () => {
  const originalOS = Platform.OS;

  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    Object.defineProperty(Platform, 'OS', { value: 'android', configurable: true });
    mockAudioNodes.length = 0;
    mockDecodeOrder.length = 0;
    mockNextBufferId = 1;
    mockShouldFailDecode = false;
    mockDecodeDelayMs = 0;
    clearTransactionRequestDedupeCache();
    clearAiCommandDedupeCache();
    clearLumaActionDedupeCache();

    useAuthStore.setState({
      user: { uid: 'u1', email: 'sahib@example.com', displayName: 'Sahib', photoURL: null },
      initialized: true,
      onboardingDone: true,
    });

    (Timestamp.fromDate as jest.Mock).mockImplementation((d: Date) => ({
      toDate: () => d,
      seconds: Math.floor(d.getTime() / 1000),
      nanoseconds: 0,
    }));
    (Timestamp.now as jest.Mock).mockImplementation(() => {
      const d = new Date();
      return {
        toDate: () => d,
        seconds: Math.floor(d.getTime() / 1000),
        nanoseconds: 0,
      };
    });
    (doc as jest.Mock).mockImplementation((...args: unknown[]) => {
      const parts = args.filter((a): a is string => typeof a === 'string');
      return parts.length > 0 ? { id: parts[parts.length - 1], path: parts.join('/') } : { id: 'tx_1', path: 'tx_1' };
    });
    (increment as jest.Mock).mockImplementation((n: number) => ({ __inc: n }));
    (getDocs as jest.Mock).mockResolvedValue({ docs: [] });
  });

  afterEach(() => {
    jest.useRealTimers();
    Object.defineProperty(Platform, 'OS', { value: originalOS, configurable: true });
  });

  it('keeps speaking=true until native onbufferended confirms drain (never cuts off on Date.now wall-clock drift) and preserves FIFO order', async () => {
    jest.useRealTimers();
    const speakingEvents: boolean[] = [];
    const errors: string[] = [];
    const out = new AudioOutputManager();
    out.initialize({
      onPlaybackLevel: () => undefined,
      onSpeakingStateChange: (s) => speakingEvents.push(s),
      onError: (e) => errors.push(e),
    });

    const node = mockAudioNodes[0]!;
    const chunk1 = makePcmChunk(80, 5000);
    const chunk2 = makePcmChunk(80, 7000);
    const chunk3 = makePcmChunk(80, 9000);

    out.enqueuePcm24kBase64(chunk1);
    out.enqueuePcm24kBase64(chunk2);
    out.enqueuePcm24kBase64(chunk3);

    // Wait past the decoded wall-clock envelope duration (240ms) + grace (320ms)
    // WITHOUT firing native onbufferended — simulates hardware audio lagging wall clock.
    await new Promise((r) => setTimeout(r, 700));

    expect(mockDecodeOrder).toEqual([chunk1, chunk2, chunk3]); // strict FIFO
    expect(node.enqueueBuffer).toHaveBeenCalledTimes(3);
    expect(node.start).toHaveBeenCalledTimes(1);
    expect(out.isPlaying()).toBe(true);
    expect(speakingEvents).toEqual([true]); // MUST NOT have emitted false prematurely!
    expect(errors).toEqual([]);

    // Now simulate native finishing buffers 1, 2, then 3 (last in queue)
    node.onbufferended?.({ bufferId: 'buf_1', isLastBufferInQueue: false });
    expect(out.isPlaying()).toBe(true);
    node.onbufferended?.({ bufferId: 'buf_2', isLastBufferInQueue: false });
    expect(out.isPlaying()).toBe(true);
    node.onbufferended?.({ bufferId: 'buf_3', isLastBufferInQueue: true });

    await new Promise((r) => setTimeout(r, 400));
    expect(out.isPlaying()).toBe(false);
    expect(speakingEvents).toEqual([true, false]);

    await out.dispose();
  });

  it('ignores stale onbufferended events after barge-in interrupt and handles decode errors safely', async () => {
    jest.useRealTimers();
    const speakingEvents: boolean[] = [];
    const errors: string[] = [];
    const out = new AudioOutputManager();
    out.initialize({
      onPlaybackLevel: () => undefined,
      onSpeakingStateChange: (s) => speakingEvents.push(s),
      onError: (e) => errors.push(e),
    });

    const node = mockAudioNodes[0]!;
    out.enqueuePcm24kBase64(makePcmChunk(120, 6000));
    await new Promise((r) => setTimeout(r, 40));
    expect(out.isPlaying()).toBe(true);

    // Interrupt immediately flushes queue
    out.interrupt();
    expect(out.isPlaying()).toBe(false);
    expect(node.clearBuffers).toHaveBeenCalledTimes(1);

    // Start a new turn; stale buf_1 ending MUST NOT stop buf_2!
    out.enqueuePcm24kBase64(makePcmChunk(120, 6000));
    await new Promise((r) => setTimeout(r, 40));
    expect(out.isPlaying()).toBe(true);
    node.onbufferended?.({ bufferId: 'buf_1', isLastBufferInQueue: true });
    await new Promise((r) => setTimeout(r, 400));
    expect(out.isPlaying()).toBe(true);

    // Decode failure emits onError cleanly
    mockShouldFailDecode = true;
    out.enqueuePcm24kBase64(makePcmChunk(60, 6000));
    await new Promise((r) => setTimeout(r, 40));
    expect(errors).toEqual(['Native decoder error']);

    await out.dispose();
  });

  it('recovers automatically if Android drops the final onbufferended callback past decoded duration + safety margin', async () => {
    const speakingEvents: boolean[] = [];
    const out = new AudioOutputManager();
    out.initialize({
      onPlaybackLevel: () => undefined,
      onSpeakingStateChange: (s) => speakingEvents.push(s),
      onError: () => undefined,
    });

    out.enqueuePcm24kBase64(makePcmChunk(100, 6000));
    // Flush async decode + resume microtasks before advancing fake timers
    await jest.advanceTimersByTimeAsync(10);
    expect(out.isPlaying()).toBe(true);

    // Advance past 100ms audio + 2500ms safety margin
    await jest.advanceTimersByTimeAsync(3_000);
    expect(out.isPlaying()).toBe(false);
    expect(speakingEvents).toEqual([true, false]);

    await out.dispose();
  });

  it('does NOT close GeminiLiveClient idle timer while playback is still active (>28s long response)', () => {
    let playbackActive = true;
    const errors: string[] = [];
    let mockWs: {
      onopen: (() => void) | null;
      onmessage: ((ev: { data: string }) => void) | null;
      send: jest.Mock;
      close: jest.Mock;
    } | null = null;

    class FakeWS {
      onopen: (() => void) | null = null;
      onmessage: ((ev: { data: string }) => void) | null = null;
      onerror = null;
      onclose = null;
      binaryType = '';
      send = jest.fn();
      close = jest.fn();
      constructor() {
        mockWs = this;
      }
    }

    expect(DEFAULT_LIVE_MAX_OUTPUT_TOKENS).toBeGreaterThanOrEqual(1024);

    const client = new GeminiLiveClient();
    client.connect({
      apiKey: 'AIzaTest',
      model: 'gemini-live-1' as never,
      voiceName: 'Aoede' as never,
      systemInstruction: 'Test',
      tools: [],
      WebSocketImpl: FakeWS as unknown as typeof WebSocket,
      isPlaybackActive: () => playbackActive,
      callbacks: {
        onSetupComplete: () => undefined,
        onAudioChunk24k: () => undefined,
        onInputTranscript: () => undefined,
        onOutputTranscript: () => undefined,
        onInterrupted: () => undefined,
        onTurnComplete: () => undefined,
        onToolCall: () => undefined,
        onError: (e) => errors.push(e.kind),
        onClose: () => undefined,
      },
    });

    mockWs!.onopen?.();
    mockWs!.onmessage?.({ data: JSON.stringify({ setupComplete: {} }) });

    // Simulate 35 seconds of local audio playback after Gemini stopped sending WS frames
    jest.advanceTimersByTime(35_000);
    expect(errors).toEqual([]);
    expect(mockWs!.close).not.toHaveBeenCalled();

    // Now playback ends; next idle period closes cleanly
    playbackActive = false;
    jest.advanceTimersByTime(30_000);
    expect(errors).toEqual(['timeout']);
    expect(mockWs!.close).toHaveBeenCalled();
  });

  it('keeps Luma speaking on budget carryover answer (computed via budgetMath) across delayed chunks and early turnComplete', async () => {
    // Verify deterministic calculation (not hardcoded!)
    const now = new Date(2026, 11, 2, 12, 0, 0);
    const yesterdaySpentMinor = 36600; // ₹166 base + ₹200 overspend
    const expected = computeThirtyDayBudgetMetrics({
      monthlyBudgetMinor: 498000,
      cycleStartKey: '2026-12-01',
      transactions: [
        {
          amount: yesterdaySpentMinor,
          type: 'expense',
          categoryId: 'food',
          date: new Date(2026, 11, 1, 12, 0, 0),
        },
      ],
      now,
    });
    expect(expected.baseDailyAllowanceMinor).toBe(16600);
    expect(expected.carryoverFromPriorDaysMinor).toBe(-20000);
    expect(expected.todayOpeningAllowanceMinor).toBe(0);

    const h = createSessionHarness();
    await h.start();

    // Turn 1: delayed multi-chunk budget explanation
    h.getLive().onOutputTranscript('If you overspent by ₹200 yesterday, ');
    h.getLive().onAudioChunk24k(makePcmChunk(200));
    h.setSpeaking(true);
    expect(h.getSnapshot().state).toBe('luma_speaking');
    expect(h.isPlaybackActive()).toBe(true);

    // Even if audio drains momentarily BEFORE turnComplete arrives, Luma MUST stay speaking
    // and suppress speaker echo so Gemini does not self-interrupt!
    h.setSpeaking(false);
    expect(h.getSnapshot().state).toBe('luma_speaking');
    h.emitMic(0.8);
    expect(h.sendAudioChunkBase64).not.toHaveBeenCalled();

    // Delayed second chunk arrives — transcript MUST NOT be wiped!
    h.getLive().onOutputTranscript('today’s available budget drops to ₹0.');
    h.getLive().onAudioChunk24k(makePcmChunk(200));
    h.setSpeaking(true);
    expect(h.getSnapshot().lumaTranscript).toContain('If you overspent by ₹200 yesterday');
    expect(h.getSnapshot().lumaTranscript).toContain('₹0');

    // Gemini sends turnComplete BEFORE hardware playback finishes draining
    h.getLive().onTurnComplete();
    expect(h.getSnapshot().state).toBe('luma_speaking');
    expect(h.isPlaybackActive()).toBe(true);

    // Hardware audio finally drains -> cleanly returns to listening!
    h.setSpeaking(false);
    expect(h.getSnapshot().state).toBe('listening');
    expect(h.isPlaybackActive()).toBe(false);

    // Short -> long -> short turn sequence
    h.getLive().onOutputTranscript('Sure!');
    h.getLive().onAudioChunk24k(makePcmChunk(80));
    h.setSpeaking(true);
    h.getLive().onTurnComplete();
    expect(h.getSnapshot().state).toBe('luma_speaking');
    h.setSpeaking(false);
    expect(h.getSnapshot().state).toBe('listening');

    // Explain-only query with no tool calls
    h.getLive().onOutputTranscript('Carryover rolls yesterday’s balance into today.');
    h.getLive().onAudioChunk24k(makePcmChunk(80));
    h.setSpeaking(true);
    h.getLive().onTurnComplete();
    h.setSpeaking(false);
    expect(h.getSnapshot().state).toBe('listening');
    expect(h.sendToolResponses).not.toHaveBeenCalled();

    await h.manager.stop();
  });

  it('handles chai ₹10 confirm-once, genuine barge-in, and playback error recovery cleanly', async () => {
    const batches: unknown[] = [];
    (writeBatch as jest.Mock).mockImplementation(() => ({
      set: jest.fn(),
      delete: jest.fn(),
      commit: jest.fn(async () => {
        batches.push(true);
      }),
    }));

    const h = createSessionHarness();
    await h.start();

    // Stage ₹10 chai expense via tool call
    h.getLive().onToolCall([
      {
        id: 'tc_1',
        name: 'propose_transaction',
        args: { amountMajor: 10, type: 'expense', description: 'Chai' },
      },
    ]);
    await Promise.resolve();
    await Promise.resolve();
    expect(h.getSnapshot().pendingAction).not.toBeNull();
    expect(batches).toHaveLength(0);

    // Confirm once -> writes exactly once
    await h.manager.confirmPendingActionFromUi();
    expect(batches).toHaveLength(1);
    expect(h.getSnapshot().pendingAction).toBeNull();

    // Repeat confirm tool call -> deduped, never writes twice
    h.getLive().onToolCall([{ id: 'tc_2', name: 'confirm_pending_action', args: {} }]);
    await Promise.resolve();
    await Promise.resolve();
    expect(batches).toHaveLength(1);

    // Genuine user barge-in while Luma is speaking halts audio and returns to listening
    h.getLive().onAudioChunk24k(makePcmChunk(300));
    h.setSpeaking(true);
    expect(h.getSnapshot().state).toBe('luma_speaking');
    h.manager.handleBargeIn();
    expect(h.audioInterrupt).toHaveBeenCalled();
    expect(h.getSnapshot().state).toBe('interrupted');
    jest.advanceTimersByTime(400);
    expect(h.getSnapshot().state).toBe('listening');

    // Playback failure transitions to error cleanly (never stuck in luma_speaking)
    h.getLive().onAudioChunk24k(makePcmChunk(300));
    h.setSpeaking(true);
    h.emitAudioError('Audio playback failed');
    expect(h.getSnapshot().state).toBe('error');
    expect(h.getSnapshot().errorMessage).toBe('Audio playback failed');

    await h.manager.stop();
  });
});
