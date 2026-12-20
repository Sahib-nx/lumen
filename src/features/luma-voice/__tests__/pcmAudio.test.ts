import {
  base64ToInt16Pcm,
  computeBandLevels,
  computePcmDurationMs,
  computeRmsNormalized,
  downsampleTo16kHz,
  float32ToInt16Pcm,
  int16PcmToBase64,
  int16PcmToFloat32,
} from '../pcmAudio';

describe('PCM audio codec and reactive amplitude helpers', () => {
  it('round-trips Int16 PCM through Base64 accurately', () => {
    const input = new Int16Array([0, 1200, -1200, 16384, -16384, 32767, -32768]);
    const encoded = int16PcmToBase64(input);
    const decoded = base64ToInt16Pcm(encoded);
    expect(Array.from(decoded)).toEqual(Array.from(input));
  });

  it('converts between Float32 and Int16 with clamping', () => {
    const f = new Float32Array([-1.5, -0.5, 0, 0.5, 1.5]);
    const pcm = float32ToInt16Pcm(f);
    expect(pcm[0]).toBe(-32768);
    expect(pcm[2]).toBe(0);
    expect(pcm[4]).toBe(32767);
    const back = int16PcmToFloat32(pcm);
    expect(back[0]).toBeCloseTo(-1, 3);
    expect(back[4]).toBeCloseTo(1, 3);
  });

  it('downsamples 48kHz mono audio to 16kHz Int16 PCM', () => {
    const f48 = new Float32Array(480);
    f48.fill(0.5);
    const pcm16 = downsampleTo16kHz(f48, 48_000);
    expect(pcm16.length).toBe(160);
    expect(pcm16[0]).toBeGreaterThan(16000);
    expect(pcm16[0]).toBeLessThan(16500);
  });

  it('computes perceptual RMS levels where louder audio yields higher amplitude', () => {
    const silence = new Float32Array(256).fill(0);
    const quiet = new Float32Array(256).fill(0.03);
    const loud = new Float32Array(256).fill(0.25);

    expect(computeRmsNormalized(silence)).toBe(0);
    const quietLevel = computeRmsNormalized(quiet);
    const loudLevel = computeRmsNormalized(loud);
    expect(quietLevel).toBeGreaterThan(0);
    expect(loudLevel).toBeGreaterThan(quietLevel);
    expect(loudLevel).toBeLessThanOrEqual(1);

    const bands = computeBandLevels(loud, 5);
    expect(bands).toHaveLength(5);
    expect(bands.every((b) => b > 0.5)).toBe(true);
    expect(computePcmDurationMs(2400, 24_000)).toBe(100);
  });
});
