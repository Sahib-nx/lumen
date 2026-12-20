import { Platform } from 'react-native';

import type {
  WakeWordDetectionCallback,
  WakeWordEngine,
  WakeWordEngineStatus,
  WakeWordErrorCallback,
} from './wakeWordTypes';

export const HEY_LUMA_MODEL_FILE = 'hey_luma.onnx';
export const HEY_LUMA_KEYWORD = 'hey_luma';
export const DEFAULT_WAKE_THRESHOLD = 0.8;
export const DEFAULT_WAKE_PATIENCE = 2;
export const DEFAULT_VAD_THRESHOLD = 0.3;
export const DEFAULT_REFRACTORY_MS = 1800;

/**
 * Exact runtime contract verified from `react-native-nitro-wakeword@0.2.3`
 * (`OpenWakeWordEngine.kt`). Used by both runtime checks and offline model validation.
 */
export const HEY_LUMA_MODEL_SPEC = {
  sampleRate: 16_000,
  chunkSamples: 1_280,
  melContextSamples: 480,
  melWindowFrames: 76,
  melBins: 32,
  embeddingDim: 96,
  expectedInputShape: '[1, N, 96]' as const,
  expectedOutputShape: '[1, 1]' as const,
  defaultWindowFrames: 16,
} as const;

interface NativeWakeWordFacade {
  readonly isLoaded: boolean;
  readonly isListening: boolean;
  load(config: {
    models: { model: string; keyword?: string; threshold?: number; patience?: number }[];
    vadThreshold?: number;
    refractoryMs?: number;
    foregroundService?: boolean;
  }): Promise<void>;
  unload(): void;
  start(): Promise<void>;
  stop(): void;
  hasMicrophonePermission(): boolean;
  requestMicrophonePermission(): Promise<boolean>;
  addDetectionListener(listener: (detection: { keyword: string; score: number; timestamp: number }) => void): () => void;
  addErrorListener(listener: (message: string) => void): () => void;
}

function loadNativeFacade(): NativeWakeWordFacade | null {
  if (Platform.OS !== 'android') {
    return null;
  }
  try {
    // Lazy require avoids crashing Expo Go, web builds, or Jest when the native Nitro binary isn't linked.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('react-native-nitro-wakeword') as {
      WakeWordEngine?: NativeWakeWordFacade;
    };
    return mod.WakeWordEngine ?? null;
  } catch {
    return null;
  }
}

export interface NitroWakeWordEngineOptions {
  modelFile?: string;
  keyword?: string;
  threshold?: number;
  patience?: number;
  vadThreshold?: number;
  refractoryMs?: number;
  /** Keep false for Stage 1 foreground-only activation. */
  foregroundService?: boolean;
  /** Injectable native module for unit tests. */
  nativeOverride?: NativeWakeWordFacade | null;
}

function isModelMissingMessage(msg: string): boolean {
  return /not found|missing|asset|no such file|failed to load|enoent|open\(/i.test(msg);
}

/**
 * Foreground-only local wake-word engine backed by react-native-nitro-wakeword
 * (openWakeWord ONNX pipeline + Silero VAD, MIT licensed, zero cloud streaming).
 */
export class NitroWakeWordEngine implements WakeWordEngine {
  readonly id = 'nitro-openwakeword';
  private status: WakeWordEngineStatus = 'uninitialized';
  private lastError: string | null = null;
  private native: NativeWakeWordFacade | null = null;
  private nativeUnsubDetection: (() => void) | null = null;
  private nativeUnsubError: (() => void) | null = null;
  private detectionListeners = new Set<WakeWordDetectionCallback>();
  private errorListeners = new Set<WakeWordErrorCallback>();
  private readonly opts: Required<Omit<NitroWakeWordEngineOptions, 'nativeOverride'>> & {
    nativeOverride?: NativeWakeWordFacade | null;
  };
  private initPromise: Promise<WakeWordEngineStatus> | null = null;
  private startCancelled = false;

  constructor(options: NitroWakeWordEngineOptions = {}) {
    this.opts = {
      modelFile: options.modelFile ?? HEY_LUMA_MODEL_FILE,
      keyword: options.keyword ?? HEY_LUMA_KEYWORD,
      threshold: options.threshold ?? DEFAULT_WAKE_THRESHOLD,
      patience: options.patience ?? DEFAULT_WAKE_PATIENCE,
      vadThreshold: options.vadThreshold ?? DEFAULT_VAD_THRESHOLD,
      refractoryMs: options.refractoryMs ?? DEFAULT_REFRACTORY_MS,
      foregroundService: options.foregroundService ?? false,
      nativeOverride: options.nativeOverride,
    };
  }

  getStatus(): WakeWordEngineStatus {
    return this.status;
  }

  getLastError(): string | null {
    return this.lastError;
  }

  onWakeWordDetected(callback: WakeWordDetectionCallback): () => void {
    this.detectionListeners.add(callback);
    return () => {
      this.detectionListeners.delete(callback);
    };
  }

  onError(callback: WakeWordErrorCallback): () => void {
    this.errorListeners.add(callback);
    return () => {
      this.errorListeners.delete(callback);
    };
  }

  private emitError(message: string): void {
    this.lastError = message;
    for (const cb of this.errorListeners) {
      cb(message);
    }
  }

  async initialize(): Promise<WakeWordEngineStatus> {
    if (this.status === 'ready' || this.status === 'listening') {
      return this.status;
    }
    if (this.initPromise) {
      return this.initPromise;
    }

    this.initPromise = (async () => {
      const facade =
        this.opts.nativeOverride !== undefined ? this.opts.nativeOverride : loadNativeFacade();
      if (!facade) {
        this.status = 'unavailable';
        this.lastError =
          'Local wake-word requires the Lumen Android development or production build.';
        return this.status;
      }
      this.native = facade;

      try {
        await facade.load({
          models: [
            {
              model: this.opts.modelFile,
              keyword: this.opts.keyword,
              threshold: this.opts.threshold,
              patience: this.opts.patience,
            },
          ],
          vadThreshold: this.opts.vadThreshold,
          refractoryMs: this.opts.refractoryMs,
          foregroundService: this.opts.foregroundService,
        });

        this.nativeUnsubDetection?.();
        this.nativeUnsubError?.();
        this.nativeUnsubDetection = facade.addDetectionListener((detection) => {
          if (
            this.opts.keyword &&
            detection.keyword.toLowerCase() !== this.opts.keyword.toLowerCase()
          ) {
            return;
          }
          for (const cb of this.detectionListeners) {
            cb(detection);
          }
        });
        this.nativeUnsubError = facade.addErrorListener((message) => {
          this.status = 'error';
          this.emitError(message || 'Wake-word runtime error.');
        });

        this.lastError = null;
        this.status = 'ready';
        return this.status;
      } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : String(error);
        if (isModelMissingMessage(msg)) {
          this.status = 'model_missing';
          this.lastError =
            'Custom "hey_luma.onnx" wake-word model is not bundled in assets/wakeword/ yet.';
        } else {
          this.status = 'error';
          this.lastError = `Wake-word engine failed to initialize: ${msg}`;
        }
        this.emitError(this.lastError);
        return this.status;
      } finally {
        this.initPromise = null;
      }
    })();

    return this.initPromise;
  }

  async startListening(): Promise<WakeWordEngineStatus> {
    if (this.status === 'listening') {
      return this.status;
    }
    this.startCancelled = false;
    if (this.status === 'uninitialized' || this.status === 'error') {
      const initStatus = await this.initialize();
      if (this.startCancelled) {
        return initStatus === 'listening' ? 'paused' : initStatus;
      }
      if (initStatus !== 'ready' && initStatus !== 'paused') {
        return initStatus;
      }
    }
    if (this.status === 'model_missing' || this.status === 'unavailable') {
      return this.status;
    }

    const facade = this.native;
    if (!facade || this.startCancelled) {
      if (!facade) {
        this.status = 'unavailable';
      }
      return this.status;
    }

    try {
      const granted =
        facade.hasMicrophonePermission() || (await facade.requestMicrophonePermission());
      if (this.startCancelled) {
        return this.status;
      }
      if (!granted) {
        this.status = 'permission_denied';
        this.emitError(
          'Microphone permission is required for hands-free "Hey Luma" detection.'
        );
        return this.status;
      }
      if (facade.isListening) {
        this.status = 'listening';
        return this.status;
      }
      await facade.start();
      if (this.startCancelled) {
        facade.stop();
        this.status = 'paused';
        return this.status;
      }
      this.lastError = null;
      this.status = 'listening';
      return this.status;
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : String(error);
      this.status = 'error';
      this.emitError(`Could not start wake-word listener: ${msg}`);
      return this.status;
    }
  }

  async stopListening(): Promise<void> {
    this.startCancelled = true;
    if (!this.native) {
      return;
    }
    try {
      if (this.native.isListening) {
        this.native.stop();
      }
      if (this.status === 'listening') {
        this.status = 'paused';
      }
    } catch (error: unknown) {
      this.emitError(
        error instanceof Error ? error.message : 'Failed to stop wake-word listener.'
      );
    }
  }

  dispose(): void {
    this.startCancelled = true;
    this.nativeUnsubDetection?.();
    this.nativeUnsubError?.();
    this.nativeUnsubDetection = null;
    this.nativeUnsubError = null;
    try {
      if (this.native?.isListening) {
        this.native.stop();
      }
      if (this.native?.isLoaded) {
        this.native.unload();
      }
    } catch {
      // Ignore cleanup errors on dispose
    }
    this.detectionListeners.clear();
    this.errorListeners.clear();
    this.native = null;
    this.status = 'uninitialized';
    this.lastError = null;
  }
}

export function createDefaultWakeWordEngine(): WakeWordEngine {
  return new NitroWakeWordEngine({ foregroundService: false });
}
