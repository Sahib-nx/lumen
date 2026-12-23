import type {
  GeminiLiveModelId,
  GeminiLiveVoiceName,
} from './lumaVoiceSettingsStore';
import type { GeminiFunctionDeclaration } from './lumaTools';

export const GEMINI_LIVE_WS_BASE =
  'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent';

export type GeminiLiveErrorKind =
  | 'missing_key'
  | 'invalid_key'
  | 'model_unavailable'
  | 'quota'
  | 'network'
  | 'timeout'
  | 'unknown';

export class GeminiLiveError extends Error {
  readonly kind: GeminiLiveErrorKind;

  constructor(kind: GeminiLiveErrorKind, message: string) {
    super(message);
    this.name = 'GeminiLiveError';
    this.kind = kind;
  }
}

/**
 * Server-reported usage for one session, per the Live API's
 * `LiveUsageMetadata` message. `null` means the API did not report that
 * field; missing metadata is never treated as zero usage. Audio vs text
 * splits come from the ModalityTokenCount detail lists.
 */
export interface GeminiLiveUsageMetadata {
  inputTokenCount: number | null;
  outputTokenCount: number | null;
  totalTokenCount: number | null;
  cachedContentTokenCount: number | null;
  toolUsePromptTokenCount: number | null;
  thoughtsTokenCount: number | null;
  inputAudioTokenCount: number | null;
  inputTextTokenCount: number | null;
  outputAudioTokenCount: number | null;
  outputTextTokenCount: number | null;
}

function readCountAlias(
  raw: Record<string, unknown>,
  ...aliases: string[]
): number | null {
  for (const alias of aliases) {
    const value = raw[alias];
    if (typeof value === 'number' && Number.isFinite(value) && value >= 0) {
      return value;
    }
  }
  return null;
}

function readModalityTokenCount(
  raw: Record<string, unknown>,
  detailsFields: string[],
  modalityHint: 'AUDIO' | 'TEXT'
): number | null {
  let total: number | null = null;
  for (const detailsField of detailsFields) {
    const details = raw[detailsField];
    if (!Array.isArray(details)) {
      continue;
    }
    for (const entry of details) {
      if (!entry || typeof entry !== 'object') {
        continue;
      }
      const modality = String((entry as Record<string, unknown>).modality ?? '');
      const tokenCount = (entry as Record<string, unknown>).tokenCount;
      if (
        typeof tokenCount === 'number' &&
        Number.isFinite(tokenCount) &&
        tokenCount >= 0 &&
        modality.toUpperCase().includes(modalityHint)
      ) {
        total = (total ?? 0) + tokenCount;
      }
    }
  }
  return total;
}

/**
 * Normalizes a raw `usageMetadata` server field into the diagnostic shape.
 * Field names follow the documented LiveUsageMetadata (promptTokenCount,
 * responseTokenCount, promptTokensDetails, responseTokensDetails, ...); the
 * generateContent naming (candidatesTokenCount, candidatesTokensDetails) is
 * accepted as a defensive alias for API naming drift.
 */
export function normalizeLiveUsageMetadata(raw: unknown): GeminiLiveUsageMetadata {
  const source =
    raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    inputTokenCount: readCountAlias(source, 'promptTokenCount', 'inputTokenCount'),
    outputTokenCount: readCountAlias(
      source,
      'responseTokenCount',
      'candidatesTokenCount',
      'outputTokenCount'
    ),
    totalTokenCount: readCountAlias(source, 'totalTokenCount'),
    cachedContentTokenCount: readCountAlias(source, 'cachedContentTokenCount'),
    toolUsePromptTokenCount: readCountAlias(source, 'toolUsePromptTokenCount'),
    thoughtsTokenCount: readCountAlias(source, 'thoughtsTokenCount'),
    inputAudioTokenCount: readModalityTokenCount(source, ['promptTokensDetails'], 'AUDIO'),
    inputTextTokenCount: readModalityTokenCount(source, ['promptTokensDetails'], 'TEXT'),
    outputAudioTokenCount: readModalityTokenCount(
      source,
      ['responseTokensDetails', 'candidatesTokensDetails'],
      'AUDIO'
    ),
    outputTextTokenCount: readModalityTokenCount(
      source,
      ['responseTokensDetails', 'candidatesTokensDetails'],
      'TEXT'
    ),
  };
}

export interface GeminiLiveCallbacks {
  onSetupComplete: () => void;
  onAudioChunk24k: (base64Pcm24k: string) => void;
  onInputTranscript: (text: string) => void;
  onOutputTranscript: (text: string) => void;
  onInterrupted: () => void;
  onGenerationComplete?: () => void;
  onTurnComplete: () => void;
  onToolCall: (calls: { id: string; name: string; args?: Record<string, unknown> }[]) => void;
  onUsageMetadata?: (usage: GeminiLiveUsageMetadata) => void;
  onError: (error: GeminiLiveError) => void;
  onClose: (code: number, reason: string) => void;
}

export interface GeminiLiveConnectParams {
  apiKey?: string | null;
  /** Optional short-lived ephemeral token for future backend session minting. */
  ephemeralAccessToken?: string | null;
  model: GeminiLiveModelId;
  voiceName: GeminiLiveVoiceName;
  systemInstruction: string;
  tools: readonly GeminiFunctionDeclaration[];
  callbacks: GeminiLiveCallbacks;
  /** Returns true while Luma is still playing queued speech or awaiting turn completion. */
  isPlaybackActive?: () => boolean;
  WebSocketImpl?: typeof WebSocket;
  connectTimeoutMs?: number;
  idleTimeoutMs?: number;
  maxOutputTokens?: number;
}

const DEFAULT_CONNECT_TIMEOUT_MS = 15_000;
const ERROR_CLOSE_GRACE_MS = 1_500;
/** Close idle Live sessions promptly (~28s without speech or assistant output). */
export const DEFAULT_LIVE_IDLE_TIMEOUT_MS = 28_000;
/**
 * Caps runaway spoken responses while leaving enough headroom for longer
 * multi-step explanations (e.g. budget carryover math + native audio thoughts).
 */
export const DEFAULT_LIVE_MAX_OUTPUT_TOKENS = 1024;

export const LIVE_QUOTA_COOLDOWN_BASE_MS = 30_000;
export const LIVE_QUOTA_COOLDOWN_MAX_MS = 120_000;

let quotaCooldownUntilMs = 0;
let consecutiveQuotaErrors = 0;

/**
 * Returns remaining local retry-wait ms after a genuine quota/rate-limit error.
 * This is strictly a client-side backoff guard — never a claimed server reset time.
 */
export function getLiveQuotaCooldownRemainingMs(now = Date.now()): number {
  return Math.max(0, quotaCooldownUntilMs - now);
}

/** Records a genuine quota error with bounded exponential backoff (30s -> 60s -> 120s). */
export function recordLiveQuotaError(now = Date.now()): number {
  consecutiveQuotaErrors += 1;
  const delayMs = Math.min(
    LIVE_QUOTA_COOLDOWN_MAX_MS,
    LIVE_QUOTA_COOLDOWN_BASE_MS * 2 ** Math.max(0, consecutiveQuotaErrors - 1)
  );
  quotaCooldownUntilMs = Math.max(quotaCooldownUntilMs, now + delayMs);
  return delayMs;
}

/** Clears quota backoff after a successful setup handshake. */
export function resetLiveQuotaCooldown(): void {
  quotaCooldownUntilMs = 0;
  consecutiveQuotaErrors = 0;
}

function redactLiveSecret(value: unknown): unknown {
  if (typeof value === 'string') {
    return value.replace(/AIza[A-Za-z0-9_-]{10,}/g, '[redacted]');
  }
  return value;
}

function logLiveDiag(message: string, detail?: Record<string, unknown>): void {
  if (process.env.NODE_ENV === 'test') {
    return;
  }
  const safeMessage = redactLiveSecret(message) as string;
  if (detail) {
    const safeDetail: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(detail)) {
      safeDetail[key] = redactLiveSecret(val);
    }
    console.warn(`[LumaLive] ${safeMessage}`, safeDetail);
  } else {
    console.warn(`[LumaLive] ${safeMessage}`);
  }
}

/**
 * Decodes UTF-8 bytes without requiring global TextDecoder (safe on older Hermes/Android).
 */
export function decodeUtf8Bytes(bytes: Uint8Array): string {
  if (typeof TextDecoder === 'function') {
    try {
      return new TextDecoder('utf-8').decode(bytes);
    } catch {
      // Fall through to pure JS decoder
    }
  }
  let out = '';
  let i = 0;
  while (i < bytes.length) {
    const b1 = bytes[i++]!;
    if (b1 < 0x80) {
      out += String.fromCharCode(b1);
    } else if (b1 >= 0xc0 && b1 < 0xe0 && i < bytes.length) {
      const b2 = bytes[i++]!;
      out += String.fromCharCode(((b1 & 0x1f) << 6) | (b2 & 0x3f));
    } else if (b1 >= 0xe0 && b1 < 0xf0 && i + 1 < bytes.length) {
      const b2 = bytes[i++]!;
      const b3 = bytes[i++]!;
      out += String.fromCharCode(((b1 & 0x0f) << 12) | ((b2 & 0x3f) << 6) | (b3 & 0x3f));
    } else if (b1 >= 0xf0 && i + 2 < bytes.length) {
      const b2 = bytes[i++]!;
      const b3 = bytes[i++]!;
      const b4 = bytes[i++]!;
      const cp =
        ((b1 & 0x07) << 18) | ((b2 & 0x3f) << 12) | ((b3 & 0x3f) << 6) | (b4 & 0x3f);
      const adj = cp - 0x10000;
      out += String.fromCharCode(0xd800 + (adj >> 10), 0xdc00 + (adj & 0x3ff));
    }
  }
  return out;
}

function readBlobAsText(blob: Blob): Promise<string> {
  if (typeof blob.text === 'function') {
    return blob.text();
  }
  if (typeof FileReader === 'function') {
    return new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
      reader.onerror = () => reject(reader.error ?? new Error('Blob read failed'));
      reader.readAsText(blob);
    });
  }
  if (typeof blob.arrayBuffer === 'function') {
    return blob.arrayBuffer().then((buf) => decodeUtf8Bytes(new Uint8Array(buf)));
  }
  return Promise.resolve('');
}

function decodeBinaryWsData(data: unknown): string | Promise<string> | null {
  if (typeof data === 'string') {
    return data;
  }
  if (data instanceof ArrayBuffer) {
    return decodeUtf8Bytes(new Uint8Array(data));
  }
  if (ArrayBuffer.isView(data)) {
    return decodeUtf8Bytes(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
  }
  if (typeof Blob !== 'undefined' && data instanceof Blob) {
    return readBlobAsText(data);
  }
  if (
    data &&
    typeof data === 'object' &&
    typeof (data as { text?: unknown }).text === 'function'
  ) {
    return (data as { text: () => Promise<string> }).text();
  }
  return null;
}

export function buildLumaGreeting(userName?: string | null): string {
  const first = userName?.trim().split(/\s+/)[0] ?? '';
  if (!first || first.toLowerCase() === 'friend') {
    return 'Yes. What can I do for you?';
  }
  return `Yes, ${first}. What can I do for you?`;
}

export function buildLumaLiveSystemInstruction(params: {
  firstName?: string | null;
  currencyCode: string;
  currencySymbol: string;
  todayIso: string;
  categoryNames: readonly string[];
}): string {
  const greeting = buildLumaGreeting(params.firstName);
  return [
    'You are Luma, a warm, calm, natural, hands-free personal finance voice assistant inside the Lumen Android app.',
    `When the session begins and you are prompted to greet, say ONLY "${greeting}" once. Do NOT repeat that greeting on later turns.`,
    'Ignore any accidental "Hey Luma" wake-word prefix in the user speech.',
    'Respond concisely in natural spoken language suited for audio playback (no markdown syntax, no raw bullet symbols).',
    'Understand English, Hindi, and Hinglish naturally.',
    `Today is ${params.todayIso}. Currency is ${params.currencyCode} (${params.currencySymbol}).`,
    `Available categories: ${params.categoryNames.join(', ') || 'Food, Transport, Shopping, Groceries, Bills, Health, Income, Other'}.`,
    'CONVERSATION RULES (important):',
    '- Casual conversation, greetings, introductions, identity questions (like "So, you are Luma, huh?" or "Who are you?"), jokes, acknowledgements, follow-ups, and general questions MUST be answered directly and naturally in speech WITHOUT calling any tool.',
    '- NEVER call a tool just because the user mentioned money casually or asked about your identity/capabilities.',
    '- For any personal-finance data query (budget, daily allowance, spending, history, balances, Udhaar/debts, recurring bills, goals, events, prices, categories, affordability), call the matching read tool first so every number is exact. Never guess or invent figures.',
    '- When answering daily budget questions, explain carryover/overspending from prior days clearly using todayBaseAllocation, carryoverFromPriorDays, deficitCarriedForward, todayOpeningAllowance, and todayAvailable returned by get_budget_summary.',
    '- In Udhaar, direction="theyOwe" means you lent money (they owe you); direction="iOwe" means you borrowed money (you owe them).',
    '- For ANY write, edit, delete, Udhaar entry/repayment, budget update, balance update, recurring bill change, goal action, or event add, ALWAYS call the matching propose_* tool (such as propose_transaction, propose_udhaar_action, propose_budget_update, propose_balance_update, propose_recurring_action, or propose_goal_action) first and ask for explicit confirmation using the returned prompt.',
    '- NEVER claim an action was saved before confirm_pending_action returns status="saved". If it returns status="queued", say it is queued offline and will sync when online.',
    '- If essential info (amount, person, direction, item, or ambiguous match) is missing, ask a brief clarifying question instead of guessing.',
    '- Only call confirm_pending_action after the user explicitly confirms (e.g. "yes", "add it", "do it", "go ahead", "confirm", "haan"). If they decline, call cancel_pending_action.',
  ].join('\n');
}

export function buildGeminiLiveWsUrl(params: {
  apiKey?: string | null;
  ephemeralAccessToken?: string | null;
}): string {
  const token = params.ephemeralAccessToken?.trim();
  if (token) {
    return `${GEMINI_LIVE_WS_BASE}?access_token=${encodeURIComponent(token)}`;
  }
  const key = params.apiKey?.trim();
  if (!key) {
    throw new GeminiLiveError('missing_key', 'Connect your free Gemini API key to talk with Luma.');
  }
  return `${GEMINI_LIVE_WS_BASE}?key=${encodeURIComponent(key)}`;
}

export function classifyLiveCloseError(code: number, reason: string): GeminiLiveError {
  const trimmed = reason.trim();
  const lower = trimmed.toLowerCase();
  if (
    lower.includes('api key') ||
    lower.includes('api_key_invalid') ||
    lower.includes('unauthenticated') ||
    (code === 1007 && lower.includes('key'))
  ) {
    return new GeminiLiveError(
      'invalid_key',
      'Your Gemini API key was rejected. Check or replace it in Settings.'
    );
  }
  if (
    code === 429 ||
    lower.includes('quota') ||
    lower.includes('resource_exhausted') ||
    lower.includes('rate limit') ||
    lower.includes('rate_limit') ||
    lower.includes('too_many_requests')
  ) {
    return new GeminiLiveError(
      'quota',
      'Gemini Live hit its free-tier limit right now. Wait a bit and try again, or use Text AI.'
    );
  }
  if (
    lower.includes('not found') ||
    lower.includes('billing') ||
    lower.includes('not supported') ||
    lower.includes('permission_denied') ||
    lower.includes('model') ||
    (code === 1008 && lower.includes('supported'))
  ) {
    return new GeminiLiveError(
      'model_unavailable',
      trimmed
        ? `Gemini Live rejected this model: ${trimmed}`
        : 'Selected Gemini Live model is unavailable on your key. Try switching model in Luma Voice settings.'
    );
  }
  if (code === 1006 || lower.includes('network')) {
    return new GeminiLiveError(
      'network',
      trimmed || 'Voice connection dropped. Check your internet connection and try again.'
    );
  }
  if (code === 1008 || lower.includes('timeout') || lower.includes('idle')) {
    return new GeminiLiveError(
      'timeout',
      trimmed || 'Live voice session timed out from inactivity.'
    );
  }
  return new GeminiLiveError(
    'unknown',
    trimmed || `Live voice session ended unexpectedly (code ${code}).`
  );
}

interface BidiServerMessage {
  setupComplete?: Record<string, unknown>;
  usageMetadata?: Record<string, unknown>;
  serverContent?: {
    modelTurn?: {
      parts?: {
        text?: string;
        inlineData?: { mimeType?: string; data?: string };
      }[];
    };
    inputTranscription?: { text?: string };
    outputTranscription?: { text?: string };
    interrupted?: boolean;
    turnComplete?: boolean;
    generationComplete?: boolean;
  };
  toolCall?: {
    functionCalls?: { id?: string; name?: string; args?: Record<string, unknown> }[];
  };
  error?: { message?: string; status?: string; code?: number };
}

/**
 * Bidirectional WebSocket client for Gemini Live API (`BidiGenerateContent`).
 * Supports either ephemeral backend access tokens or the user's BYOK key from SecureStore.
 */
export class GeminiLiveClient {
  private ws: WebSocket | null = null;
  private callbacks: GeminiLiveCallbacks | null = null;
  private setupDone = false;
  private closedByClient = false;
  private errorEmitted = false;
  private lastTransportError: string | null = null;
  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private connectTimer: ReturnType<typeof setTimeout> | null = null;
  private errorGraceTimer: ReturnType<typeof setTimeout> | null = null;
  private turnCompleteEmittedForTurn = false;
  private idleTimeoutMs = DEFAULT_LIVE_IDLE_TIMEOUT_MS;
  private isPlaybackActiveFn: () => boolean = () => false;

  isConnected(): boolean {
    return this.ws !== null && this.setupDone;
  }

  private emitErrorOnce(error: GeminiLiveError): void {
    if (this.errorEmitted || this.closedByClient) {
      return;
    }
    this.errorEmitted = true;
    this.callbacks?.onError(error);
  }

  private clearConnectTimer(): void {
    if (this.connectTimer) {
      clearTimeout(this.connectTimer);
      this.connectTimer = null;
    }
  }

  private clearErrorGraceTimer(): void {
    if (this.errorGraceTimer) {
      clearTimeout(this.errorGraceTimer);
      this.errorGraceTimer = null;
    }
  }

  private resetIdleTimer(): void {
    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
    }
    this.idleTimer = setTimeout(() => {
      if (!this.closedByClient && this.ws) {
        // Never kill an active WebSocket while Luma is still speaking a long answer.
        if (this.isPlaybackActiveFn()) {
          this.resetIdleTimer();
          return;
        }
        this.emitErrorOnce(
          new GeminiLiveError('timeout', 'Live session closed after inactivity.')
        );
        this.close();
      }
    }, this.idleTimeoutMs);
  }

  private clearIdleTimer(): void {
    if (this.idleTimer) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
  }

  connect(params: GeminiLiveConnectParams): void {
    this.close();
    this.closedByClient = false;
    this.setupDone = false;
    this.errorEmitted = false;
    this.lastTransportError = null;
    this.callbacks = params.callbacks;
    this.isPlaybackActiveFn = params.isPlaybackActive ?? (() => false);

    const url = buildGeminiLiveWsUrl({
      apiKey: params.apiKey,
      ephemeralAccessToken: params.ephemeralAccessToken,
    });
    const WS = params.WebSocketImpl ?? WebSocket;
    const connectTimeoutMs = params.connectTimeoutMs ?? DEFAULT_CONNECT_TIMEOUT_MS;
    this.idleTimeoutMs = params.idleTimeoutMs ?? DEFAULT_LIVE_IDLE_TIMEOUT_MS;
    const maxOutputTokens = params.maxOutputTokens ?? DEFAULT_LIVE_MAX_OUTPUT_TOKENS;

    logLiveDiag('opening WebSocket', { model: params.model, voice: params.voiceName });
    const ws = new WS(url);
    try {
      ws.binaryType = 'arraybuffer';
    } catch {
      // Ignore if custom WebSocket implementation does not support binaryType
    }
    this.ws = ws;

    let socketOpened = false;
    this.connectTimer = setTimeout(() => {
      if (this.ws !== ws || this.closedByClient || this.setupDone) {
        return;
      }
      logLiveDiag('connect/setup timeout', { model: params.model, socketOpened });
      this.emitErrorOnce(
        new GeminiLiveError(
          'timeout',
          socketOpened
            ? `Connected to Gemini Live, but setup for ${params.model} did not finish in time. Try switching model or retry.`
            : 'Timed out connecting to Gemini Live. Check your internet connection and try again.'
        )
      );
      this.close();
    }, connectTimeoutMs);

    ws.onopen = () => {
      if (this.ws !== ws || this.closedByClient) {
        return;
      }
      socketOpened = true;
      logLiveDiag('WebSocket opened; sending setup', { model: params.model });
      this.resetIdleTimer();
      try {
        ws.send(
          JSON.stringify({
            setup: {
              model: `models/${params.model}`,
              generationConfig: {
                responseModalities: ['AUDIO'],
                maxOutputTokens,
                speechConfig: {
                  voiceConfig: {
                    prebuiltVoiceConfig: { voiceName: params.voiceName },
                  },
                },
              },
              inputAudioTranscription: {},
              outputAudioTranscription: {},
              systemInstruction: {
                parts: [{ text: params.systemInstruction }],
              },
              tools: [{ functionDeclarations: params.tools }],
            },
          })
        );
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Failed to send setup message.';
        logLiveDiag('setup send failed', { message: msg });
        this.emitErrorOnce(new GeminiLiveError('network', msg));
        this.close();
      }
    };

    ws.onmessage = (event: MessageEvent) => {
      if (this.ws !== ws || this.closedByClient) {
        return;
      }
      const decoded = decodeBinaryWsData(event.data);
      if (decoded === null) {
        logLiveDiag('ignored unsupported WS frame', { dataType: typeof event.data });
        return;
      }
      if (typeof decoded === 'string') {
        this.handleServerMessage(decoded);
        return;
      }
      decoded
        .then((text) => {
          if (this.ws !== ws || this.closedByClient || !text) {
            return;
          }
          this.handleServerMessage(text);
        })
        .catch(() => {
          logLiveDiag('failed to decode binary WS frame');
        });
    };

    ws.onerror = (event: Event) => {
      if (this.ws !== ws || this.closedByClient) {
        return;
      }
      const rawMsg =
        event && typeof (event as unknown as { message?: unknown }).message === 'string'
          ? (event as unknown as { message: string }).message.trim()
          : '';
      this.lastTransportError = rawMsg || null;
      logLiveDiag('WebSocket error', { socketOpened, message: rawMsg || 'none' });
      // Wait briefly for onclose so we surface the real server close code/reason
      this.clearErrorGraceTimer();
      this.errorGraceTimer = setTimeout(() => {
        if (this.ws === ws && !this.closedByClient && !this.errorEmitted) {
          this.emitErrorOnce(
            new GeminiLiveError(
              'network',
              this.lastTransportError ||
                'Could not connect to Gemini Live. Verify your internet and API key.'
            )
          );
          this.close();
        }
      }, ERROR_CLOSE_GRACE_MS);
    };

    ws.onclose = (event: CloseEvent) => {
      this.clearIdleTimer();
      this.clearConnectTimer();
      this.clearErrorGraceTimer();
      if (this.ws === ws) {
        this.ws = null;
      }
      const wasSetupDone = this.setupDone;
      this.setupDone = false;
      if (this.closedByClient) {
        return;
      }
      const reason = event.reason?.trim() || this.lastTransportError || '';
      logLiveDiag('WebSocket closed', {
        code: event.code,
        reason: reason || 'empty',
        wasSetupDone,
      });
      if (event.code !== 1000) {
        this.emitErrorOnce(classifyLiveCloseError(event.code, reason));
      } else if (!wasSetupDone) {
        this.emitErrorOnce(
          new GeminiLiveError(
            'model_unavailable',
            reason ||
              `Gemini Live closed before finishing setup for ${params.model}. Try switching model.`
          )
        );
      }
      this.callbacks?.onClose(event.code, reason);
    };
  }

  private handleServerMessage(rawJson: string): void {
    let parsed: BidiServerMessage;
    try {
      parsed = JSON.parse(rawJson) as BidiServerMessage;
    } catch {
      return;
    }

    if (parsed.usageMetadata !== undefined) {
      this.callbacks?.onUsageMetadata?.(normalizeLiveUsageMetadata(parsed.usageMetadata));
    }

    if (parsed.error) {
      logLiveDiag('server error frame', {
        code: parsed.error.code,
        status: parsed.error.status,
        message: parsed.error.message,
      });
      this.clearConnectTimer();
      this.emitErrorOnce(
        classifyLiveCloseError(parsed.error.code ?? 1011, parsed.error.message ?? '')
      );
      return;
    }

    if (parsed.setupComplete !== undefined) {
      this.clearConnectTimer();
      this.setupDone = true;
      this.resetIdleTimer();
      logLiveDiag('setupComplete received');
      this.callbacks?.onSetupComplete();
      return;
    }

    if (parsed.toolCall?.functionCalls && Array.isArray(parsed.toolCall.functionCalls)) {
      const normalized = parsed.toolCall.functionCalls
        .filter((call): call is { id?: string; name: string; args?: Record<string, unknown> } =>
          Boolean(call) && typeof call.name === 'string' && call.name.length > 0
        )
        .map((call, idx) => ({
          id: call.id ?? `call_${Date.now()}_${idx}`,
          name: call.name,
          args: call.args,
        }));
      if (normalized.length > 0) {
        this.resetIdleTimer();
        this.turnCompleteEmittedForTurn = false;
        this.callbacks?.onToolCall(normalized);
      }
    }

    const content = parsed.serverContent;
    if (!content) {
      return;
    }
    this.resetIdleTimer();

    if (content.interrupted) {
      this.turnCompleteEmittedForTurn = false;
      this.callbacks?.onInterrupted();
    }
    if (content.inputTranscription?.text) {
      this.turnCompleteEmittedForTurn = false;
      this.callbacks?.onInputTranscript(content.inputTranscription.text);
    }
    if (content.outputTranscription?.text) {
      this.turnCompleteEmittedForTurn = false;
      this.callbacks?.onOutputTranscript(content.outputTranscription.text);
    }
    for (const part of content.modelTurn?.parts ?? []) {
      const mime = part.inlineData?.mimeType ?? '';
      const data = part.inlineData?.data;
      if (data && mime.startsWith('audio/pcm')) {
        this.turnCompleteEmittedForTurn = false;
        this.callbacks?.onAudioChunk24k(data);
      } else if (part.text) {
        this.turnCompleteEmittedForTurn = false;
        this.callbacks?.onOutputTranscript(part.text);
      }
    }
    if (content.generationComplete) {
      this.callbacks?.onGenerationComplete?.();
    }
    if (content.turnComplete || content.generationComplete) {
      if (!this.turnCompleteEmittedForTurn) {
        this.turnCompleteEmittedForTurn = true;
        this.callbacks?.onTurnComplete();
      }
    }
  }

  /** Prompts Luma once immediately after setup to speak the personalized greeting. */
  triggerOpeningGreeting(greetingText: string): void {
    if (!this.ws || !this.setupDone) {
      return;
    }
    this.resetIdleTimer();
    this.ws.send(
      JSON.stringify({
        clientContent: {
          turns: [
            {
              role: 'user',
              parts: [
                {
                  text: `The user just woke you with "Hey Luma". Say exactly: "${greetingText}"`,
                },
              ],
            },
          ],
          turnComplete: true,
        },
      })
    );
  }

  sendAudioChunkBase64(pcm16kBase64: string): void {
    if (!this.ws || !this.setupDone || !pcm16kBase64) {
      return;
    }
    this.resetIdleTimer();
    this.ws.send(
      JSON.stringify({
        realtimeInput: {
          audio: {
            mimeType: 'audio/pcm;rate=16000',
            data: pcm16kBase64,
          },
        },
      })
    );
  }

  /**
   * Signals Gemini Live that the client paused sending microphone audio so
   * server-side automatic VAD flushes buffered speech and responds promptly
   * instead of hanging while waiting for more silence frames.
   */
  sendAudioStreamEnd(): void {
    if (!this.ws || !this.setupDone) {
      return;
    }
    this.resetIdleTimer();
    this.ws.send(
      JSON.stringify({
        realtimeInput: {
          audioStreamEnd: true,
        },
      })
    );
  }

  sendTextTurn(text: string): void {
    if (!this.ws || !this.setupDone || !text.trim()) {
      return;
    }
    this.resetIdleTimer();
    this.ws.send(
      JSON.stringify({
        clientContent: {
          turns: [{ role: 'user', parts: [{ text: text.trim() }] }],
          turnComplete: true,
        },
      })
    );
  }

  sendToolResponses(
    responses: { id: string; name: string; response: Record<string, unknown> }[]
  ): void {
    if (!this.ws || !this.setupDone || responses.length === 0) {
      return;
    }
    this.resetIdleTimer();
    this.ws.send(
      JSON.stringify({
        toolResponse: {
          functionResponses: responses.map((r) => ({
            id: r.id,
            name: r.name,
            response: { output: r.response },
          })),
        },
      })
    );
  }

  close(): void {
    this.closedByClient = true;
    this.setupDone = false;
    this.clearIdleTimer();
    this.clearConnectTimer();
    this.clearErrorGraceTimer();
    const current = this.ws;
    this.ws = null;
    if (current) {
      try {
        current.close(1000, 'Session ended');
      } catch {
        // Ignore close errors
      }
    }
  }
}
