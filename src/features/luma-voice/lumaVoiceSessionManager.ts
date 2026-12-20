import NetInfo from '@react-native-community/netinfo';

import { getGeminiApiKey } from '@/lib/ai';
import { getDayKey } from '@/lib/utils/date';
import { CURRENCY_MAP, type Budget, type Category, type UserProfile } from '@/types/finance';

import { AudioInputManager } from './audioInputManager';
import { AudioOutputManager } from './audioOutputManager';
import {
  buildLumaGreeting,
  buildLumaLiveSystemInstruction,
  GeminiLiveClient,
  type GeminiLiveErrorKind,
} from './geminiLiveClient';
import {
  executeLumaToolCall,
  LUMA_LIVE_TOOL_DECLARATIONS,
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

const USER_SPEECH_ACTIVE_THRESHOLD = 0.08;
const USER_SPEECH_SILENCE_HOLD_MS = 550;
/**
 * Cooldown after Luma's speaker playback ends before reopening mic upload,
 * absorbing Android speaker buffer latency and room reverb so Luma never
 * hears and interrupts herself.
 */
const ECHO_TAIL_COOLDOWN_MS = 500;
const NETINFO_TIMEOUT_MS = 3_000;
const DEFAULT_THINKING_TIMEOUT_MS = 12_000;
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
  >;
  audioInput?: Pick<AudioInputManager, 'ensurePermission' | 'start' | 'stop' | 'setMuted'>;
  audioOutput?: Pick<AudioOutputManager, 'initialize' | 'enqueuePcm24kBase64' | 'interrupt' | 'dispose'>;
  getApiKey?: () => Promise<string | null>;
  checkNetwork?: () => Promise<{ isConnected: boolean | null; isInternetReachable: boolean | null } | null>;
  executeTool?: typeof executeLumaToolCall;
  persistPending?: typeof persistPendingLumaAction;
  thinkingTimeoutMs?: number;
  noiseThinkingTimeoutMs?: number;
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
  private readonly getApiKeyFn: () => Promise<string | null>;
  private readonly checkNetworkFn: NonNullable<LumaSessionDependencies['checkNetwork']>;
  private readonly executeToolFn: typeof executeLumaToolCall;
  private readonly persistPendingFn: typeof persistPendingLumaAction;
  private readonly thinkingTimeoutMs: number;
  private readonly noiseThinkingTimeoutMs: number;

  private callbacks: LumaSessionCallbacks | null = null;
  private profile: UserProfile | null = null;
  private categories: readonly Category[] = [];
  private budgets: readonly Budget[] = [];
  private pendingAction: LumaPendingAction | null = null;
  private running = false;
  private muted = false;
  private isSpeakingOut = false;
  private echoSuppressedUntilMs = 0;
  private greeted = false;
  private speechActiveUntilMs = 0;
  private visualState: LumaVisualState = 'idle';
  private interruptedTimer: ReturnType<typeof setTimeout> | null = null;
  private thinkingTimer: ReturnType<typeof setTimeout> | null = null;
  private outputTurnEnded = false;
  private outputTranscriptBuffer = '';
  private inputTranscriptBuffer = '';
  private readonly handledToolCallIds = new Set<string>();

  constructor(deps: LumaSessionDependencies = {}) {
    this.liveClient = deps.liveClient ?? new GeminiLiveClient();
    this.audioInput = deps.audioInput ?? new AudioInputManager();
    this.audioOutput = deps.audioOutput ?? new AudioOutputManager();
    this.getApiKeyFn = deps.getApiKey ?? getGeminiApiKey;
    this.checkNetworkFn = deps.checkNetwork ?? fetchNetStateWithTimeout;
    this.executeToolFn = deps.executeTool ?? executeLumaToolCall;
    this.persistPendingFn = deps.persistPending ?? persistPendingLumaAction;
    this.thinkingTimeoutMs = deps.thinkingTimeoutMs ?? DEFAULT_THINKING_TIMEOUT_MS;
    this.noiseThinkingTimeoutMs = deps.noiseThinkingTimeoutMs ?? DEFAULT_NOISE_THINKING_TIMEOUT_MS;
  }

  private clearThinkingTimer(): void {
    if (this.thinkingTimer) {
      clearTimeout(this.thinkingTimer);
      this.thinkingTimer = null;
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
    this.running = true;
    this.greeted = false;
    this.muted = false;
    this.isSpeakingOut = false;
    this.echoSuppressedUntilMs = 0;
    this.pendingAction = null;
    this.outputTurnEnded = false;
    this.outputTranscriptBuffer = '';
    this.inputTranscriptBuffer = '';
    this.handledToolCallIds.clear();
    this.clearThinkingTimer();
    this.callbacks = params.callbacks;
    this.profile = params.profile;
    this.categories = params.categories;
    this.budgets = params.budgets;

    this.callbacks.onSnapshot({
      state: 'connecting',
      muted: false,
      userTranscript: '',
      lumaTranscript: '',
      pendingAction: null,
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

      const apiKey = await this.getApiKeyFn();
      if (!apiKey) {
        this.running = false;
        this.callbacks?.onSnapshot({
          state: 'error',
          errorKind: 'missing_key',
          errorMessage: 'Connect your free Gemini API key to talk with Luma.',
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
            this.echoSuppressedUntilMs = Number.MAX_SAFE_INTEGER;
            this.callbacks?.onInputLevel(0);
          } else if (wasSpeaking) {
            this.echoSuppressedUntilMs = Date.now() + ECHO_TAIL_COOLDOWN_MS;
          }
          if (!this.running || this.visualState === 'error') {
            return;
          }
          if (speaking) {
            this.setVisualState('luma_speaking');
          } else if (this.visualState === 'luma_speaking') {
            this.setVisualState('listening');
          }
        },
        onError: (msg) => {
          this.handleError('unknown', msg);
        },
      });

      const currency = CURRENCY_MAP[params.profile?.currency ?? 'INR'] ?? CURRENCY_MAP.INR;
      const firstName = params.profile?.name?.trim().split(/\s+/)[0] ?? null;
      const greetingText = buildLumaGreeting(firstName);
      const systemInstruction = buildLumaLiveSystemInstruction({
        firstName,
        currencyCode: currency.code,
        currencySymbol: currency.symbol,
        todayIso: getDayKey(new Date()),
        categoryNames: params.categories.map((c) => c.name),
      });

      this.liveClient.connect({
        apiKey,
        model: params.model,
        voiceName: params.voiceName,
        systemInstruction,
        tools: LUMA_LIVE_TOOL_DECLARATIONS,
        callbacks: {
          onSetupComplete: () => {
            if (!this.running) return;
            void this.startMicCapture();
            if (!this.greeted) {
              this.greeted = true;
              this.outputTurnEnded = false;
              this.outputTranscriptBuffer = '';
              this.setVisualState('thinking');
              this.armThinkingTimer(true);
              this.liveClient.triggerOpeningGreeting(greetingText);
            } else {
              this.setVisualState('listening');
            }
          },
          onAudioChunk24k: (chunk) => {
            if (!this.running) return;
            this.clearThinkingTimer();
            if (this.outputTurnEnded) {
              this.outputTurnEnded = false;
              this.outputTranscriptBuffer = '';
            }
            this.audioOutput.enqueuePcm24kBase64(chunk);
          },
          onInputTranscript: (text) => {
            this.inputTranscriptBuffer = (this.inputTranscriptBuffer + text).slice(-220);
            this.callbacks?.onSnapshot({ userTranscript: this.inputTranscriptBuffer.trim() });
          },
          onOutputTranscript: (text) => {
            this.clearThinkingTimer();
            if (this.outputTurnEnded) {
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
            this.inputTranscriptBuffer = '';
            this.outputTurnEnded = true;
            if (!this.isSpeakingOut && this.running && this.visualState !== 'error') {
              this.setVisualState('listening');
            }
          },
          onToolCall: (calls) => {
            void this.handleToolCalls(calls);
          },
          onError: (err) => {
            this.handleError(err.kind, err.message);
          },
          onClose: () => {
            if (this.running && this.visualState !== 'error') {
              void this.stop();
            }
          },
        },
      });
    } catch (error: unknown) {
      this.handleError(
        'unknown',
        error instanceof Error
          ? error.message
          : 'Could not start Luma Live voice right now. Please try again.'
      );
    }
  }

  private async startMicCapture(): Promise<void> {
    try {
      await this.audioInput.start({
        onPcmChunkBase64: (base64Pcm, level) => {
          if (!this.running || this.muted) {
            return;
          }
          // Half-duplex speaker echo guard: prevent Luma's own speaker output
          // from feeding back into Gemini Live and triggering self-interruption.
          if (this.isSpeakingOut || Date.now() < this.echoSuppressedUntilMs) {
            this.callbacks?.onInputLevel(0);
            return;
          }
          this.liveClient.sendAudioChunkBase64(base64Pcm);
          if (level >= USER_SPEECH_ACTIVE_THRESHOLD) {
            this.speechActiveUntilMs = Date.now() + USER_SPEECH_SILENCE_HOLD_MS;
            this.setVisualState('user_speaking');
          } else if (
            this.visualState === 'user_speaking' &&
            Date.now() > this.speechActiveUntilMs
          ) {
            this.setVisualState('thinking');
            this.armThinkingTimer(this.inputTranscriptBuffer.trim().length > 0);
          }
        },
        onLevel: (level) => {
          const suppressed =
            this.muted || this.isSpeakingOut || Date.now() < this.echoSuppressedUntilMs;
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

    this.setVisualState('thinking');
    this.armThinkingTimer(true);
    const responses: { id: string; name: string; response: Record<string, unknown> }[] = [];
    for (const call of uniqueCalls) {
      try {
        const output = await this.executeToolFn(
          call.name,
          call.args,
          this.getToolRuntimeContext()
        );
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
    this.isSpeakingOut = false;
    this.echoSuppressedUntilMs = 0;
    this.audioOutput.interrupt();
    this.callbacks?.onOutputLevel(0);
    this.outputTranscriptBuffer = '';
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
      this.callbacks?.onInputLevel(0);
      if (this.visualState === 'user_speaking') {
        this.setVisualState('listening');
      }
    }
    this.callbacks?.onSnapshot({ muted });
  }

  confirmPendingActionFromUi(): void {
    const outcome = this.persistPendingFn(this.getToolRuntimeContext());
    if (outcome.ok) {
      this.setVisualState('thinking');
      this.armThinkingTimer(true);
      this.liveClient.sendTextTurn(`I confirmed adding it. Reply briefly: ${outcome.message}`);
    } else {
      this.callbacks?.onSnapshot({ errorKind: 'unknown', errorMessage: outcome.message });
    }
  }

  cancelPendingActionFromUi(): void {
    this.pendingAction = null;
    this.callbacks?.onSnapshot({ pendingAction: null });
    this.setVisualState('thinking');
    this.armThinkingTimer(true);
    this.liveClient.sendTextTurn('Cancel that pending transaction. Acknowledge briefly.');
  }

  private handleError(kind: GeminiLiveErrorKind | 'permission' | 'offline', message: string): void {
    this.running = false;
    this.clearThinkingTimer();
    this.visualState = 'error';
    this.audioOutput.interrupt();
    void this.audioInput.stop();
    this.liveClient.close();
    this.callbacks?.onInputLevel(0);
    this.callbacks?.onOutputLevel(0);
    this.callbacks?.onSnapshot({
      state: 'error',
      errorKind: kind,
      errorMessage: message,
    });
  }

  async stop(): Promise<void> {
    this.running = false;
    this.clearThinkingTimer();
    if (this.interruptedTimer) {
      clearTimeout(this.interruptedTimer);
      this.interruptedTimer = null;
    }
    this.liveClient.close();
    await Promise.allSettled([this.audioInput.stop(), this.audioOutput.dispose()]);
    this.callbacks?.onInputLevel(0);
    this.callbacks?.onOutputLevel(0);
    this.pendingAction = null;
    this.isSpeakingOut = false;
    this.echoSuppressedUntilMs = 0;
    this.outputTurnEnded = false;
    this.handledToolCallIds.clear();
    this.visualState = 'idle';
    this.callbacks = null;
  }
}
