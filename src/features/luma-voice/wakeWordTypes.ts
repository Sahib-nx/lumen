export type WakeWordEngineStatus =
  | 'uninitialized'
  | 'ready'
  | 'listening'
  | 'paused'
  | 'model_missing'
  | 'permission_denied'
  | 'unavailable'
  | 'error';

export interface WakeWordDetectionEvent {
  keyword: string;
  score: number;
  timestamp: number;
}

export type WakeWordDetectionCallback = (event: WakeWordDetectionEvent) => void;
export type WakeWordErrorCallback = (message: string) => void;

/**
 * Replaceable on-device wake-word engine contract.
 * Stage 1 uses a foreground-only implementation; Stage 2 can wrap or replace
 * the lifecycle with an Android microphone foreground service without changing
 * the Gemini Live session or full-screen Luma UI.
 */
export interface WakeWordEngine {
  readonly id: string;
  getStatus(): WakeWordEngineStatus;
  getLastError(): string | null;
  initialize(): Promise<WakeWordEngineStatus>;
  startListening(): Promise<WakeWordEngineStatus>;
  stopListening(): Promise<void>;
  dispose(): void;
  onWakeWordDetected(callback: WakeWordDetectionCallback): () => void;
  onError(callback: WakeWordErrorCallback): () => void;
}
