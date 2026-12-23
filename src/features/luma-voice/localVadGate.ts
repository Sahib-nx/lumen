export interface LocalVadGateOptions {
  /** Minimum normalized level to open the speech gate (quiet-speech friendly). */
  speechStartThreshold?: number;
  /** Lower hysteresis threshold while already speaking so soft syllables stay intact. */
  speechContinueThreshold?: number;
  /** Rolling silent audio kept before speech starts so word onsets are not clipped. */
  preRollMs?: number;
  /** Tail audio kept after speech drops so natural pauses and word endings stay intact. */
  hangoverMs?: number;
  /** Default chunk duration when a caller omits explicit durationMs (1024 / 16kHz). */
  defaultChunkDurationMs?: number;
}

export interface LocalVadProcessInput {
  base64Pcm: string;
  level: number;
  durationMs?: number;
  nowMs?: number;
}

export interface LocalVadProcessOutput {
  shouldSend: boolean;
  /** Chunks to transmit in chronological order (includes pre-roll on speech onset). */
  chunks: string[];
  speechActive: boolean;
  transition: 'none' | 'started' | 'ended';
}

interface BufferedChunk {
  base64Pcm: string;
  durationMs: number;
}

export const DEFAULT_VAD_SPEECH_START_THRESHOLD = 0.026;
export const DEFAULT_VAD_SPEECH_CONTINUE_THRESHOLD = 0.015;
export const DEFAULT_VAD_PRE_ROLL_MS = 360;
export const DEFAULT_VAD_HANGOVER_MS = 950;
export const DEFAULT_VAD_CHUNK_DURATION_MS = 64;

const MAX_NOISE_FLOOR = 0.018;
const NOISE_FLOOR_MARGIN = 0.012;
const NOISE_FLOOR_ALPHA = 0.08;

/**
 * Zero-dependency local energy VAD with hysteresis, bounded adaptive noise floor,
 * ~360ms pre-roll ring buffer, and ~950ms pause hangover. Prevents continuous silence
 * upload while preserving quiet speech onsets, natural mid-sentence pauses, and
 * clean `'ended'` transitions so the caller can send `audioStreamEnd: true` to Gemini Live.
 */
export class LocalVadGate {
  private readonly speechStartThreshold: number;
  private readonly speechContinueThreshold: number;
  private readonly preRollMs: number;
  private readonly hangoverMs: number;
  private readonly defaultChunkDurationMs: number;

  private preRoll: BufferedChunk[] = [];
  private preRollDurationMs = 0;
  private gateOpen = false;
  private hangoverUntilMs = 0;
  private noiseFloor = 0;

  constructor(options: LocalVadGateOptions = {}) {
    this.speechStartThreshold =
      options.speechStartThreshold ?? DEFAULT_VAD_SPEECH_START_THRESHOLD;
    this.speechContinueThreshold =
      options.speechContinueThreshold ?? DEFAULT_VAD_SPEECH_CONTINUE_THRESHOLD;
    this.preRollMs = Math.max(0, options.preRollMs ?? DEFAULT_VAD_PRE_ROLL_MS);
    this.hangoverMs = Math.max(0, options.hangoverMs ?? DEFAULT_VAD_HANGOVER_MS);
    this.defaultChunkDurationMs = Math.max(
      1,
      options.defaultChunkDurationMs ?? DEFAULT_VAD_CHUNK_DURATION_MS
    );
  }

  isSpeechActive(): boolean {
    return this.gateOpen;
  }

  private pushPreRoll(base64Pcm: string, durationMs: number): void {
    if (this.preRollMs <= 0) {
      return;
    }
    this.preRoll.push({ base64Pcm, durationMs });
    this.preRollDurationMs += durationMs;
    while (this.preRoll.length > 1 && this.preRollDurationMs > this.preRollMs) {
      const dropped = this.preRoll.shift();
      if (dropped) {
        this.preRollDurationMs = Math.max(0, this.preRollDurationMs - dropped.durationMs);
      }
    }
  }

  private drainPreRoll(): string[] {
    if (this.preRoll.length === 0) {
      return [];
    }
    const drained = this.preRoll.map((entry) => entry.base64Pcm);
    this.preRoll = [];
    this.preRollDurationMs = 0;
    return drained;
  }

  private effectiveStartThreshold(): number {
    return Math.max(
      this.speechStartThreshold,
      Math.min(MAX_NOISE_FLOOR + NOISE_FLOOR_MARGIN, this.noiseFloor + NOISE_FLOOR_MARGIN)
    );
  }

  process(input: LocalVadProcessInput): LocalVadProcessOutput {
    const durationMs =
      input.durationMs && input.durationMs > 0 ? input.durationMs : this.defaultChunkDurationMs;
    const nowMs = input.nowMs ?? Date.now();
    const level = Math.max(0, input.level);

    if (!input.base64Pcm) {
      return { shouldSend: false, chunks: [], speechActive: this.gateOpen, transition: 'none' };
    }

    if (!this.gateOpen) {
      if (level >= this.effectiveStartThreshold()) {
        this.gateOpen = true;
        this.hangoverUntilMs = nowMs + this.hangoverMs;
        const chunks = [...this.drainPreRoll(), input.base64Pcm];
        return { shouldSend: true, chunks, speechActive: true, transition: 'started' };
      }

      // Gently track room noise floor only during confirmed silence, capped low
      // so quiet speech is never masked out.
      const clampedSample = Math.min(level, MAX_NOISE_FLOOR);
      this.noiseFloor =
        this.noiseFloor === 0
          ? clampedSample
          : this.noiseFloor * (1 - NOISE_FLOOR_ALPHA) + clampedSample * NOISE_FLOOR_ALPHA;

      this.pushPreRoll(input.base64Pcm, durationMs);
      return { shouldSend: false, chunks: [], speechActive: false, transition: 'none' };
    }

    // Gate is currently open: keep streaming on continued speech or during hangover.
    if (level >= this.speechContinueThreshold) {
      this.hangoverUntilMs = nowMs + this.hangoverMs;
      return {
        shouldSend: true,
        chunks: [input.base64Pcm],
        speechActive: true,
        transition: 'none',
      };
    }

    if (nowMs <= this.hangoverUntilMs) {
      return {
        shouldSend: true,
        chunks: [input.base64Pcm],
        speechActive: true,
        transition: 'none',
      };
    }

    this.gateOpen = false;
    this.hangoverUntilMs = 0;
    this.pushPreRoll(input.base64Pcm, durationMs);
    return {
      shouldSend: false,
      chunks: [],
      speechActive: false,
      transition: 'ended',
    };
  }

  /** Clears buffered audio and closes the gate (used on mute, echo guard, and session stop). */
  reset(): void {
    this.preRoll = [];
    this.preRollDurationMs = 0;
    this.gateOpen = false;
    this.hangoverUntilMs = 0;
    this.noiseFloor = 0;
  }
}
