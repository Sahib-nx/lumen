import {
  GeminiLiveClient,
  GeminiLiveError,
  normalizeLiveUsageMetadata,
  type GeminiLiveCallbacks,
} from '../geminiLiveClient';
import {
  appendLumaLiveSessionDiagnostic,
  clearLumaLiveSessionDiagnostics,
  LumaLiveDiagnosticsCollector,
  listLumaLiveSessionDiagnostics,
  MAX_LIVE_DIAGNOSTIC_SESSIONS,
  type LumaLiveSessionDiagnostic,
} from '../lumaLiveDiagnostics';
import { LumaVoiceSessionManager } from '../lumaVoiceSessionManager';
import { LUMA_LIVE_TOOL_DECLARATIONS } from '../lumaTools';

class MockWebSocket {
  static instances: MockWebSocket[] = [];
  url: string;
  binaryType = '';
  sent: string[] = [];
  onopen: (() => void) | null = null;
  onmessage: ((ev: { data: unknown }) => void) | null = null;
  onerror: ((ev?: { message?: string }) => void) | null = null;
  onclose: ((ev: { code: number; reason: string }) => void) | null = null;

  constructor(url: string) {
    this.url = url;
    MockWebSocket.instances.push(this);
  }

  send(data: string) {
    this.sent.push(data);
  }

  close(code = 1000, reason = '') {
    this.onclose?.({ code, reason });
  }
}

function makeNoopCallbacks(overrides: Partial<GeminiLiveCallbacks> = {}): GeminiLiveCallbacks {
  return {
    onSetupComplete: () => undefined,
    onAudioChunk24k: () => undefined,
    onInputTranscript: () => undefined,
    onOutputTranscript: () => undefined,
    onInterrupted: () => undefined,
    onTurnComplete: () => undefined,
    onToolCall: () => undefined,
    onUsageMetadata: () => undefined,
    onError: () => undefined,
    onClose: () => undefined,
    ...overrides,
  };
}

function connectMockClient(overrides: Partial<GeminiLiveCallbacks> = {}) {
  const client = new GeminiLiveClient();
  client.connect({
    apiKey: 'AIzaLiveKey',
    model: 'gemini-live-1',
    voiceName: 'Aoede',
    systemInstruction: 'Test',
    tools: LUMA_LIVE_TOOL_DECLARATIONS,
    WebSocketImpl: MockWebSocket as unknown as typeof WebSocket,
    callbacks: makeNoopCallbacks(overrides),
  });
  const ws = MockWebSocket.instances[MockWebSocket.instances.length - 1]!;
  ws.onopen?.();
  ws.onmessage?.({ data: JSON.stringify({ setupComplete: {} }) });
  return { client, ws };
}

const NO_USAGE = {
  inputTokenCount: null,
  outputTokenCount: null,
  totalTokenCount: null,
  cachedContentTokenCount: null,
  toolUsePromptTokenCount: null,
  thoughtsTokenCount: null,
  inputAudioTokenCount: null,
  inputTextTokenCount: null,
  outputAudioTokenCount: null,
  outputTextTokenCount: null,
};

describe('GeminiLiveClient usageMetadata capture', () => {
  beforeEach(() => {
    MockWebSocket.instances = [];
  });

  it('normalizes documented LiveUsageMetadata fields including modality details', () => {
    const usage = normalizeLiveUsageMetadata({
      promptTokenCount: 54,
      responseTokenCount: 20,
      totalTokenCount: 74,
      cachedContentTokenCount: 12,
      toolUsePromptTokenCount: 3,
      thoughtsTokenCount: 7,
      promptTokensDetails: [
        { modality: 'AUDIO', tokenCount: 40 },
        { modality: 'TEXT', tokenCount: 14 },
      ],
      responseTokensDetails: [
        { modality: 'AUDIO', tokenCount: 18 },
        { modality: 'TEXT', tokenCount: 2 },
      ],
    });
    expect(usage).toEqual({
      inputTokenCount: 54,
      outputTokenCount: 20,
      totalTokenCount: 74,
      cachedContentTokenCount: 12,
      toolUsePromptTokenCount: 3,
      thoughtsTokenCount: 7,
      inputAudioTokenCount: 40,
      inputTextTokenCount: 14,
      outputAudioTokenCount: 18,
      outputTextTokenCount: 2,
    });
  });

  it('sums duplicate modality entries and accepts generateContent naming aliases', () => {
    const usage = normalizeLiveUsageMetadata({
      promptTokenCount: 100,
      candidatesTokenCount: 40,
      totalTokenCount: 140,
      promptTokensDetails: [
        { modality: 'AUDIO', tokenCount: 30 },
        { modality: 'AUDIO', tokenCount: 10 },
      ],
      candidatesTokensDetails: [{ modality: 'TEXT', tokenCount: 40 }],
    });
    expect(usage.inputTokenCount).toBe(100);
    expect(usage.outputTokenCount).toBe(40);
    expect(usage.inputAudioTokenCount).toBe(40);
    expect(usage.inputTextTokenCount).toBeNull();
    expect(usage.outputTextTokenCount).toBe(40);
    expect(usage.outputAudioTokenCount).toBeNull();
  });

  it('marks non-numeric or absent usage fields as null, never zero', () => {
    const usage = normalizeLiveUsageMetadata({
      totalTokenCount: 74,
      inputTokenCount: 'not-a-number',
      promptTokensDetails: [{ modality: 'AUDIO', tokenCount: 'bad' }],
    });
    expect(usage.inputTokenCount).toBeNull();
    expect(usage.outputTokenCount).toBeNull();
    expect(usage.cachedContentTokenCount).toBeNull();
    expect(usage.toolUsePromptTokenCount).toBeNull();
    expect(usage.thoughtsTokenCount).toBeNull();
    expect(usage.inputAudioTokenCount).toBeNull();
    expect(usage.totalTokenCount).toBe(74);

    expect(normalizeLiveUsageMetadata(undefined)).toEqual(NO_USAGE);
  });

  it('fires onUsageMetadata when a frame carries usage and not when it does not', () => {
    const received: ReturnType<typeof normalizeLiveUsageMetadata>[] = [];
    const { ws } = connectMockClient({
      onUsageMetadata: (usage) => received.push(usage),
    });

    ws.onmessage?.({
      data: JSON.stringify({
        serverContent: { outputTranscription: { text: 'Hi' } },
        usageMetadata: {
          promptTokenCount: 50,
          responseTokenCount: 10,
          totalTokenCount: 60,
          promptTokensDetails: [{ modality: 'AUDIO', tokenCount: 45 }],
          responseTokensDetails: [{ modality: 'AUDIO', tokenCount: 9 }],
        },
      }),
    });
    ws.onmessage?.({
      data: JSON.stringify({ serverContent: { outputTranscription: { text: 'there' } } }),
    });
    ws.onmessage?.({
      data: JSON.stringify({ usageMetadata: { totalTokenCount: 250, inputTokenCount: 200 } }),
    });

    expect(received).toHaveLength(2);
    expect(received[0]).toMatchObject({
      inputTokenCount: 50,
      outputTokenCount: 10,
      totalTokenCount: 60,
      inputAudioTokenCount: 45,
      outputAudioTokenCount: 9,
      inputTextTokenCount: null,
      thoughtsTokenCount: null,
    });
    expect(received[1]).toMatchObject({
      inputTokenCount: 200,
      totalTokenCount: 250,
      outputTokenCount: null,
      inputAudioTokenCount: null,
    });
  });

  it('emits usage carried on frames that also hold an error or setupComplete', () => {
    const received: number[] = [];
    const client = new GeminiLiveClient();
    client.connect({
      apiKey: 'AIzaLiveKey',
      model: 'gemini-live-1',
      voiceName: 'Aoede',
      systemInstruction: 'Test',
      tools: [],
      WebSocketImpl: MockWebSocket as unknown as typeof WebSocket,
      callbacks: makeNoopCallbacks({
        onUsageMetadata: (usage) => received.push(usage.totalTokenCount ?? -1),
      }),
    });
    const ws = MockWebSocket.instances[MockWebSocket.instances.length - 1]!;
    ws.onopen?.();
    ws.onmessage?.({
      data: JSON.stringify({ setupComplete: {}, usageMetadata: { totalTokenCount: 5 } }),
    });
    ws.onmessage?.({
      data: JSON.stringify({
        error: { code: 429, message: 'RESOURCE_EXHAUSTED: quota exceeded', status: 'RESOURCE_EXHAUSTED' },
        usageMetadata: { totalTokenCount: 9 },
      }),
    });
    expect(received).toEqual([5, 9]);
    client.close();
  });
});

describe('LumaLiveDiagnosticsCollector', () => {
  it('records session counters, usage, quota errors, and disconnect, finishing once', () => {
    const persisted: LumaLiveSessionDiagnostic[] = [];
    const collector = new LumaLiveDiagnosticsCollector(
      (record) => persisted.push(record),
      'sess_1',
      1000
    );

    collector.onSetupComplete();
    collector.onUsageMetadata(
      { ...NO_USAGE, inputTokenCount: 50, totalTokenCount: 80 },
      1100
    );
    collector.onUsageMetadata(
      {
        inputTokenCount: 150,
        outputTokenCount: 60,
        totalTokenCount: 210,
        cachedContentTokenCount: 10,
        toolUsePromptTokenCount: 5,
        thoughtsTokenCount: null,
        inputAudioTokenCount: 130,
        inputTextTokenCount: 20,
        outputAudioTokenCount: 55,
        outputTextTokenCount: 5,
      },
      1200
    );
    collector.onUserTurn();
    collector.onUserTurn();
    collector.onAssistantTurn();
    collector.onToolCalls(2);
    collector.onError('quota', 'Gemini Live hit its free-tier limit right now.', 1300);
    collector.onDisconnect({ byClient: false, code: 1008, reason: 'RESOURCE_EXHAUSTED' });
    const record = collector.finish(2000);
    collector.finish(3000);

    expect(persisted).toHaveLength(1);
    expect(record.durationMs).toBe(1000);
    expect(record.endedAt).toBe(2000);
    expect(record.setupCompleted).toBe(true);
    expect(record.userTurnCount).toBe(2);
    expect(record.assistantTurnCount).toBe(1);
    expect(record.toolCallCount).toBe(2);
    expect(record.quotaErrorCount).toBe(1);
    expect(record.errors).toHaveLength(1);
    expect(record.usage).toEqual({
      usageFramesReceived: 2,
      lastUsageFrameAt: 1200,
      inputTokenCount: 150,
      outputTokenCount: 60,
      totalTokenCount: 210,
      cachedContentTokenCount: 10,
      toolUsePromptTokenCount: 5,
      thoughtsTokenCount: null,
      inputAudioTokenCount: 130,
      inputTextTokenCount: 20,
      outputAudioTokenCount: 55,
      outputTextTokenCount: 5,
    });
    expect(record.disconnect).toEqual({ byClient: false, code: 1008, reason: 'RESOURCE_EXHAUSTED' });
    expect(collector.isFinished()).toBe(true);
  });

  it('keeps usage fields null when the server never reports them', () => {
    const persisted: LumaLiveSessionDiagnostic[] = [];
    const collector = new LumaLiveDiagnosticsCollector(
      (record) => persisted.push(record),
      'sess_2',
      0
    );
    collector.onDisconnect({ byClient: false, code: 1006, reason: 'network drop' });
    collector.finish(500);

    expect(persisted).toHaveLength(1);
    expect(persisted[0]!.usage).toEqual({
      usageFramesReceived: 0,
      lastUsageFrameAt: null,
      ...NO_USAGE,
    });
  });

  it('redacts API-key-shaped strings from text fields', () => {
    const persisted: LumaLiveSessionDiagnostic[] = [];
    const collector = new LumaLiveDiagnosticsCollector(
      (record) => persisted.push(record),
      'sess_3',
      0
    );
    collector.onError(
      'invalid_key',
      'Key AIzaSyD-super-secret-key-12345 was rejected',
      10
    );
    collector.onDisconnect({
      byClient: false,
      code: 1007,
      reason: 'invalid key AIzaSyAnotherSecretKeyValue99',
    });
    collector.finish(20);

    const serialized = JSON.stringify(persisted[0]);
    expect(serialized).not.toContain('AIzaSy');
    expect(serialized).toContain('[redacted]');
  });
});

describe('LumaLive diagnostics storage', () => {
  beforeEach(() => {
    clearLumaLiveSessionDiagnostics();
  });

  it('keeps only a bounded number of the most recent records', () => {
    const total = MAX_LIVE_DIAGNOSTIC_SESSIONS + 15;
    for (let i = 0; i < total; i += 1) {
      appendLumaLiveSessionDiagnostic({
        sessionId: `sess_${i}`,
        startedAt: i * 100,
        endedAt: i * 100 + 1,
        durationMs: 1,
        setupCompleted: true,
        reconnectionAttempts: 0,
        userTurnCount: 0,
        assistantTurnCount: 0,
        toolCallCount: 0,
        usage: {
          usageFramesReceived: 0,
          lastUsageFrameAt: null,
          ...NO_USAGE,
        },
        errors: [],
        quotaErrorCount: 0,
        disconnect: null,
      });
    }

    const stored = listLumaLiveSessionDiagnostics();
    expect(stored).toHaveLength(MAX_LIVE_DIAGNOSTIC_SESSIONS);
    expect(stored[0]!.sessionId).toBe(`sess_${total - MAX_LIVE_DIAGNOSTIC_SESSIONS}`);
    expect(stored[stored.length - 1]!.sessionId).toBe(`sess_${total - 1}`);
  });
});

describe('LumaVoiceSessionManager diagnostic wiring', () => {
  interface StubLiveClient {
    connect: (params: { callbacks: GeminiLiveCallbacks }) => void;
    triggerOpeningGreeting: jest.Mock;
    sendAudioChunkBase64: jest.Mock;
    sendTextTurn: jest.Mock;
    sendToolResponses: jest.Mock;
    close: jest.Mock;
    emit: (invoke: (callbacks: GeminiLiveCallbacks) => void) => void;
  }

  function createStubLiveClient(): StubLiveClient {
    let callbacks: GeminiLiveCallbacks | null = null;
    return {
      connect: (params) => {
        callbacks = params.callbacks;
      },
      triggerOpeningGreeting: jest.fn(),
      sendAudioChunkBase64: jest.fn(),
      sendTextTurn: jest.fn(),
      sendToolResponses: jest.fn(),
      close: jest.fn(),
      emit: (invoke) => {
        if (callbacks) {
          invoke(callbacks);
        }
      },
    };
  }

  function createManager(stub: StubLiveClient) {
    const persisted: LumaLiveSessionDiagnostic[] = [];
    const manager = new LumaVoiceSessionManager({
      liveClient: stub,
      audioInput: {
        ensurePermission: async () => true,
        start: async () => undefined,
        stop: async () => undefined,
        setMuted: () => undefined,
      },
      audioOutput: {
        initialize: () => undefined,
        enqueuePcm24kBase64: () => undefined,
        interrupt: () => undefined,
        dispose: async () => undefined,
      },
      getApiKey: async () => 'AIzaSessionManagerSecretKey12345',
      checkNetwork: async () => ({ isConnected: true, isInternetReachable: true }),
      executeTool: async () => ({ status: 'awaiting_confirmation' as const, prompt: 'Add it?' }),
      persistDiagnostic: (record) => persisted.push(record),
    });
    return { manager, persisted };
  }

  async function startStubSession(manager: LumaVoiceSessionManager) {
    await manager.start({
      profile: null,
      categories: [],
      budgets: [],
      model: 'gemini-live-1',
      voiceName: 'Aoede',
      callbacks: {
        onSnapshot: () => undefined,
        onInputLevel: () => undefined,
        onOutputLevel: () => undefined,
      },
    });
  }

  it('records turns, tool calls, usage, and user-initiated disconnect on stop()', async () => {
    const stub = createStubLiveClient();
    const { manager, persisted } = createManager(stub);
    await startStubSession(manager);

    stub.emit((c) => c.onSetupComplete());
    stub.emit((c) => c.onInputTranscript('Add 250 for groceries'));
    stub.emit((c) =>
      c.onUsageMetadata?.({
        ...NO_USAGE,
        inputTokenCount: 90,
        outputTokenCount: 30,
        totalTokenCount: 120,
        inputAudioTokenCount: 85,
        outputAudioTokenCount: 28,
      })
    );
    stub.emit((c) => c.onTurnComplete());
    stub.emit((c) => c.onToolCall([{ id: 't1', name: 'propose_transaction' }]));
    await manager.stop();

    expect(persisted).toHaveLength(1);
    const record = persisted[0]!;
    expect(record.setupCompleted).toBe(true);
    expect(record.userTurnCount).toBe(1);
    expect(record.assistantTurnCount).toBe(1);
    expect(record.toolCallCount).toBe(1);
    expect(record.usage.inputTokenCount).toBe(90);
    expect(record.usage.outputTokenCount).toBe(30);
    expect(record.usage.totalTokenCount).toBe(120);
    expect(record.usage.inputAudioTokenCount).toBe(85);
    expect(record.usage.outputAudioTokenCount).toBe(28);
    expect(record.disconnect?.byClient).toBe(true);
    expect(record.durationMs).not.toBeNull();
    expect(JSON.stringify(record)).not.toContain('AIza');
  });

  it('counts one user turn per exchange, not one per transcript fragment', async () => {
    const stub = createStubLiveClient();
    const { manager, persisted } = createManager(stub);
    await startStubSession(manager);

    stub.emit((c) => c.onSetupComplete());
    stub.emit((c) => c.onInputTranscript('Add two'));
    stub.emit((c) => c.onInputTranscript(' hundred'));
    stub.emit((c) => c.onTurnComplete());
    stub.emit((c) => c.onInputTranscript('Thanks'));
    stub.emit((c) => c.onTurnComplete());
    await manager.stop();

    expect(persisted[0]!.userTurnCount).toBe(2);
    expect(persisted[0]!.assistantTurnCount).toBe(2);
  });

  it('persists a diagnostic when the connection drops before any usage arrives', async () => {
    const stub = createStubLiveClient();
    const { manager, persisted } = createManager(stub);
    await startStubSession(manager);

    stub.emit((c) => c.onSetupComplete());
    stub.emit((c) => c.onClose(1006, 'network drop'));
    await Promise.resolve();

    expect(persisted).toHaveLength(1);
    expect(persisted[0]!.usage.usageFramesReceived).toBe(0);
    expect(persisted[0]!.usage.totalTokenCount).toBeNull();
    expect(persisted[0]!.disconnect).toEqual({ byClient: false, code: 1006, reason: 'network drop' });
  });

  it('records quota errors and never retries or reconnects automatically', async () => {
    const stub = createStubLiveClient();
    const { manager, persisted } = createManager(stub);
    await startStubSession(manager);

    stub.emit((c) => c.onSetupComplete());
    stub.emit((c) =>
      c.onError(
        new GeminiLiveError('quota', 'Gemini Live hit its free-tier limit right now. Wait a bit and try again, or use Text AI.')
      )
    );

    expect(persisted).toHaveLength(1);
    expect(persisted[0]!.quotaErrorCount).toBe(1);
    expect(persisted[0]!.errors[0]!.kind).toBe('quota');
    expect(persisted[0]!.reconnectionAttempts).toBe(0);
    expect(stub.close).toHaveBeenCalled();
  });
});
