import type { ConfigContext } from 'expo/config';
import NetInfo from '@react-native-community/netinfo';
import * as Updates from 'expo-updates';

import resolveAppConfig from '../../../../app.config';
import { appStorage } from '@/lib/storage';
import {
  checkAndSyncExpoOta,
  compareManifestWithInstalled,
  DEFAULT_MANIFEST_URL,
  fetchLatestManifest,
  getLatestManifestUrl,
  LatestManifestSchema,
  ManifestCheckError,
  markUpdateCheckRun,
  shouldRunScheduledUpdateCheck,
  UpdateCheckOfflineError,
  type LatestManifest,
} from '../updateManifest';
import { useUpdaterStore } from '../updaterStore';

describe('in-app updater manifest, OTA config, and throttling', () => {
  const originalFetch = globalThis.fetch;
  const updatesMutable = Updates as unknown as {
    isEnabled: boolean;
    checkForUpdateAsync: jest.Mock;
    fetchUpdateAsync: jest.Mock;
    channel: string;
  };

  beforeEach(() => {
    jest.clearAllMocks();
    appStorage.remove('lumen.updater.last_check_ms.v1');
    delete process.env.EXPO_PUBLIC_LATEST_MANIFEST_URL;
    delete process.env.EXPO_PUBLIC_UPDATES_URL;
    delete process.env.EXPO_PUBLIC_EAS_PROJECT_ID;
    globalThis.fetch = originalFetch;
    updatesMutable.isEnabled = false;
    useUpdaterStore.setState({
      checking: false,
      status: 'up_to_date',
      checkOutcome: 'idle',
      manifest: null,
      phase: 'idle',
      progress: 0,
      errorMessage: null,
      apkErrorMessage: null,
      otaStatus: 'idle',
      otaErrorMessage: null,
      apkDownloadErrorMessage: null,
      offlineNotice: null,
      otaReadyToReload: false,
      dismissedOptional: false,
      lastCheckedAtMs: null,
    });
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

  it('rejects malformed JSON manifests immediately without retrying', async () => {
    const fetchMalformed = jest.fn(async () => ({
      ok: true,
      status: 200,
      text: async () => '<html><body>Not JSON</body></html>',
    }));
    globalThis.fetch = fetchMalformed as unknown as typeof fetch;

    await expect(fetchLatestManifest()).rejects.toMatchObject({
      name: 'ManifestCheckError',
      kind: 'malformed_manifest',
      message: 'Update manifest format is invalid.',
    });
    expect(fetchMalformed).toHaveBeenCalledTimes(1);
  });

  it('retries temporary network interruption once and succeeds on recovery', async () => {
    let calls = 0;
    const flakyFetch = jest.fn(async () => {
      calls += 1;
      if (calls === 1) {
        throw new Error('ECONNRESET');
      }
      return {
        ok: true,
        status: 200,
        text: async () => JSON.stringify(sampleManifest),
      };
    });
    globalThis.fetch = flakyFetch as unknown as typeof fetch;

    await expect(fetchLatestManifest()).resolves.toEqual(sampleManifest);
    expect(flakyFetch).toHaveBeenCalledTimes(2);
  });

  it('aborts slow manifest requests and classifies server timeout without blaming user internet', async () => {
    jest.useFakeTimers();
    const slowFetch = jest.fn((_url: string, init?: RequestInit) => {
      return new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          const abortErr = new Error('Aborted');
          abortErr.name = 'AbortError';
          reject(abortErr);
        });
      });
    });
    globalThis.fetch = slowFetch as unknown as typeof fetch;

    const promise = fetchLatestManifest().catch((e: unknown) => e);
    await jest.advanceTimersByTimeAsync(22_000);
    const err = await promise;
    jest.useRealTimers();

    expect(err).toBeInstanceOf(ManifestCheckError);
    expect((err as ManifestCheckError).kind).toBe('timeout');
    expect((err as ManifestCheckError).message).not.toMatch(/check your connection/i);
  });

  it('detects OTA update availability when Expo Updates is enabled', async () => {
    updatesMutable.isEnabled = true;
    updatesMutable.checkForUpdateAsync.mockResolvedValueOnce({ isAvailable: true });
    updatesMutable.fetchUpdateAsync.mockResolvedValueOnce({ isNew: true });

    const ota = await checkAndSyncExpoOta();
    expect(ota).toMatchObject({
      status: 'downloaded',
      updateDownloaded: true,
      offline: false,
    });
  });

  it('reports OTA service failure honestly even when GitHub manifest reports up to date', async () => {
    updatesMutable.isEnabled = true;
    updatesMutable.checkForUpdateAsync.mockRejectedValueOnce(new Error('Expo manifest server returned 503'));
    globalThis.fetch = jest.fn(async () => ({
      ok: true,
      status: 200,
      text: async () =>
        JSON.stringify({
          ...sampleManifest,
          version: '9.9.9',
          versionCode: 999999,
          minSupportedVersionCode: 10000,
        }),
    })) as unknown as typeof fetch;

    await useUpdaterStore.getState().checkForUpdates({ force: true });
    const failedState = useUpdaterStore.getState();
    expect(failedState.otaStatus).toBe('error');
    expect(failedState.errorMessage).toMatch(/Expo OTA check failed/i);
    expect(failedState.checkOutcome).toBe('failed');

    // Retry succeeds cleanly after service recovers
    updatesMutable.checkForUpdateAsync.mockResolvedValueOnce({ isAvailable: false });
    await useUpdaterStore.getState().checkForUpdates({ force: true });
    const recovered = useUpdaterStore.getState();
    expect(recovered.errorMessage).toBeNull();
    expect(recovered.otaErrorMessage).toBeNull();
    expect(recovered.apkErrorMessage).toBeNull();
  });

  it('reports GitHub manifest failure separately even when Expo OTA succeeds and allows cancellation', async () => {
    updatesMutable.isEnabled = true;
    updatesMutable.checkForUpdateAsync.mockResolvedValueOnce({ isAvailable: false });
    globalThis.fetch = jest.fn(async () => ({
      ok: false,
      status: 500,
      text: async () => 'Internal error',
    })) as unknown as typeof fetch;

    await useUpdaterStore.getState().checkForUpdates({ force: true });
    const state = useUpdaterStore.getState();
    expect(state.apkErrorMessage).toMatch(/Manifest server returned 500/);
    expect(state.otaStatus).toBe('up_to_date');
    expect(state.errorMessage).toMatch(/Release check failed/);

    useUpdaterStore.getState().cancelUpdateCheck();
    expect(useUpdaterStore.getState().checking).toBe(false);
  });
});
