import { Platform } from 'react-native';

import {
  computePcmDurationMs,
  computeRmsNormalized,
  downsampleTo16kHz,
  int16PcmToBase64,
} from './pcmAudio';

export interface AudioInputCallbacks {
  onPcmChunkBase64: (base64Pcm16k: string, levelNormalized: number, durationMs?: number) => void;
  onLevel: (levelNormalized: number) => void;
  onError: (message: string) => void;
}

interface NativeAudioApiModule {
  AudioRecorder: new (options?: {
    androidInputPreset?: 'voiceCommunication' | 'voiceRecognition';
    iosVoiceProcessing?: boolean;
  }) => {
    onAudioReady(
      options: { sampleRate: number; bufferLength: number; channelCount: number },
      callback: (event: {
        buffer: { sampleRate: number; getChannelData: (ch: number) => Float32Array };
        numFrames: number;
      }) => void
    ): { status: string; message?: string };
    clearOnAudioReady(): void;
    onError(callback: (err: { message: string }) => void): void;
    clearOnError(): void;
    start(): Promise<{ status: string; message?: string }>;
    stop(): Promise<unknown>;
    isRecording(): boolean;
  };
  AudioManager: {
    checkRecordingPermissions(): Promise<'Undetermined' | 'Denied' | 'Granted'>;
    requestRecordingPermissions(): Promise<'Undetermined' | 'Denied' | 'Granted'>;
    setSystemOptions(options: {
      android?: { mode?: 'inCommunication'; communicationDevice?: 'speaker' | 'earpiece' | 'systemDefault' };
    }): void;
    setAudioSessionActivity(enabled: boolean): Promise<void>;
  };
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

/**
 * Captures 16kHz 16-bit LE mono PCM audio using react-native-audio-api full-duplex
 * communication mode and streams normalized real-time mic levels without React re-renders.
 */
export class AudioInputManager {
  private recorder: InstanceType<NativeAudioApiModule['AudioRecorder']> | null = null;
  private audioApi: NativeAudioApiModule | null = null;
  private active = false;
  private muted = false;

  isActive(): boolean {
    return this.active;
  }

  isMuted(): boolean {
    return this.muted;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
  }

  async ensurePermission(): Promise<boolean> {
    const api = this.audioApi ?? loadAudioApi();
    if (!api) {
      return false;
    }
    this.audioApi = api;
    const status = await api.AudioManager.checkRecordingPermissions();
    if (status === 'Granted') {
      return true;
    }
    const requested = await api.AudioManager.requestRecordingPermissions();
    return requested === 'Granted';
  }

  async start(callbacks: AudioInputCallbacks): Promise<void> {
    if (this.active) {
      return;
    }
    const api = loadAudioApi();
    if (!api) {
      throw new Error('Full-duplex audio capture requires the Android Lumen build.');
    }
    this.audioApi = api;

    const granted = await this.ensurePermission();
    if (!granted) {
      throw new Error('Microphone permission is needed to talk to Luma.');
    }

    try {
      if (Platform.OS === 'android' && Number(Platform.Version) >= 31) {
        api.AudioManager.setSystemOptions({
          android: { mode: 'inCommunication', communicationDevice: 'speaker' },
        });
      }
      await api.AudioManager.setAudioSessionActivity(true).catch(() => undefined);
    } catch {
      // Proceed even if communication routing cannot be locked on older OEM ROMs
    }

    const recorder = new api.AudioRecorder({
      androidInputPreset: 'voiceCommunication',
      iosVoiceProcessing: true,
    });
    this.recorder = recorder;

    recorder.onError((err) => {
      callbacks.onError(err.message || 'Microphone capture error.');
    });

    const regResult = recorder.onAudioReady(
      { sampleRate: 16_000, bufferLength: 1024, channelCount: 1 },
      (event) => {
        if (!this.active || this.muted) {
          callbacks.onLevel(0);
          return;
        }
        const channelData = event.buffer.getChannelData(0);
        const level = computeRmsNormalized(channelData);
        callbacks.onLevel(level);
        const pcm16 = downsampleTo16kHz(channelData, event.buffer.sampleRate);
        if (pcm16.length > 0) {
          callbacks.onPcmChunkBase64(
            int16PcmToBase64(pcm16),
            level,
            computePcmDurationMs(pcm16.length, 16_000)
          );
        }
      }
    );

    if (regResult && regResult.status === 'error') {
      this.recorder = null;
      throw new Error(regResult.message || 'Could not configure microphone stream.');
    }

    const startResult = await recorder.start();
    if (startResult && startResult.status === 'error') {
      recorder.clearOnAudioReady();
      recorder.clearOnError();
      this.recorder = null;
      throw new Error(startResult.message || 'Could not start microphone.');
    }
    this.active = true;
  }

  async stop(): Promise<void> {
    this.active = false;
    this.muted = false;
    const rec = this.recorder;
    this.recorder = null;
    if (!rec) {
      return;
    }
    try {
      rec.clearOnAudioReady();
      rec.clearOnError();
      if (rec.isRecording()) {
        await rec.stop();
      }
    } catch {
      // Ignore teardown errors
    }
    try {
      await this.audioApi?.AudioManager.setAudioSessionActivity(false).catch(() => undefined);
    } catch {
      // Ignore deactivation errors
    }
  }
}
