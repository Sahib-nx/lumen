import { appStorage } from '@/lib/storage';
import {
  compareManifestWithInstalled,
  LatestManifestSchema,
  markUpdateCheckRun,
  shouldRunScheduledUpdateCheck,
  type LatestManifest,
} from '../updateManifest';

describe('in-app updater manifest and throttling', () => {
  beforeEach(() => {
    appStorage.remove('lumen.updater.last_check_ms.v1');
  });

  const sampleManifest: LatestManifest = {
    version: '1.4.0',
    versionCode: 10400,
    minSupportedVersionCode: 10200,
    apkUrl: 'https://github.com/Sahib-nx/lumen-releases/releases/download/v1.4.0/lumen-v1.4.0.apk',
    notes: 'Added in-app updater and OTA support.',
  };

  it('returns forced_update when installed versionCode is below minSupportedVersionCode', () => {
    expect(compareManifestWithInstalled(10000, sampleManifest)).toBe('forced_update');
  });

  it('returns optional_update when installed versionCode is supported but outdated', () => {
    expect(compareManifestWithInstalled(10300, sampleManifest)).toBe('optional_update');
  });

  it('returns up_to_date when installed versionCode matches or exceeds latest', () => {
    expect(compareManifestWithInstalled(10400, sampleManifest)).toBe('up_to_date');
  });

  it('throttles background update checks to once every 6 hours', () => {
    const t0 = 1_700_000_000_000;
    expect(shouldRunScheduledUpdateCheck(t0)).toBe(true);
    markUpdateCheckRun(t0);
    expect(shouldRunScheduledUpdateCheck(t0 + 2 * 60 * 60 * 1000)).toBe(false);
    expect(shouldRunScheduledUpdateCheck(t0 + 6 * 60 * 60 * 1000 + 1)).toBe(true);
  });

  it('rejects malformed manifest payloads via Zod validation', () => {
    expect(LatestManifestSchema.safeParse(sampleManifest).success).toBe(true);
    expect(LatestManifestSchema.safeParse({ version: '1.4.0' }).success).toBe(false);
  });
});
