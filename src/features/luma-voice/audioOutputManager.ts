import { Platform } from 'react-native';

import {
  base64ToInt16Pcm,
  computePcmDurationMs,
  computeRmsNormalized,
} from './pcmAudio';

const GEMINI_OUTPUT_SAMPLE_RATE = 24_000;
const ENVELOPE_BUCKET_MS = 40;
const END_OF_SPEECH_GRACE_MS = 320;

interface NativeAudioBufferQueueNode {
  enqueueBuffer(buffer: unknown): string;
  clearBuffers(): void;
  start(): void;
  stop(): void;
  connect(dest: unknown): void;
  disconnect(): void;
  onbufferended: ((event: { bufferId: string; isLastBufferInQueue: boolean }) => void) | null;
}

interface NativeAudioContextLike {
  readonly destination: unknown;
  createBufferQueueSource(): NativeAudioBufferQueueNode;
  decodePCMInBase64(
    base64String: string,
    inputSampleRate: number,
    inputChannelCount: number
  ): Promise<unknown>;
  resume(): Promise<unknown>;
  close(): Promise<unknown>;
}

interface NativeAudioApiModule {
  AudioContext: new (options?: {
    sampleRate?: number;
    androidOutputProfile?: 'media' | 'voiceCommunication';
  }) => NativeAudioContextLike;
}

function loadAudioApi(): NativeAudioApiModule | null {
  if (Platform.OS === 'web') {
    return null;
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('react-native-audio-api') as NativeAudioApiModule;
  } catch {
    return null;
  }
}

export interface AudioOutputCallbacks {
  onPlaybackLevel: (levelNormalized: number) => void;
  onSpeakingStateChange: (speaking: boolean) => void;
  onError: (message: string) => void;
}

interface ScheduledEnvelopeSegment {
  endAtMs: number;
  levels: number[];
  startAtMs: number;
}

/**
 * Streams 24kHz 16-bit LE mono PCM audio chunks from Gemini Live through
 * react-native-audio-api's AudioBufferQueueSourceNode with real-time RMS
 * amplitude tracking computed directly from the decoded outgoing PCM waveform
 * and instant interruption (barge-in) flush.
 */
export class AudioOutputManager {
  private context: NativeAudioContextLike | null = null;
  private queueNode: NativeAudioBufferQueueNode | null = null;
  private callbacks: AudioOutputCallbacks | null = null;
  private started = false;
  private speaking = false;
  private enqueueEpoch = 0;
  private queuedDurationCursorMs = 0;
  private envelopeSegments: ScheduledEnvelopeSegment[] = [];
  private meterTimer: ReturnType<typeof setInterval> | null = null;
  private endOfSpeechTimer: ReturnType<typeof setTimeout> | null = null;
  private inFlightDecodes = 0;
  private decodeChain: Promise<void> = Promise.resolve();

  initialize(callbacks: AudioOutputCallbacks): void {
    this.callbacks = callbacks;
    const api = loadAudioApi();
    if (!api) {
      return;
    }
    try {
      const ctx = new api.AudioContext({
        sampleRate: GEMINI_OUTPUT_SAMPLE_RATE,
        androidOutputProfile: 'voiceCommunication',
      });
      const node = ctx.createBufferQueueSource();
      node.connect(ctx.destination);
      node.onbufferended = ({ isLastBufferInQueue }) => {
        if (
          isLastBufferInQueue &&
          this.envelopeSegments.length === 0 &&
          this.inFlightDecodes === 0
        ) {
          this.scheduleSpeakingEnd();
        }
      };
      this.context = ctx;
      this.queueNode = node;
      this.started = false;
    } catch (error: unknown) {
      callbacks.onError(
        error instanceof Error ? error.message : 'Could not initialize audio output.'
      );
    }
  }

  private clearEndOfSpeechTimer(): void {
    if (this.endOfSpeechTimer) {
      clearTimeout(this.endOfSpeechTimer);
      this.endOfSpeechTimer = null;
    }
  }

  private scheduleSpeakingEnd(): void {
    if (!this.speaking || this.endOfSpeechTimer) {
      return;
    }
    this.endOfSpeechTimer = setTimeout(() => {
      this.endOfSpeechTimer = null;
      if (this.envelopeSegments.length === 0 && this.inFlightDecodes === 0) {
        this.setSpeaking(false);
      }
    }, END_OF_SPEECH_GRACE_MS);
  }

  private setSpeaking(next: boolean): void {
    if (next) {
      this.clearEndOfSpeechTimer();
    }
    if (this.speaking === next) {
      return;
    }
    this.speaking = next;
    if (!next) {
      this.clearEndOfSpeechTimer();
      this.callbacks?.onPlaybackLevel(0);
    }
    this.callbacks?.onSpeakingStateChange(next);
  }

  private ensureMeterLoop(): void {
    if (this.meterTimer) {
      return;
    }
    this.meterTimer = setInterval(() => {
      const now = Date.now();
      while (this.envelopeSegments.length > 0 && this.envelopeSegments[0]!.endAtMs <= now) {
        this.envelopeSegments.shift();
      }
      const active = this.envelopeSegments[0];
      if (!active) {
        this.callbacks?.onPlaybackLevel(0);
        if (this.inFlightDecodes === 0) {
          this.scheduleSpeakingEnd();
        }
        this.stopMeterLoop();
        return;
      }
      const elapsed = Math.max(0, now - active.startAtMs);
      const bucketIdx = Math.min(
        active.levels.length - 1,
        Math.floor(elapsed / ENVELOPE_BUCKET_MS)
      );
      this.callbacks?.onPlaybackLevel(active.levels[bucketIdx] ?? 0);
    }, 33);
  }

  private stopMeterLoop(): void {
    if (this.meterTimer) {
      clearInterval(this.meterTimer);
      this.meterTimer = null;
    }
  }

  private scheduleEnvelopeFromPcm(base64Pcm: string): void {
    const pcm = base64ToInt16Pcm(base64Pcm);
    if (pcm.length === 0) {
      return;
    }
    const durationMs = computePcmDurationMs(pcm.length, GEMINI_OUTPUT_SAMPLE_RATE);
    const samplesPerBucket = Math.max(
      1,
      Math.floor((GEMINI_OUTPUT_SAMPLE_RATE * ENVELOPE_BUCKET_MS) / 1000)
    );
    const levels: number[] = [];
    for (let i = 0; i < pcm.length; i += samplesPerBucket) {
      const slice = pcm.subarray(i, Math.min(pcm.length, i + samplesPerBucket));
      levels.push(computeRmsNormalized(slice));
    }

    const now = Date.now();
    const startAtMs = Math.max(now, this.queuedDurationCursorMs);
    const endAtMs = startAtMs + durationMs;
    this.queuedDurationCursorMs = endAtMs;
    this.envelopeSegments.push({ startAtMs, endAtMs, levels });
    this.setSpeaking(true);
    this.ensureMeterLoop();
  }

  enqueuePcm24kBase64(base64Pcm: string): void {
    if (!base64Pcm) {
      return;
    }
    const epoch = this.enqueueEpoch;
    const ctx = this.context;
    const node = this.queueNode;
    if (!ctx || !node) {
      this.scheduleEnvelopeFromPcm(base64Pcm);
      return;
    }

    this.clearEndOfSpeechTimer();
    this.inFlightDecodes += 1;
    this.setSpeaking(true);
    this.decodeChain = this.decodeChain
      .then(async () => {
        if (epoch !== this.enqueueEpoch) {
          return;
        }
        const buffer = await ctx.decodePCMInBase64(base64Pcm, GEMINI_OUTPUT_SAMPLE_RATE, 1);
        if (epoch !== this.enqueueEpoch) {
          return;
        }
        await ctx.resume().catch(() => undefined);
        node.enqueueBuffer(buffer);
        this.scheduleEnvelopeFromPcm(base64Pcm);
        if (!this.started) {
          node.start();
          this.started = true;
        }
      })
      .catch((error: unknown) => {
        this.callbacks?.onError(
          error instanceof Error ? error.message : 'Audio playback decode error.'
        );
      })
      .finally(() => {
        if (epoch === this.enqueueEpoch) {
          this.inFlightDecodes = Math.max(0, this.inFlightDecodes - 1);
          if (this.inFlightDecodes === 0 && this.envelopeSegments.length === 0) {
            this.scheduleSpeakingEnd();
          }
        }
      });
  }

  /** Immediately halts playback and clears queued PCM chunks (used for user barge-in). */
  interrupt(): void {
    this.enqueueEpoch += 1;
    this.inFlightDecodes = 0;
    this.envelopeSegments = [];
    this.queuedDurationCursorMs = 0;
    this.clearEndOfSpeechTimer();
    this.stopMeterLoop();
    this.setSpeaking(false);
    try {
      this.queueNode?.clearBuffers();
    } catch {
      // Ignore queue clear error if already stopped
    }
  }

  async dispose(): Promise<void> {
    this.interrupt();
    const node = this.queueNode;
    const ctx = this.context;
    this.queueNode = null;
    this.context = null;
    this.started = false;
    try {
      if (node) {
        node.onbufferended = null;
        node.stop();
        node.disconnect();
      }
      await ctx?.close();
    } catch {
      // Ignore teardown errors
    }
    this.callbacks = null;
  }
}
