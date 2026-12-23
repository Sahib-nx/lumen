import NetInfo from '@react-native-community/netinfo';
import { doc, increment, writeBatch } from '@react-native-firebase/firestore';

import { useAuthStore } from '@/features/auth/authStore';
import {
  clearAiCommandDedupeCache,
  clearTransactionRequestDedupeCache,
} from '@/features/transactions/api';
import type { Category, UserProfile } from '@/types/finance';

import { executeLumaToolCall, type LumaPendingAction } from '../lumaTools';
import { HEY_LUMA_MODEL_SPEC, NitroWakeWordEngine } from '../nitroWakeWordEngine';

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

const CATEGORIES: Category[] = [
  { id: 'food', name: 'Food & Dining', emoji: '🍔', color: '#0F5C55', isDefault: true },
  { id: 'personal_care', name: 'Personal Care', emoji: '🧴', color: '#6FC2B5', isDefault: false },
  { id: 'income', name: 'Income', emoji: '💼', color: '#0F5C55', isDefault: true },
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

describe('Luma financial tool confirmation flow and NitroWakeWordEngine lifecycle', () => {
  const batches: { sets: { ref: string; data: Record<string, unknown> }[] }[] = [];

  beforeEach(() => {
    batches.length = 0;
    jest.clearAllMocks();
    clearTransactionRequestDedupeCache();
    clearAiCommandDedupeCache();
    useAuthStore.setState({
      user: { uid: 'u1', email: 'sahib@example.com', displayName: 'Sahib', photoURL: null },
      initialized: true,
      onboardingDone: true,
    });

    (doc as jest.Mock).mockImplementation((...args: unknown[]) => {
      const parts = args.filter((a): a is string => typeof a === 'string');
      return parts.length > 0 ? parts.join('/') : 'users/u1/transactions/tx_luma_1';
    });
    (increment as jest.Mock).mockImplementation((n: number) => ({ __inc: n }));
    (writeBatch as jest.Mock).mockImplementation(() => {
      const rec = { sets: [] as { ref: string; data: Record<string, unknown> }[] };
      batches.push(rec);
      return {
        set: (ref: unknown, data: Record<string, unknown>) => rec.sets.push({ ref: String(ref), data }),
        delete: jest.fn(),
        commit: jest.fn(async () => undefined),
      };
    });
  });

  it('requires explicit confirmation before persisting expenses and prevents duplicates', async () => {
    let pending: LumaPendingAction | null = null;
    const savedMessages: string[] = [];
    const ctx = {
      profile: PROFILE,
      categories: CATEGORIES,
      budgets: [],
      getPendingAction: () => pending,
      setPendingAction: (action: LumaPendingAction | null) => {
        pending = action;
      },
      onActionPersisted: (msg: string) => savedMessages.push(msg),
    };

    const proposed = await executeLumaToolCall(
      'propose_transaction',
      {
        amountMajor: 250,
        type: 'expense',
        description: 'Hair comb',
        category: 'Personal Care',
      },
      ctx,
      new Date(2026, 11, 20, 10, 0, 0)
    );

    expect(proposed.status).toBe('awaiting_confirmation');
    expect(proposed.prompt).toBe('I found a ₹250 hair comb expense. Should I add it?');
    expect(batches).toHaveLength(0);

    // Confirm persists via shared addTransaction pipeline once
    const confirmed = await executeLumaToolCall('confirm_pending_action', {}, ctx);
    expect(confirmed.status).toBe('saved');
    expect(savedMessages).toEqual(['Added ₹250 for Hair comb to your expenses.']);
    expect(batches).toHaveLength(1);
    expect(pending).toBeNull();

    // Calling confirm again does not create a duplicate transaction
    const secondConfirm = await executeLumaToolCall('confirm_pending_action', {}, ctx);
    expect(secondConfirm.status).toBe('error');
    expect(batches).toHaveLength(1);

    // Balance read returns exact deterministic integer-paise figures
    const balances = await executeLumaToolCall('get_account_balances', {}, ctx);
    expect(balances).toMatchObject({
      bankBalance: '₹2,500',
      cashBalance: '₹500',
      totalBalance: '₹3,000',
    });
  });

  it('discards staged transaction on cancel without writing to Firestore', async () => {
    let pending: LumaPendingAction | null = null;
    const ctx = {
      profile: PROFILE,
      categories: CATEGORIES,
      budgets: [],
      getPendingAction: () => pending,
      setPendingAction: (action: LumaPendingAction | null) => {
        pending = action;
      },
    };

    await executeLumaToolCall(
      'propose_transaction',
      { amountMajor: 500, type: 'expense', description: 'Snacks' },
      ctx
    );
    expect(pending).not.toBeNull();

    const cancelled = await executeLumaToolCall('cancel_pending_action', {}, ctx);
    expect(cancelled.status).toBe('cancelled');
    expect(pending).toBeNull();
    expect(batches).toHaveLength(0);
  });

  it('propagates Firestore commit failures truthfully, keeps pendingAction for retry, and reports offline queued', async () => {
    let pending: LumaPendingAction | null = null;
    const savedMessages: string[] = [];
    const ctx = {
      profile: PROFILE,
      categories: CATEGORIES,
      budgets: [],
      getPendingAction: () => pending,
      setPendingAction: (action: LumaPendingAction | null) => {
        pending = action;
      },
      onActionPersisted: (msg: string) => savedMessages.push(msg),
    };

    await executeLumaToolCall(
      'propose_transaction',
      { amountMajor: 320, type: 'expense', description: 'Coffee' },
      ctx
    );
    expect(pending).not.toBeNull();

    // Online Firestore rejection must return error and keep pendingAction intact
    (NetInfo.fetch as jest.Mock).mockResolvedValueOnce({
      isConnected: true,
      isInternetReachable: true,
    });
    (writeBatch as jest.Mock).mockImplementationOnce(() => ({
      set: jest.fn(),
      delete: jest.fn(),
      commit: jest.fn(async () => {
        throw new Error('Permission denied');
      }),
    }));

    const failed = await executeLumaToolCall('confirm_pending_action', {}, ctx);
    expect(failed.status).toBe('error');
    expect(failed.message).toBe('Permission denied');
    expect(savedMessages).toHaveLength(0);
    expect(pending).not.toBeNull();

    // Offline commit must report queued, never saved
    (NetInfo.fetch as jest.Mock).mockResolvedValueOnce({
      isConnected: false,
      isInternetReachable: false,
    });
    const queued = await executeLumaToolCall('confirm_pending_action', {}, ctx);
    expect(queued.status).toBe('queued');
    expect(String(queued.confirmation)).toContain('Queued');
    expect(pending).toBeNull();
  });

  it('handles wake-word model_missing, permission_denied, start, pause, and dispose cleanly', async () => {
    // 1. Missing hey_luma.onnx asset reported honestly
    const missingEngine = new NitroWakeWordEngine({
      nativeOverride: {
        isLoaded: false,
        isListening: false,
        load: jest.fn(async () => {
          throw new Error('Asset hey_luma.onnx not found');
        }),
        unload: jest.fn(),
        start: jest.fn(async () => undefined),
        stop: jest.fn(),
        hasMicrophonePermission: () => true,
        requestMicrophonePermission: async () => true,
        addDetectionListener: () => () => undefined,
        addErrorListener: () => () => undefined,
      },
    });
    expect(await missingEngine.initialize()).toBe('model_missing');
    expect(missingEngine.getLastError()).toContain('hey_luma.onnx');

    // 2. Denied permission blocks listener start
    const deniedEngine = new NitroWakeWordEngine({
      nativeOverride: {
        isLoaded: false,
        isListening: false,
        load: jest.fn(async () => undefined),
        unload: jest.fn(),
        start: jest.fn(async () => undefined),
        stop: jest.fn(),
        hasMicrophonePermission: () => false,
        requestMicrophonePermission: async () => false,
        addDetectionListener: () => () => undefined,
        addErrorListener: () => () => undefined,
      },
    });
    expect(await deniedEngine.startListening()).toBe('permission_denied');

    // 3. Full happy-path start, detection, pause, and dispose
    let emitDetect: ((d: { keyword: string; score: number; timestamp: number }) => void) | undefined;
    let listeningFlag = false;
    const stopSpy = jest.fn(() => {
      listeningFlag = false;
    });
    const unloadSpy = jest.fn();
    const okEngine = new NitroWakeWordEngine({
      nativeOverride: {
        get isLoaded() {
          return true;
        },
        get isListening() {
          return listeningFlag;
        },
        load: jest.fn(async () => undefined),
        unload: unloadSpy,
        start: jest.fn(async () => {
          listeningFlag = true;
        }),
        stop: stopSpy,
        hasMicrophonePermission: () => true,
        requestMicrophonePermission: async () => true,
        addDetectionListener: (cb) => {
          emitDetect = cb;
          return () => {
            emitDetect = undefined;
          };
        },
        addErrorListener: () => () => undefined,
      },
    });

    const detected: string[] = [];
    okEngine.onWakeWordDetected((ev) => detected.push(ev.keyword));
    expect(await okEngine.startListening()).toBe('listening');
    emitDetect?.({ keyword: 'hey_luma', score: 0.91, timestamp: Date.now() });
    expect(detected).toEqual(['hey_luma']);

    await okEngine.stopListening();
    expect(stopSpy).toHaveBeenCalledTimes(1);
    expect(okEngine.getStatus()).toBe('paused');

    okEngine.dispose();
    expect(unloadSpy).toHaveBeenCalledTimes(1);
    expect(okEngine.getStatus()).toBe('uninitialized');
  });

  it('ignores mismatched keywords, cancels start when stopped mid-permission, and matches native spec', async () => {
    expect(HEY_LUMA_MODEL_SPEC).toMatchObject({
      sampleRate: 16000,
      chunkSamples: 1280,
      melContextSamples: 480,
      melWindowFrames: 76,
      melBins: 32,
      embeddingDim: 96,
      expectedInputShape: '[1, N, 96]',
      expectedOutputShape: '[1, 1]',
    });

    // 1. Mismatched keyword does not trigger callback
    let emitDetect: ((d: { keyword: string; score: number; timestamp: number }) => void) | undefined;
    const kwEngine = new NitroWakeWordEngine({
      nativeOverride: {
        isLoaded: true,
        isListening: false,
        load: jest.fn(async () => undefined),
        unload: jest.fn(),
        start: jest.fn(async () => undefined),
        stop: jest.fn(),
        hasMicrophonePermission: () => true,
        requestMicrophonePermission: async () => true,
        addDetectionListener: (cb) => {
          emitDetect = cb;
          return () => {
            emitDetect = undefined;
          };
        },
        addErrorListener: () => () => undefined,
      },
    });
    const hits: string[] = [];
    kwEngine.onWakeWordDetected((d) => hits.push(d.keyword));
    await kwEngine.startListening();
    emitDetect?.({ keyword: 'hey_jarvis', score: 0.99, timestamp: Date.now() });
    expect(hits).toEqual([]);
    emitDetect?.({ keyword: 'hey_luma', score: 0.92, timestamp: Date.now() });
    expect(hits).toEqual(['hey_luma']);
    kwEngine.dispose();

    // 2. Stopping while permission dialog is pending prevents opening the mic afterward
    let resolvePerm!: (granted: boolean) => void;
    const startSpy = jest.fn(async () => undefined);
    const raceEngine = new NitroWakeWordEngine({
      nativeOverride: {
        isLoaded: true,
        isListening: false,
        load: jest.fn(async () => undefined),
        unload: jest.fn(),
        start: startSpy,
        stop: jest.fn(),
        hasMicrophonePermission: () => false,
        requestMicrophonePermission: () =>
          new Promise<boolean>((resolve) => {
            resolvePerm = resolve;
          }),
        addDetectionListener: () => () => undefined,
        addErrorListener: () => () => undefined,
      },
    });

    await raceEngine.initialize();
    const pendingStart = raceEngine.startListening();
    await raceEngine.stopListening();
    resolvePerm(true);
    await pendingStart;
    expect(startSpy).not.toHaveBeenCalled();
    raceEngine.dispose();
  });
});
