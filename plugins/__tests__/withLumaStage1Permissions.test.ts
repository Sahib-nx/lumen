// eslint-disable-next-line @typescript-eslint/no-require-imports
const { AndroidConfig } = require('expo/config-plugins');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const withLumaStage1Permissions = require('../withLumaStage1Permissions');

jest.mock('expo/config-plugins', () => ({
  AndroidConfig: {
    Permissions: {
      ensurePermissions: jest.fn((manifest, perms) => {
        manifest.manifest['uses-permission'] = manifest.manifest['uses-permission'] || [];
        for (const perm of perms) {
          if (
            !manifest.manifest['uses-permission'].some(
              (p: { $: { 'android:name': string } }) => p.$['android:name'] === perm
            )
          ) {
            manifest.manifest['uses-permission'].push({ $: { 'android:name': perm } });
          }
        }
      }),
    },
    Manifest: {
      getMainApplicationOrThrow: jest.fn((manifest) => manifest.manifest.application[0]),
    },
  },
  withAndroidManifest: jest.fn((config, cb) =>
    cb({
      ...config,
      modResults: {
        manifest: {
          $: {},
          'uses-permission': [
            { $: { 'android:name': 'android.permission.FOREGROUND_SERVICE_MICROPHONE' } },
            { $: { 'android:name': 'android.permission.SYSTEM_ALERT_WINDOW' } },
          ],
          application: [
            {
              $: { 'android:name': '.MainApplication' },
              service: [],
            },
          ],
        },
      },
    })
  ),
}));

describe('withLumaStage1Permissions', () => {
  it('keeps RECORD_AUDIO and removes foreground-service permissions and services with tools:node="remove"', () => {
    const result = withLumaStage1Permissions({ name: 'Lumen', slug: 'lumen' });
    expect(AndroidConfig.Permissions.ensurePermissions).toHaveBeenCalledWith(
      expect.anything(),
      ['android.permission.RECORD_AUDIO']
    );

    const manifest = result.modResults.manifest;
    expect(manifest.$['xmlns:tools']).toBe('http://schemas.android.com/tools');

    const perms = manifest['uses-permission'] as { $: Record<string, string> }[];
    const fgMic = perms.find(
      (p) => p.$['android:name'] === 'android.permission.FOREGROUND_SERVICE_MICROPHONE'
    );
    const fg = perms.find((p) => p.$['android:name'] === 'android.permission.FOREGROUND_SERVICE');
    const fgMedia = perms.find(
      (p) => p.$['android:name'] === 'android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK'
    );
    const record = perms.find((p) => p.$['android:name'] === 'android.permission.RECORD_AUDIO');
    const overlay = perms.find(
      (p) => p.$['android:name'] === 'android.permission.SYSTEM_ALERT_WINDOW'
    );

    expect(record).toBeDefined();
    expect(overlay).toBeUndefined();
    expect(fgMic?.$['tools:node']).toBe('remove');
    expect(fg?.$['tools:node']).toBe('remove');
    expect(fgMedia?.$['tools:node']).toBe('remove');

    const services = manifest.application[0].service as { $: Record<string, string> }[];
    expect(
      services.find(
        (s) => s.$['android:name'] === 'com.margelo.nitro.wakeword.WakeWordForegroundService'
      )?.$['tools:node']
    ).toBe('remove');
    expect(
      services.find(
        (s) => s.$['android:name'] === 'com.swmansion.audioapi.system.CentralizedForegroundService'
      )?.$['tools:node']
    ).toBe('remove');
  });
});
