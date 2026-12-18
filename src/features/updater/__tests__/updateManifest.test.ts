import type { ConfigContext } from 'expo/config';
import NetInfo from '@react-native-community/netinfo';

import resolveAppConfig from '../../../../app.config';
import { appStorage } from '@/lib/storage';
import {
  compareManifestWithInstalled,
  DEFAULT_MANIFEST_URL,
  fetchLatestManifest,
  getLatestManifestUrl,
  LatestManifestSchema,
  markUpdateCheckRun,
  shouldRunScheduledUpdateCheck,
  UpdateCheckOfflineError,
  type LatestManifest,
} from '../updateManifest';

describe('in-app updater manifest, OTA config, and throttling', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    jest.clearAllMocks();
    appStorage.remove('lumen.updater.last_check_ms.v1');
    delete process.env.EXPO_PUBLIC_LATEST_MANIFEST_URL;
    delete process.env.EXPO_PUBLIC_UPDATES_URL;
    delete process.env.EXPO_PUBLIC_EAS_PROJECT_ID;
    globalThis.fetch = originalFetch;
  });

  const sampleManifest: LatestManifest = {
    version: '1.6.3',
    versionCode: 10603,
    minSupportedVersionCode: 10200,
    apkUrl: 'https://github.com/Sahib-nx/lumen/releases/download/v1.6.3/lumen-v1.6.3.apk',
    notes: 'Bug fixes and UI improvements.',
  };

  it('defaults to the public Sahib-nx/lumen GitHub Releases latest.json endpoint', () => {
    expect(DEFAULT_MANIFEST_URL).toBe(
      'https://github.com/Sahib-nx/lumen/releases/latest/download/latest.json'
    );
    expect(getLatestManifestUrl()).toBe(DEFAULT_MANIFEST_URL);
  });

  it('skips update checks gracefully when offline without hitting fetch', async () => {
    (NetInfo.fetch as jest.Mock).mockResolvedValueOnce({
      isConnected: false,
      isInternetReachable: false,
    });
    const fetchSpy = jest.fn();
    globalThis.fetch = fetchSpy as unknown as typeof fetch;

    await expect(fetchLatestManifest()).rejects.toBeInstanceOf(UpdateCheckOfflineError);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('does not retry deterministic 404 HTTP errors and parses valid manifests cleanly', async () => {
    const fetch404 = jest.fn(async () => ({
      ok: false,
      status: 404,
      json: async () => ({}),
    }));
    globalThis.fetch = fetch404 as unknown as typeof fetch;

    await expect(fetchLatestManifest()).rejects.toThrow('Manifest server returned 404.');
    expect(fetch404).toHaveBeenCalledTimes(1);

    const fetchOk = jest.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => sampleManifest,
    }));
    globalThis.fetch = fetchOk as unknown as typeof fetch;
    await expect(fetchLatestManifest()).resolves.toEqual(sampleManifest);
  });

  it('returns forced_update when installed versionCode is below minSupportedVersionCode', () => {
    expect(compareManifestWithInstalled(10000, sampleManifest)).toBe('forced_update');
  });

  it('returns optional_update when installed versionCode is supported but outdated', () => {
    expect(compareManifestWithInstalled(10602, sampleManifest)).toBe('optional_update');
  });

  it('returns up_to_date when installed versionCode matches or exceeds latest', () => {
    expect(compareManifestWithInstalled(10603, sampleManifest)).toBe('up_to_date');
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
    expect(LatestManifestSchema.safeParse({ version: '1.6.3' }).success).toBe(false);
  });

  it('configures Expo Updates channel headers and EAS projectId when EXPO_PUBLIC_UPDATES_URL is set', () => {
    process.env.EXPO_PUBLIC_UPDATES_URL = 'https://u.expo.dev/12345678-1234-1234-1234-1234567890ab';
    const ctx = {
      config: { name: 'Lumen', slug: 'lumen' },
      projectRoot: process.cwd(),
      staticConfigPath: null,
      packageJsonPath: '',
    } as unknown as ConfigContext;
    const resolved = resolveAppConfig(ctx);
    expect(resolved.updates).toMatchObject({
      url: 'https://u.expo.dev/12345678-1234-1234-1234-1234567890ab',
      enabled: true,
      requestHeaders: { 'expo-channel-name': 'production' },
    });
    expect(resolved.extra?.eas).toEqual({
      projectId: '12345678-1234-1234-1234-1234567890ab',
    });
  });
});
