import NetInfo from '@react-native-community/netinfo';

import {
  type GeminiKeySlot,
  getNextGeminiKeyCandidate,
  markGeminiKeyAvailable,
  markGeminiKeyInvalid,
  markGeminiKeyQuotaExhausted,
  redactGeminiSecret,
  resolveNoEligibleKeyError,
  type ResolvedGeminiKeyCandidate,
} from '@/lib/ai';
import { getDayKey } from '@/lib/utils/date';
import { CURRENCY_MAP, type Budget, type Category, type UserProfile } from '@/types/finance';

import { AudioInputManager } from './audioInputManager';
import { AudioOutputManager } from './audioOutputManager';
import {
  buildLumaGreeting,
  buildLumaLiveSystemInstruction,
  GeminiLiveClient,
  getLiveQuotaCooldownRemainingMs,
  recordLiveQuotaError,
  resetLiveQuotaCooldown,
  type GeminiLiveErrorKind,
} from './geminiLiveClient';
import { LocalVadGate } from './localVadGate';
import {
  appendLumaLiveSessionDiagnostic,
  LumaLiveDiagnosticsCollector,
  type LumaLiveDiagnosticSink,
} from './lumaLiveDiagnostics';
import {
  executeLumaToolCall,
  LUMA_LIVE_TOOL_DECLARATIONS,
  matchVoiceConfirmationIntent,
  persistPendingLumaAction,
  type LumaPendingAction,
} from './lumaTools';
import type { GeminiLiveModelId, GeminiLiveVoiceName } from './lumaVoiceSettingsStore';

export type LumaVisualState =
  | 'idle'
  | 'connecting'
  | 'listening'
  | 'user_speaking'
  | 'thinking'
  | 'luma_speaking'
  | 'interrupted'
  | 'error';

export interface LumaSessionSnapshot {
  state: LumaVisualState;
  muted: boolean;
  userTranscript: string;
  lumaTranscript: string;
  pendingAction: LumaPendingAction | null;
  lastSavedMessage: string | null;
  errorKind: GeminiLiveErrorKind | 'permission' | 'offline' | null;
  errorMessage: string | null;
}

export interface LumaSessionCallbacks {
  onSnapshot: (patch: Partial<LumaSessionSnapshot>) => void;
  /** High-frequency UI-thread callbacks (must write directly to Reanimated SharedValues). */
  onInputLevel: (level: number) => void;
  onOutputLevel: (level: number) => void;
}

export interface LumaSessionStartParams {
  profile: UserProfile | null;
  categories: readonly Category[];
  budgets: readonly Budget[];
  model: GeminiLiveModelId;
  voiceName: GeminiLiveVoiceName;
  callbacks: LumaSessionCallbacks;
}

const ECHO_TAIL_COOLDOWN_MS = 350;
const NETINFO_TIMEOUT_MS = 3_000;
const DEFAULT_THINKING_TIMEOUT_MS = 10_000;
const DEFAULT_NOISE_THINKING_TIMEOUT_MS = 3_500;

export interface LumaSessionDependencies {
  liveClient?: Pick<
    GeminiLiveClient,
    | 'connect'
    | 'triggerOpeningGreeting'
    | 'sendAudioChunkBase64'
    | 'sendTextTurn'
    | 'sendToolResponses'
    | 'close'
  > & {
    sendAudioStreamEnd?: () => void;
  };
  audioInput?: Pick<AudioInputManager, 'ensurePermission' | 'start' | 'stop' | 'setMuted'>;
  audioOutput?: Pick<AudioOutputManager, 'initialize' | 'enqueuePcm24kBase64' | 'interrupt' | 'dispose'>;
  getApiKey?: () => Promise<string | null>;
  getNextKeyCandidate?: (options?: {
    excludeSlots?: readonly GeminiKeySlot[];
    now?: number;
  }) => Promise<ResolvedGeminiKeyCandidate | null>;
  checkNetwork?: () => Promise<{ isConnected: boolean | null; isInternetReachable: boolean | null } | null>;
  executeTool?: typeof executeLumaToolCall;
  persistPending?: typeof persistPendingLumaAction;
  thinkingTimeoutMs?: number;
  noiseThinkingTimeoutMs?: number;
  persistDiagnostic?: LumaLiveDiagnosticSink;
  vadGate?: LocalVadGate;
  now?: () => number;
}

async function fetchNetStateWithTimeout() {
  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    return await Promise.race([
      NetInfo.fetch(),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), NETINFO_TIMEOUT_MS);
      }),
    ]);
  } catch {
    return null;
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
  }
}

/**
 * Coordinates Gemini Live WebSocket, full-duplex PCM input/output, UI-thread
 * amplitude callbacks, interruption handling, and confirmed financial actions.
 */
export class LumaVoiceSessionManager {
  private readonly liveClient: NonNullable<LumaSessionDependencies['liveClient']>;
  private readonly audioInput: NonNullable<LumaSessionDependencies['audioInput']>;
  private readonly audioOutput: NonNullable<LumaSessionDependencies['audioOutput']>;
  private readonly getApiKeyFn?: () => Promise<string | null>;
  private readonly getNextKeyCandidateFn: (options?: {
    excludeSlots?: readonly GeminiKeySlot[];
    now?: number;
  }) => Promise<ResolvedGeminiKeyCandidate | null>;
  private readonly checkNetworkFn: NonNullable<LumaSessionDependencies['checkNetwork']>;
  private readonly executeToolFn: typeof executeLumaToolCall;
  private readonly persistPendingFn: typeof persistPendingLumaAction;
  private readonly thinkingTimeoutMs: number;
  private readonly noiseThinkingTimeoutMs: number;
  private readonly persistDiagnosticFn: LumaLiveDiagnosticSink;
  private readonly vadGate: LocalVadGate;
  private readonly nowFn: () => number;

  private callbacks: LumaSessionCallbacks | null = null;
  private profile: UserProfile | null = null;
  private categories: readonly Category[] = [];
  private budgets: readonly Budget[] = [];
  private lastStartParams: LumaSessionStartParams | null = null;
  private pendingAction: LumaPendingAction | null = null;
  private activeKeySlot: GeminiKeySlot | null = null;
  private activeApiKey: string | null = null;
  private attemptedFailoverSlots = new Set<GeminiKeySlot>();
  private recentTranscriptNotes: string[] = [];
  private failoverInProgress = false;
  private running = false;
  private muted = false;
  private isSpeakingOut = false;
  private assistantTurnInProgress = false;
  private echoSuppressedUntilMs = 0;
  private visualState: LumaVisualState = 'idle';
  private interruptedTimer: ReturnType<typeof setTimeout> | null = null;
  private thinkingTimer: ReturnType<typeof setTimeout> | null = null;
  private interChunkWaitTimer: ReturnType<typeof setTimeout> | null = null;
  private outputTurnEnded = false;
  private outputTranscriptBuffer = '';
  private inputTranscriptBuffer = '';
  private awaitingUserTurn = true;
  private awaitingAssistantReply = false;
  private receivedAssistantContentForTurn = false;
  private confirmingPending = false;
  private lastConfirmedMessage: string | null = null;
  private lastConfirmedAtMs = 0;
  private diagnostics: LumaLiveDiagnosticsCollector | null = null;
  private diagnosticSessionCounter = 0;
  private readonly handledToolCallIds = new Set<string>();

  constructor(deps: LumaSessionDependencies = {}) {
    this.liveClient = deps.liveClient ?? new GeminiLiveClient();
    this.audioInput = deps.audioInput ?? new AudioInputManager();
    this.audioOutput = deps.audioOutput ?? new AudioOutputManager();
    this.getApiKeyFn = deps.getApiKey;
    this.getNextKeyCandidateFn =
      deps.getNextKeyCandidate ??
      (deps.getApiKey
        ? async () => {
            const key = await deps.getApiKey!();
            return key ? { slot: 1, apiKey: key, maskedKey: '••••' } : null;
          }
        : getNextGeminiKeyCandidate);
    this.checkNetworkFn = deps.checkNetwork ?? fetchNetStateWithTimeout;
    this.executeToolFn = deps.executeTool ?? executeLumaToolCall;
    this.persistPendingFn = deps.persistPending ?? persistPendingLumaAction;
    this.thinkingTimeoutMs = deps.thinkingTimeoutMs ?? DEFAULT_THINKING_TIMEOUT_MS;
    this.noiseThinkingTimeoutMs = deps.noiseThinkingTimeoutMs ?? DEFAULT_NOISE_THINKING_TIMEOUT_MS;
    this.persistDiagnosticFn = deps.persistDiagnostic ?? appendLumaLiveSessionDiagnostic;
    this.vadGate = deps.vadGate ?? new LocalVadGate();
    this.nowFn = deps.now ?? Date.now;
  }

  getActiveKeySlot(): GeminiKeySlot | null {
    return this.activeKeySlot;
  }

  getPendingAction(): LumaPendingAction | null {
    return this.pendingAction;
  }

  private clearThinkingTimer(): void {
    if (this.thinkingTimer) {
      clearTimeout(this.thinkingTimer);
      this.thinkingTimer = null;
    }
  }

  private clearInterChunkWaitTimer(): void {
    if (this.interChunkWaitTimer) {
      clearTimeout(this.interChunkWaitTimer);
      this.interChunkWaitTimer = null;
    }
  }

  /**
   * Safety guard for the rare case where playback drains between chunks and
   * Gemini neither sends another audio chunk nor sends `turnComplete`.
   */
  private armInterChunkWaitTimer(): void {
    this.clearInterChunkWaitTimer();
    this.interChunkWaitTimer = setTimeout(() => {
      this.interChunkWaitTimer = null;
      if (!this.running || this.isSpeakingOut || !this.assistantTurnInProgress) {
        return;
      }
      this.assistantTurnInProgress = false;
      this.echoSuppressedUntilMs = this.nowFn() + ECHO_TAIL_COOLDOWN_MS;
      this.maybeFinishAssistantTurn();
    }, this.thinkingTimeoutMs);
  }

  private maybeFinishAssistantTurn(): void {
    if (!this.running || this.visualState === 'error') {
      return;
    }
    if (this.isSpeakingOut || this.assistantTurnInProgress) {
      return;
    }
    this.clearInterChunkWaitTimer();
    this.outputTurnEnded = true;
    if (this.visualState === 'luma_speaking' || this.visualState === 'thinking') {
      this.setVisualState('listening');
    }
  }

  private armThinkingTimer(hasUserUtterance: boolean): void {
    this.clearThinkingTimer();
    const timeoutMs = hasUserUtterance ? this.thinkingTimeoutMs : this.noiseThinkingTimeoutMs;
    this.thinkingTimer = setTimeout(() => {
      this.thinkingTimer = null;
      if (!this.running || this.visualState !== 'thinking' || this.isSpeakingOut) {
        return;
      }
      if (hasUserUtterance) {
        this.callbacks?.onSnapshot({
          lumaTranscript: "Didn't catch a reply — go ahead and say that again.",
        });
      }
      this.inputTranscriptBuffer = '';
      this.setVisualState('listening');
    }, timeoutMs);
  }

  private setVisualState(next: LumaVisualState): void {
    if (next !== 'thinking') {
      this.clearThinkingTimer();
    }
    if (this.visualState === next) {
      return;
    }
    this.visualState = next;
    this.callbacks?.onSnapshot({ state: next });
  }

  private getToolRuntimeContext() {
    return {
      profile: this.profile,
      categories: this.categories,
      budgets: this.budgets,
      getPendingAction: () => this.pendingAction,
      setPendingAction: (action: LumaPendingAction | null) => {
        this.pendingAction = action;
        this.callbacks?.onSnapshot({ pendingAction: action });
      },
      onActionPersisted: (confirmationMessage: string) => {
        this.callbacks?.onSnapshot({ lastSavedMessage: confirmationMessage });
      },
    };
  }

  updateLiveFinanceContext(
    profile: UserProfile | null,
    categories: readonly Category[],
    budgets: readonly Budget[]
  ): void {
    this.profile = profile;
    this.categories = categories;
    this.budgets = budgets;
  }

  async start(params: LumaSessionStartParams): Promise<void> {
    if (this.running) {
      return;
    }
    this.lastStartParams = params;
    this.attemptedFailoverSlots.clear();
    this.failoverInProgress = false;
    this.recentTranscriptNotes = [];

    const cooldownMs = getLiveQuotaCooldownRemainingMs(this.nowFn());
    if (cooldownMs > 0) {
      const altCandidate = this.getApiKeyFn
        ? null
        : await this.getNextKeyCandidateFn({ now: this.nowFn() });
      if (!altCandidate) {
        const waitSec = Math.ceil(cooldownMs / 1000);
        this.callbacks = params.callbacks;
        this.profile = params.profile;
        this.categories = params.categories;
        this.budgets = params.budgets;
        params.callbacks.onSnapshot({
          state: 'error',
          pendingAction: this.pendingAction,
          errorKind: 'quota',
          errorMessage: `Gemini Live recently hit its free-tier limit. Wait about ${waitSec}s before retrying, or use Text AI.`,
        });
        return;
      }
      resetLiveQuotaCooldown();
    }

    this.running = true;
    this.muted = false;
    this.isSpeakingOut = false;
    this.assistantTurnInProgress = false;
    this.echoSuppressedUntilMs = 0;
    this.outputTurnEnded = false;
    this.outputTranscriptBuffer = '';
    this.inputTranscriptBuffer = '';
    this.awaitingUserTurn = true;
    this.awaitingAssistantReply = false;
    this.receivedAssistantContentForTurn = false;
    this.lastConfirmedMessage = null;
    this.lastConfirmedAtMs = 0;
    this.handledToolCallIds.clear();
    this.vadGate.reset();
    this.clearThinkingTimer();
    this.clearInterChunkWaitTimer();
    this.diagnostics = new LumaLiveDiagnosticsCollector(
      this.persistDiagnosticFn,
      `luma_live_${this.nowFn()}_${(this.diagnosticSessionCounter += 1)}`,
      this.nowFn()
    );
    this.callbacks = params.callbacks;
    this.profile = params.profile;
    this.categories = params.categories;
    this.budgets = params.budgets;

    this.callbacks.onSnapshot({
      state: 'connecting',
      muted: false,
      userTranscript: '',
      lumaTranscript: '',
      pendingAction: this.pendingAction,
      lastSavedMessage: null,
      errorKind: null,
      errorMessage: null,
    });

    try {
      const net = await this.checkNetworkFn();
      if (net && (net.isConnected === false || net.isInternetReachable === false)) {
        this.running = false;
        this.callbacks?.onSnapshot({
          state: 'error',
          errorKind: 'offline',
          errorMessage: "You're offline. Live voice needs internet — manual tracking still works.",
        });
        return;
      }

      const candidate = await this.getNextKeyCandidateFn({ now: this.nowFn() });
      if (!candidate) {
        this.running = false;
        const noKeyErr = this.getApiKeyFn
          ? { kind: 'missing_key' as const, message: 'Connect your free Gemini API key to talk with Luma.' }
          : await resolveNoEligibleKeyError(this.nowFn());
        this.callbacks?.onSnapshot({
          state: 'error',
          pendingAction: this.pendingAction,
          errorKind: noKeyErr.kind === 'unavailable' ? 'model_unavailable' : noKeyErr.kind === 'offline' ? 'offline' : noKeyErr.kind === 'validation' ? 'unknown' : noKeyErr.kind,
          errorMessage: noKeyErr.message,
        });
        return;
      }

      const hasMic = await this.audioInput.ensurePermission();
      if (!hasMic) {
        this.running = false;
        this.callbacks?.onSnapshot({
          state: 'error',
          errorKind: 'permission',
          errorMessage: 'Microphone permission is required for live voice conversation.',
        });
        return;
      }

      if (!this.running) {
        return;
      }

      this.audioOutput.initialize({
        onPlaybackLevel: (level) => {
          this.callbacks?.onOutputLevel(level);
        },
        onSpeakingStateChange: (speaking) => {
          const wasSpeaking = this.isSpeakingOut;
          this.isSpeakingOut = speaking;
          if (speaking) {
            this.clearInterChunkWaitTimer();
            this.echoSuppressedUntilMs = Number.MAX_SAFE_INTEGER;
            this.vadGate.reset();
            this.callbacks?.onInputLevel(0);
            if (this.running && this.visualState !== 'error') {
              this.setVisualState('luma_speaking');
            }
            return;
          }
          if (!this.running || this.visualState === 'error') {
            return;
          }
          if (this.assistantTurnInProgress) {
            // Audio drained momentarily between delayed chunks of the same response.
            // Keep mic echo-suppressed and stay in `luma_speaking` until turnComplete.
            this.echoSuppressedUntilMs = Number.MAX_SAFE_INTEGER;
            this.armInterChunkWaitTimer();
            return;
          }
          if (wasSpeaking) {
            this.echoSuppressedUntilMs = this.nowFn() + ECHO_TAIL_COOLDOWN_MS;
          }
          this.maybeFinishAssistantTurn();
        },
        onError: (msg) => {
          this.handleError('unknown', msg);
        },
      });

      this.connectWithCandidate(params, candidate, false);
    } catch (error: unknown) {
      this.handleError(
        'unknown',
        error instanceof Error
          ? error.message
          : 'Could not start Luma Live voice right now. Please try again.'
      );
    }
  }

  private buildSystemInstructionWithContext(
    params: LumaSessionStartParams,
    isReconnect: boolean
  ): { greetingText: string; systemInstruction: string } {
    const currency = CURRENCY_MAP[params.profile?.currency ?? 'INR'] ?? CURRENCY_MAP.INR;
    const firstName = params.profile?.name?.trim().split(/\s+/)[0] ?? null;
    const greetingText = buildLumaGreeting(firstName);
    const baseInstruction = buildLumaLiveSystemInstruction({
      firstName,
      currencyCode: currency.code,
      currencySymbol: currency.symbol,
      todayIso: getDayKey(new Date()),
      categoryNames: params.categories.map((c) => c.name),
    });

    if (!isReconnect) {
      return { greetingText, systemInstruction: baseInstruction };
    }

    const extraNotes: string[] = [
      'RECONNECT CONTEXT: This is a new Live connection after the previous key hit quota. Do NOT claim the connection was uninterrupted.',
    ];
    if (this.pendingAction) {
      extraNotes.push(
        `A transaction is currently staged awaiting explicit confirmation: ${this.pendingAction.prompt}. Do NOT re-stage or save it without explicit confirmation.`
      );
    }
    if (this.recentTranscriptNotes.length > 0) {
      extraNotes.push(`Recent turns:\n${this.recentTranscriptNotes.slice(-4).join('\n')}`);
    }
    return {
      greetingText,
      systemInstruction: `${baseInstruction}\n\n${extraNotes.join('\n')}`,
    };
  }

  private connectWithCandidate(
    params: LumaSessionStartParams,
    candidate: ResolvedGeminiKeyCandidate,
    isReconnect: boolean
  ): void {
    this.activeKeySlot = candidate.slot;
    this.activeApiKey = candidate.apiKey;
    this.attemptedFailoverSlots.add(candidate.slot);

    const { greetingText, systemInstruction } = this.buildSystemInstructionWithContext(
      params,
      isReconnect
    );

    this.liveClient.connect({
      apiKey: candidate.apiKey,
      model: params.model,
      voiceName: params.voiceName,
      systemInstruction,
      tools: LUMA_LIVE_TOOL_DECLARATIONS,
      isPlaybackActive: () => this.isSpeakingOut || this.assistantTurnInProgress,
      callbacks: {
        onSetupComplete: () => {
          if (!this.running) return;
          this.failoverInProgress = false;
          resetLiveQuotaCooldown();
          if (this.activeKeySlot) {
            markGeminiKeyAvailable(this.activeKeySlot);
          }
          this.diagnostics?.onSetupComplete();
          void this.startMicCapture();
          // Local greeting only — avoids spending a Gemini model turn on every connect.
          this.assistantTurnInProgress = false;
          this.clearInterChunkWaitTimer();
          this.outputTurnEnded = true;
          this.outputTranscriptBuffer = '';
          if (isReconnect) {
            this.callbacks?.onSnapshot({
              lumaTranscript: `Reconnected using Key ${candidate.slot}. Your session restarted — go ahead when ready.`,
              pendingAction: this.pendingAction,
            });
          } else {
            this.callbacks?.onSnapshot({ lumaTranscript: greetingText });
          }
          this.setVisualState('listening');
        },
        onAudioChunk24k: (chunk) => {
          if (!this.running) return;
          this.clearThinkingTimer();
          this.clearInterChunkWaitTimer();
          this.assistantTurnInProgress = true;
          this.receivedAssistantContentForTurn = true;
          this.awaitingAssistantReply = false;
          if (this.outputTurnEnded && !this.isSpeakingOut) {
            this.outputTurnEnded = false;
            this.outputTranscriptBuffer = '';
          }
          this.audioOutput.enqueuePcm24kBase64(chunk);
        },
        onInputTranscript: (text) => {
          if (text.trim().length > 0 && this.awaitingUserTurn) {
            this.awaitingUserTurn = false;
            this.diagnostics?.onUserTurn();
          }
          this.inputTranscriptBuffer = (this.inputTranscriptBuffer + text).slice(-220);
          this.callbacks?.onSnapshot({ userTranscript: this.inputTranscriptBuffer.trim() });
          // If the user's VAD utterance already ended and transcript just caught up,
          // resolve an unambiguous confirmation/cancellation deterministically once.
          if (!this.vadGate.isSpeechActive() && this.pendingAction) {
            void this.tryResolvePendingVoiceIntent(this.inputTranscriptBuffer);
          }
        },
        onOutputTranscript: (text) => {
          this.clearThinkingTimer();
          this.clearInterChunkWaitTimer();
          this.assistantTurnInProgress = true;
          this.receivedAssistantContentForTurn = true;
          this.awaitingAssistantReply = false;
          if (this.outputTurnEnded && !this.isSpeakingOut) {
            this.outputTurnEnded = false;
            this.outputTranscriptBuffer = '';
          }
          this.outputTranscriptBuffer = (this.outputTranscriptBuffer + text).slice(-280);
          this.callbacks?.onSnapshot({ lumaTranscript: this.outputTranscriptBuffer.trim() });
        },
        onInterrupted: () => {
          this.handleBargeIn();
        },
        onTurnComplete: () => {
          this.clearThinkingTimer();
          this.clearInterChunkWaitTimer();
          const userLine = this.inputTranscriptBuffer.trim();
          const assistantLine = this.outputTranscriptBuffer.trim();
          const expectedEmptyReply =
            this.awaitingAssistantReply &&
            !this.receivedAssistantContentForTurn &&
            !this.isSpeakingOut;
          if (userLine) {
            this.recentTranscriptNotes.push(`User: ${userLine.slice(0, 120)}`);
          }
          if (assistantLine) {
            this.recentTranscriptNotes.push(`Luma: ${assistantLine.slice(0, 120)}`);
          }
          if (this.recentTranscriptNotes.length > 6) {
            this.recentTranscriptNotes = this.recentTranscriptNotes.slice(-6);
          }
          this.inputTranscriptBuffer = '';
          this.assistantTurnInProgress = false;
          this.awaitingUserTurn = true;
          this.awaitingAssistantReply = false;
          this.receivedAssistantContentForTurn = false;
          this.diagnostics?.onAssistantTurn();
          if (expectedEmptyReply && this.running && this.visualState !== 'error') {
            this.callbacks?.onSnapshot({
              lumaTranscript: "Didn't catch a response — please say that again.",
            });
          }
          if (this.isSpeakingOut) {
            // Audio is still playing: keep outputTranscript intact, keep mic echo-suppressed,
            // and wait for AudioOutputManager's drain callback to return to listening.
            this.echoSuppressedUntilMs = Number.MAX_SAFE_INTEGER;
            return;
          }
          if (this.echoSuppressedUntilMs === Number.MAX_SAFE_INTEGER) {
            this.echoSuppressedUntilMs = this.nowFn() + ECHO_TAIL_COOLDOWN_MS;
          }
          this.maybeFinishAssistantTurn();
        },
        onToolCall: (calls) => {
          void this.handleToolCalls(calls);
        },
        onUsageMetadata: (usage) => {
          this.diagnostics?.onUsageMetadata(usage);
        },
        onError: (err) => {
          const safeMessage = redactGeminiSecret(err.message, this.activeApiKey);
          this.diagnostics?.onError(err.kind, safeMessage);
          if (err.kind === 'quota' && !this.failoverInProgress && !this.getApiKeyFn) {
            void this.attemptQuotaFailover(safeMessage);
            return;
          }
          if (err.kind === 'invalid_key' && this.activeKeySlot) {
            markGeminiKeyInvalid(this.activeKeySlot, safeMessage);
          }
          this.handleError(err.kind, safeMessage);
        },
        onClose: (code, reason) => {
          if (this.failoverInProgress) {
            return;
          }
          this.diagnostics?.onDisconnect({
            byClient: false,
            code,
            reason: redactGeminiSecret(reason, this.activeApiKey),
          });
          if (this.running && this.visualState !== 'error') {
            void this.stop();
          }
        },
      },
    });
  }

  private async attemptQuotaFailover(quotaMessage: string): Promise<void> {
    if (this.failoverInProgress) {
      return;
    }
    this.failoverInProgress = true;
    const failedSlot = this.activeKeySlot;
    if (failedSlot) {
      markGeminiKeyQuotaExhausted(failedSlot, this.nowFn(), quotaMessage);
    }

    // Safely close failed socket and discard buffered audio — never replay audio or duplicate actions.
    this.clearThinkingTimer();
    this.clearInterChunkWaitTimer();
    this.assistantTurnInProgress = false;
    this.vadGate.reset();
    this.audioOutput.interrupt();
    void this.audioInput.stop();
    this.liveClient.close();

    const params = this.lastStartParams;
    if (!this.running || !params) {
      this.failoverInProgress = false;
      this.handleError('quota', quotaMessage);
      return;
    }

    const nextCandidate = await this.getNextKeyCandidateFn({
      excludeSlots: Array.from(this.attemptedFailoverSlots),
      now: this.nowFn(),
    });

    if (!nextCandidate || !this.running) {
      this.failoverInProgress = false;
      this.handleError(
        'quota',
        failedSlot && this.attemptedFailoverSlots.size > 1
          ? 'All configured Gemini API keys have hit quota limits right now. Wait a bit and try again. Keys from the same Google Cloud project share quota.'
          : quotaMessage
      );
      return;
    }

    this.diagnostics?.onReconnectAttempt();
    this.callbacks?.onInputLevel(0);
    this.callbacks?.onOutputLevel(0);
    this.callbacks?.onSnapshot({
      state: 'connecting',
      pendingAction: this.pendingAction,
      lumaTranscript: `Key ${failedSlot ?? '?'} hit quota — reconnecting with Key ${nextCandidate.slot}…`,
      errorKind: null,
      errorMessage: null,
    });
    this.connectWithCandidate(params, nextCandidate, true);
  }

  private async startMicCapture(): Promise<void> {
    try {
      await this.audioInput.start({
        onPcmChunkBase64: (base64Pcm, level, durationMs) => {
          if (!this.running || this.muted) {
            return;
          }
          const nowMs = this.nowFn();
          // Half-duplex speaker echo guard: prevent Luma's own speaker output
          // (including brief gaps between delayed chunks of the same turn)
          // from feeding back into Gemini Live and triggering self-interruption.
          if (
            this.isSpeakingOut ||
            this.assistantTurnInProgress ||
            nowMs < this.echoSuppressedUntilMs
          ) {
            this.vadGate.reset();
            this.callbacks?.onInputLevel(0);
            return;
          }

          // Local VAD with ~360ms pre-roll and ~950ms pause hangover stops continuous
          // silence uploads while keeping quiet speech onsets and natural pauses intact.
          const vad = this.vadGate.process({
            base64Pcm,
            level,
            durationMs,
            nowMs,
          });
          if (vad.shouldSend) {
            for (const chunk of vad.chunks) {
              this.liveClient.sendAudioChunkBase64(chunk);
            }
          }

          if (vad.transition === 'started') {
            this.awaitingAssistantReply = false;
            this.receivedAssistantContentForTurn = false;
            this.setVisualState('user_speaking');
          } else if (vad.transition === 'ended') {
            // Flush Gemini Live's server-side automatic VAD immediately so it
            // generates a response right away instead of hanging on silence.
            this.liveClient.sendAudioStreamEnd?.();
            if (this.pendingAction) {
              void this.tryResolvePendingVoiceIntent(this.inputTranscriptBuffer);
            }
            this.awaitingAssistantReply = true;
            this.receivedAssistantContentForTurn = false;
            this.setVisualState('thinking');
            this.armThinkingTimer(true);
          } else if (vad.speechActive && this.visualState === 'listening') {
            this.setVisualState('user_speaking');
          }
        },
        onLevel: (level) => {
          const suppressed =
            this.muted ||
            this.isSpeakingOut ||
            this.assistantTurnInProgress ||
            this.nowFn() < this.echoSuppressedUntilMs;
          this.callbacks?.onInputLevel(suppressed ? 0 : level);
        },
        onError: (msg) => {
          this.handleError('unknown', msg);
        },
      });
    } catch (error: unknown) {
      this.handleError(
        'permission',
        error instanceof Error ? error.message : 'Unable to start microphone capture.'
      );
    }
  }

  private async handleToolCalls(
    calls: { id: string; name: string; args?: Record<string, unknown> }[]
  ): Promise<void> {
    if (!this.running || calls.length === 0) return;
    const uniqueCalls = calls.filter((call) => {
      if (this.handledToolCallIds.has(call.id)) {
        return false;
      }
      this.handledToolCallIds.add(call.id);
      return true;
    });
    if (uniqueCalls.length === 0) return;

    this.diagnostics?.onToolCalls(uniqueCalls.length);
    this.receivedAssistantContentForTurn = true;
    this.setVisualState('thinking');
    this.armThinkingTimer(true);
    const responses: { id: string; name: string; response: Record<string, unknown> }[] = [];
    for (const call of uniqueCalls) {
      if (
        call.name === 'confirm_pending_action' &&
        !this.pendingAction &&
        this.lastConfirmedMessage &&
        this.nowFn() - this.lastConfirmedAtMs < 15_000
      ) {
        responses.push({
          id: call.id,
          name: call.name,
          response: { status: 'already_saved', confirmation: this.lastConfirmedMessage },
        });
        continue;
      }
      try {
        const output = await this.executeToolFn(
          call.name,
          call.args,
          this.getToolRuntimeContext()
        );
        if (
          call.name === 'confirm_pending_action' &&
          (output.status === 'saved' || output.status === 'queued') &&
          typeof output.confirmation === 'string'
        ) {
          this.lastConfirmedMessage = output.confirmation;
          this.lastConfirmedAtMs = this.nowFn();
        }
        responses.push({ id: call.id, name: call.name, response: output });
      } catch (error: unknown) {
        responses.push({
          id: call.id,
          name: call.name,
          response: {
            status: 'error',
            message:
              error instanceof Error
                ? error.message
                : 'Could not run that action right now. Nothing was changed.',
          },
        });
      }
    }
    if (!this.running) return;
    this.liveClient.sendToolResponses(responses);
    this.armThinkingTimer(true);
  }

  /** Immediately halts Luma's playback and transitions cleanly back to listening. */
  handleBargeIn(): void {
    this.clearInterChunkWaitTimer();
    this.assistantTurnInProgress = false;
    this.isSpeakingOut = false;
    this.echoSuppressedUntilMs = 0;
    this.vadGate.reset();
    this.audioOutput.interrupt();
    this.callbacks?.onOutputLevel(0);
    this.outputTranscriptBuffer = '';
    this.outputTurnEnded = true;
    this.setVisualState('interrupted');
    if (this.interruptedTimer) {
      clearTimeout(this.interruptedTimer);
    }
    this.interruptedTimer = setTimeout(() => {
      if (this.running && this.visualState === 'interrupted') {
        this.setVisualState('listening');
      }
    }, 350);
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.audioInput.setMuted(muted);
    if (muted) {
      if (this.vadGate.isSpeechActive()) {
        this.liveClient.sendAudioStreamEnd?.();
      }
      this.vadGate.reset();
      this.callbacks?.onInputLevel(0);
      if (this.visualState === 'user_speaking') {
        this.setVisualState('listening');
      }
    }
    this.callbacks?.onSnapshot({ muted });
  }

  private async tryResolvePendingVoiceIntent(transcript: string): Promise<boolean> {
    if (!this.pendingAction || this.confirmingPending) {
      return false;
    }
    const intent = matchVoiceConfirmationIntent(transcript);
    if (!intent) {
      return false;
    }
    if (intent === 'cancel') {
      this.inputTranscriptBuffer = '';
      this.awaitingAssistantReply = false;
      this.receivedAssistantContentForTurn = true;
      this.clearThinkingTimer();
      this.cancelPendingActionFromUi();
      return true;
    }
    this.inputTranscriptBuffer = '';
    this.awaitingAssistantReply = false;
    this.receivedAssistantContentForTurn = true;
    this.clearThinkingTimer();
    await this.confirmPendingActionFromUi();
    return true;
  }

  async confirmPendingActionFromUi(): Promise<void> {
    if (this.confirmingPending) {
      return;
    }
    this.confirmingPending = true;
    try {
      const outcome = await this.persistPendingFn(this.getToolRuntimeContext());
      if (outcome.ok) {
        this.pendingAction = null;
        this.lastConfirmedMessage = outcome.message;
        this.lastConfirmedAtMs = this.nowFn();
        // Show persisted confirmation locally without spending an extra Gemini turn.
        this.callbacks?.onSnapshot({
          pendingAction: null,
          lastSavedMessage: outcome.message,
          lumaTranscript: outcome.message,
        });
        if (this.running) {
          this.setVisualState('listening');
        }
      } else {
        this.callbacks?.onSnapshot({ errorKind: 'unknown', errorMessage: outcome.message });
      }
    } finally {
      this.confirmingPending = false;
    }
  }

  cancelPendingActionFromUi(): void {
    this.pendingAction = null;
    // Acknowledge locally without spending an extra Gemini turn.
    this.callbacks?.onSnapshot({
      pendingAction: null,
      lumaTranscript: 'Cancelled — nothing was changed.',
    });
    if (this.running) {
      this.setVisualState('listening');
    }
  }

  private handleError(kind: GeminiLiveErrorKind | 'permission' | 'offline', message: string): void {
    if (kind === 'quota') {
      recordLiveQuotaError(this.nowFn());
    }
    this.running = false;
    this.clearThinkingTimer();
    this.clearInterChunkWaitTimer();
    this.assistantTurnInProgress = false;
    this.vadGate.reset();
    this.visualState = 'error';
    this.audioOutput.interrupt();
    void this.audioInput.stop();
    this.liveClient.close();
    if (this.diagnostics && !this.diagnostics.isFinished()) {
      this.diagnostics.onDisconnect({
        byClient: false,
        code: null,
        reason: `error:${kind}`,
      });
      this.diagnostics.finish();
    }
    this.callbacks?.onInputLevel(0);
    this.callbacks?.onOutputLevel(0);
    this.callbacks?.onSnapshot({
      state: 'error',
      pendingAction: this.pendingAction,
      errorKind: kind,
      errorMessage: message,
    });
  }

  async stop(): Promise<void> {
    this.running = false;
    this.clearThinkingTimer();
    this.clearInterChunkWaitTimer();
    this.vadGate.reset();
    if (this.interruptedTimer) {
      clearTimeout(this.interruptedTimer);
      this.interruptedTimer = null;
    }
    this.liveClient.close();
    if (this.diagnostics && !this.diagnostics.isFinished()) {
      this.diagnostics.onDisconnect({
        byClient: true,
        code: 1000,
        reason: 'Session ended by user',
      });
      this.diagnostics.finish();
    }
    this.diagnostics = null;
    await Promise.allSettled([this.audioInput.stop(), this.audioOutput.dispose()]);
    this.callbacks?.onInputLevel(0);
    this.callbacks?.onOutputLevel(0);
    this.pendingAction = null;
    this.activeKeySlot = null;
    this.activeApiKey = null;
    this.attemptedFailoverSlots.clear();
    this.failoverInProgress = false;
    this.recentTranscriptNotes = [];
    this.isSpeakingOut = false;
    this.assistantTurnInProgress = false;
    this.echoSuppressedUntilMs = 0;
    this.outputTurnEnded = false;
    this.handledToolCallIds.clear();
    this.visualState = 'idle';
    this.callbacks = null;
  }
}
