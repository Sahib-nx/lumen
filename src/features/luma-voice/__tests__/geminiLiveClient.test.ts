import {
  buildGeminiLiveWsUrl,
  buildLumaGreeting,
  buildLumaLiveSystemInstruction,
  classifyLiveCloseError,
  decodeUtf8Bytes,
  GeminiLiveClient,
  GeminiLiveError,
} from '../geminiLiveClient';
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

function makeNoopCallbacks(overrides: Partial<Parameters<GeminiLiveClient['connect']>[0]['callbacks']> = {}) {
  return {
    onSetupComplete: () => undefined,
    onAudioChunk24k: () => undefined,
    onInputTranscript: () => undefined,
    onOutputTranscript: () => undefined,
    onInterrupted: () => undefined,
    onTurnComplete: () => undefined,
    onToolCall: () => undefined,
    onError: () => undefined,
    onClose: () => undefined,
    ...overrides,
  };
}

describe('GeminiLiveClient and personalized Luma greetings', () => {
  beforeEach(() => {
    MockWebSocket.instances = [];
  });

  it('builds personalized opening greeting with fallback when no name exists', () => {
    expect(buildLumaGreeting('Sahib Singh')).toBe('Yes, Sahib. What can I do for you?');
    expect(buildLumaGreeting('Friend')).toBe('Yes. What can I do for you?');
    expect(buildLumaGreeting(null)).toBe('Yes. What can I do for you?');
    expect(buildLumaGreeting('')).toBe('Yes. What can I do for you?');
  });

  it('supports both ephemeral access tokens and BYOK API key URL auth', () => {
    expect(() => buildGeminiLiveWsUrl({})).toThrow(GeminiLiveError);
    expect(buildGeminiLiveWsUrl({ apiKey: 'AIzaTest123' })).toContain('?key=AIzaTest123');
    expect(buildGeminiLiveWsUrl({ ephemeralAccessToken: 'tok_abc' })).toContain(
      '?access_token=tok_abc'
    );
  });

  it('classifies close reasons into understandable Live API errors', () => {
    expect(classifyLiveCloseError(1007, 'API_KEY_INVALID').kind).toBe('invalid_key');
    expect(classifyLiveCloseError(1008, 'RESOURCE_EXHAUSTED quota').kind).toBe('quota');
    expect(classifyLiveCloseError(1008, 'model not found').kind).toBe('model_unavailable');
    expect(classifyLiveCloseError(1006, '').kind).toBe('network');
  });

  it('completes setup handshake, streams PCM, handles barge-in interruption, and relays tool calls', () => {
    const events: string[] = [];
    const client = new GeminiLiveClient();

    client.connect({
      apiKey: 'AIzaLiveKey',
      model: 'gemini-live-1',
      voiceName: 'Aoede',
      systemInstruction: buildLumaLiveSystemInstruction({
        firstName: 'Sahib',
        currencyCode: 'INR',
        currencySymbol: '₹',
        todayIso: '2026-12-20',
        categoryNames: ['Food', 'Personal Care'],
      }),
      tools: LUMA_LIVE_TOOL_DECLARATIONS,
      WebSocketImpl: MockWebSocket as unknown as typeof WebSocket,
      callbacks: {
        onSetupComplete: () => events.push('setup'),
        onAudioChunk24k: (chunk) => events.push(`audio:${chunk}`),
        onInputTranscript: (t) => events.push(`in:${t}`),
        onOutputTranscript: (t) => events.push(`out:${t}`),
        onInterrupted: () => events.push('interrupted'),
        onTurnComplete: () => events.push('turnComplete'),
        onToolCall: (calls) => events.push(`tool:${calls[0]?.name}`),
        onError: (e) => events.push(`err:${e.kind}`),
        onClose: () => events.push('close'),
      },
    });

    const ws = MockWebSocket.instances[0]!;
    ws.onopen?.();
    const setupMsg = JSON.parse(ws.sent[0]!) as { setup: { model: string } };
    expect(setupMsg.setup.model).toBe('models/gemini-live-1');

    ws.onmessage?.({ data: JSON.stringify({ setupComplete: {} }) });
    expect(events).toContain('setup');

    client.triggerOpeningGreeting('Yes, Sahib. What can I do for you?');
    client.sendAudioChunkBase64('AAAA');
    expect(JSON.parse(ws.sent[2]!).realtimeInput.audio.mimeType).toBe(
      'audio/pcm;rate=16000'
    );
    expect(JSON.parse(ws.sent[2]!).realtimeInput.audio.data).toBe('AAAA');

    ws.onmessage?.({
      data: JSON.stringify({
        toolCall: {
          functionCalls: [
            { id: 'c1', name: 'propose_transaction', args: { amountMajor: 250, type: 'expense', description: 'Hair comb' } },
          ],
        },
        serverContent: {
          interrupted: true,
          inputTranscription: { text: '250 hair comb' },
          outputTranscription: { text: 'Should I add it?' },
          modelTurn: {
            parts: [{ inlineData: { mimeType: 'audio/pcm;rate=24000', data: 'BBBB' } }],
          },
          turnComplete: true,
        },
      }),
    });

    expect(events).toContain('tool:propose_transaction');
    expect(events).toContain('interrupted');
    expect(events).toContain('in:250 hair comb');
    expect(events).toContain('out:Should I add it?');
    expect(events).toContain('audio:BBBB');
    expect(events).toContain('turnComplete');

    client.sendToolResponses([{ id: 'c1', name: 'propose_transaction', response: { ok: true } }]);
    expect(JSON.parse(ws.sent[3]!).toolResponse.functionResponses[0].id).toBe('c1');
    client.close();
  });

  it('decodes binary ArrayBuffer, Uint8Array, and Blob-like frames including UTF-8 currency symbols', async () => {
    const events: string[] = [];
    const client = new GeminiLiveClient();
    client.connect({
      apiKey: 'AIzaLiveKey',
      model: 'gemini-live-1',
      voiceName: 'Aoede',
      systemInstruction: 'Test',
      tools: [],
      WebSocketImpl: MockWebSocket as unknown as typeof WebSocket,
      callbacks: makeNoopCallbacks({
        onSetupComplete: () => events.push('setup'),
        onOutputTranscript: (t) => events.push(`out:${t}`),
      }),
    });

    const ws = MockWebSocket.instances[0]!;
    expect(ws.binaryType).toBe('arraybuffer');
    ws.onopen?.();

    const encoder = new TextEncoder();
    const setupBytes = encoder.encode(JSON.stringify({ setupComplete: {} }));
    const arrayBuffer = setupBytes.buffer.slice(
      setupBytes.byteOffset,
      setupBytes.byteOffset + setupBytes.byteLength
    );
    ws.onmessage?.({ data: arrayBuffer });
    expect(events).toContain('setup');

    const msgBytes = encoder.encode(
      JSON.stringify({ serverContent: { outputTranscription: { text: 'Added ₹250' } } })
    );
    expect(decodeUtf8Bytes(msgBytes)).toContain('₹250');
    ws.onmessage?.({ data: msgBytes });
    expect(events).toContain('out:Added ₹250');

    // Blob-like async frame
    ws.onmessage?.({
      data: {
        text: async () => JSON.stringify({ serverContent: { outputTranscription: { text: 'Done!' } } }),
      },
    });
    await Promise.resolve();
    await Promise.resolve();
    expect(events).toContain('out:Done!');

    client.close();
  });

  it('emits a timeout error instead of hanging forever if setupComplete never arrives', () => {
    jest.useFakeTimers();
    try {
      const errors: GeminiLiveError[] = [];
      const client = new GeminiLiveClient();
      client.connect({
        apiKey: 'AIzaLiveKey',
        model: 'gemini-live-1',
        voiceName: 'Aoede',
        systemInstruction: 'Test',
        tools: [],
        connectTimeoutMs: 5000,
        WebSocketImpl: MockWebSocket as unknown as typeof WebSocket,
        callbacks: makeNoopCallbacks({
          onError: (e) => errors.push(e),
        }),
      });

      const ws = MockWebSocket.instances[0]!;
      ws.onopen?.();
      jest.advanceTimersByTime(5001);
      expect(errors).toHaveLength(1);
      expect(errors[0]!.kind).toBe('timeout');
      expect(errors[0]!.message).toContain('gemini-live-1');
    } finally {
      jest.useRealTimers();
    }
  });

  it('preserves the real server close reason when onerror precedes onclose', () => {
    const errors: GeminiLiveError[] = [];
    const client = new GeminiLiveClient();
    client.connect({
      apiKey: 'AIzaBadKey',
      model: 'gemini-live-1',
      voiceName: 'Aoede',
      systemInstruction: 'Test',
      tools: [],
      WebSocketImpl: MockWebSocket as unknown as typeof WebSocket,
      callbacks: makeNoopCallbacks({
        onError: (e) => errors.push(e),
      }),
    });

    const ws = MockWebSocket.instances[0]!;
    ws.onopen?.();
    ws.onerror?.({ message: 'generic transport failure' });
    ws.onclose?.({ code: 1007, reason: 'API key not valid. Please pass a valid API key.' });

    expect(errors).toHaveLength(1);
    expect(errors[0]!.kind).toBe('invalid_key');
    client.close();
  });
});
