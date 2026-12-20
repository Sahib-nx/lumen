const BASE64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/**
 * Encodes raw bytes into standard Base64 without relying on Node Buffer globals
 * (works identically in Hermes, Web, and Jest).
 */
export function bytesToBase64(bytes: Uint8Array): string {
  let output = '';
  const len = bytes.length;
  for (let i = 0; i < len; i += 3) {
    const a = bytes[i] ?? 0;
    const b = i + 1 < len ? (bytes[i + 1] ?? 0) : 0;
    const c = i + 2 < len ? (bytes[i + 2] ?? 0) : 0;
    const triplet = (a << 16) | (b << 8) | c;
    output += BASE64_CHARS[(triplet >> 18) & 63];
    output += BASE64_CHARS[(triplet >> 12) & 63];
    output += i + 1 < len ? BASE64_CHARS[(triplet >> 6) & 63] : '=';
    output += i + 2 < len ? BASE64_CHARS[triplet & 63] : '=';
  }
  return output;
}

export function base64ToBytes(base64: string): Uint8Array {
  const clean = base64.replace(/[^A-Za-z0-9+/=]/g, '');
  if (!clean) {
    return new Uint8Array(0);
  }
  let padding = 0;
  if (clean.endsWith('==')) padding = 2;
  else if (clean.endsWith('=')) padding = 1;

  const outLen = Math.max(0, Math.floor((clean.length * 3) / 4) - padding);
  const out = new Uint8Array(outLen);
  let outIdx = 0;

  for (let i = 0; i < clean.length; i += 4) {
    const c0 = BASE64_CHARS.indexOf(clean[i] ?? '');
    const c1 = BASE64_CHARS.indexOf(clean[i + 1] ?? '');
    const c2 = clean[i + 2] === '=' ? 0 : BASE64_CHARS.indexOf(clean[i + 2] ?? '');
    const c3 = clean[i + 3] === '=' ? 0 : BASE64_CHARS.indexOf(clean[i + 3] ?? '');
    if (c0 < 0 || c1 < 0) {
      break;
    }
    const triplet = (c0 << 18) | (c1 << 12) | ((c2 < 0 ? 0 : c2) << 6) | (c3 < 0 ? 0 : c3);
    if (outIdx < outLen) out[outIdx++] = (triplet >> 16) & 0xff;
    if (outIdx < outLen && clean[i + 2] !== '=') out[outIdx++] = (triplet >> 8) & 0xff;
    if (outIdx < outLen && clean[i + 3] !== '=') out[outIdx++] = triplet & 0xff;
  }
  return out;
}

export function int16PcmToBase64(samples: Int16Array): string {
  const bytes = new Uint8Array(samples.length * 2);
  for (let i = 0; i < samples.length; i += 1) {
    const s = samples[i] ?? 0;
    bytes[i * 2] = s & 0xff;
    bytes[i * 2 + 1] = (s >> 8) & 0xff;
  }
  return bytesToBase64(bytes);
}

export function base64ToInt16Pcm(base64: string): Int16Array {
  const bytes = base64ToBytes(base64);
  const sampleCount = Math.floor(bytes.length / 2);
  const samples = new Int16Array(sampleCount);
  for (let i = 0; i < sampleCount; i += 1) {
    const lo = bytes[i * 2] ?? 0;
    const hi = bytes[i * 2 + 1] ?? 0;
    let val = (hi << 8) | lo;
    if (val >= 0x8000) val -= 0x10000;
    samples[i] = val;
  }
  return samples;
}

export function float32ToInt16Pcm(samples: Float32Array): Int16Array {
  const out = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i += 1) {
    const clamped = Math.max(-1, Math.min(1, samples[i] ?? 0));
    out[i] = clamped < 0 ? Math.round(clamped * 0x8000) : Math.round(clamped * 0x7fff);
  }
  return out;
}

export function int16PcmToFloat32(samples: Int16Array): Float32Array {
  const out = new Float32Array(samples.length);
  for (let i = 0; i < samples.length; i += 1) {
    const s = samples[i] ?? 0;
    out[i] = s < 0 ? s / 0x8000 : s / 0x7fff;
  }
  return out;
}

/**
 * Downsamples mono float32 PCM from device hardware rate (e.g. 48kHz / 44.1kHz)
 * to Gemini Live's required 16kHz 16-bit LE mono PCM.
 */
export function downsampleTo16kHz(samples: Float32Array, fromRate: number): Int16Array {
  if (samples.length === 0) {
    return new Int16Array(0);
  }
  if (!Number.isFinite(fromRate) || fromRate <= 16_000) {
    return float32ToInt16Pcm(samples);
  }
  const ratio = fromRate / 16_000;
  const outLength = Math.max(1, Math.floor(samples.length / ratio));
  const out = new Int16Array(outLength);
  for (let i = 0; i < outLength; i += 1) {
    const start = Math.floor(i * ratio);
    const end = Math.min(samples.length, Math.max(start + 1, Math.floor((i + 1) * ratio)));
    let sum = 0;
    for (let j = start; j < end; j += 1) {
      sum += samples[j] ?? 0;
    }
    const avg = Math.max(-1, Math.min(1, sum / (end - start)));
    out[i] = avg < 0 ? Math.round(avg * 0x8000) : Math.round(avg * 0x7fff);
  }
  return out;
}

/**
 * Computes perceptual normalized RMS amplitude in [0, 1] for UI-thread
 * audio visualizations so soft speech stays legible and loud speech peaks cleanly.
 */
export function computeRmsNormalized(samples: Float32Array | Int16Array): number {
  if (samples.length === 0) {
    return 0;
  }
  const isInt16 = samples instanceof Int16Array;
  let sumSq = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const v = isInt16 ? (samples[i] ?? 0) / 32768 : (samples[i] ?? 0);
    sumSq += v * v;
  }
  const rms = Math.sqrt(sumSq / samples.length);
  // Gentle speech curve: maps ~0.004 noise floor -> 0, ~0.22 loud voice -> ~1
  const scaled = (rms - 0.004) / 0.22;
  return Math.max(0, Math.min(1, scaled));
}

/**
 * Computes N normalized energy buckets across a PCM buffer for live wave bars.
 */
export function computeBandLevels(
  samples: Float32Array | Int16Array,
  bandCount = 5
): number[] {
  if (bandCount <= 0 || samples.length === 0) {
    return new Array<number>(Math.max(0, bandCount)).fill(0);
  }
  const stride = Math.max(1, Math.floor(samples.length / bandCount));
  const levels: number[] = [];
  for (let b = 0; b < bandCount; b += 1) {
    const start = b * stride;
    const end = b === bandCount - 1 ? samples.length : Math.min(samples.length, start + stride);
    const slice = samples.subarray(start, end);
    levels.push(computeRmsNormalized(slice));
  }
  return levels;
}

/**
 * Estimates duration in milliseconds for 16-bit mono PCM audio at the given sample rate.
 */
export function computePcmDurationMs(sampleCount: number, sampleRate: number): number {
  if (sampleCount <= 0 || sampleRate <= 0) {
    return 0;
  }
  return (sampleCount / sampleRate) * 1000;
}
