// eslint-disable-next-line @typescript-eslint/no-require-imports
const fs = require('node:fs');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const os = require('node:os');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const path = require('node:path');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const withLumaBackgroundWakeWord = require('../withLumaBackgroundWakeWord');

const mockManifest = () => ({
  manifest: {
    $: {},
    'uses-permission': [
      { $: { 'android:name': 'android.permission.FOREGROUND_SERVICE_MICROPHONE', 'tools:node': 'remove' } },
      { $: { 'android:name': 'android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK' } },
    ],
    application: [
      {
        $: { 'android:name': '.MainApplication' },
        service: [],
      },
    ],
  },
});

const mockMainAppContents = `package com.sahib.lumen
class MainApplication : Application(), ReactApplication {
  override val reactHost: ReactHost by lazy {
    ExpoReactHostFactory.getDefaultReactHost(
      context = applicationContext,
      packageList =
        PackageList(this).packages.apply {
          // Packages that cannot be autolinked yet can be added manually here
        }
    )
  }
}`;

let mockCapturedDangerousCallback: ((mod: { modRequest: { platformProjectRoot: string } }) => Promise<unknown>) | null = null;
let mockCapturedMainApp: { modResults: { contents: string } } | null = null;

jest.mock('expo/config-plugins', () => ({
  AndroidConfig: {
    Manifest: {
      getMainApplicationOrThrow: jest.fn((manifest) => manifest.manifest.application[0]),
    },
  },
  withAndroidManifest: jest.fn((config, cb) =>
    cb({
      ...config,
      modResults: mockManifest(),
    })
  ),
  withMainApplication: jest.fn((config, cb) => {
    const mod = { ...config, modResults: { contents: mockMainAppContents } };
    mockCapturedMainApp = cb(mod);
    return mockCapturedMainApp;
  }),
  withDangerousMod: jest.fn((config, [, cb]) => {
    mockCapturedDangerousCallback = cb;
    return config;
  }),
}));

describe('withLumaBackgroundWakeWord', () => {
  beforeEach(() => {
    mockCapturedDangerousCallback = null;
    mockCapturedMainApp = null;
  });

  it('declares microphone FGS permissions, removes legacy services, and registers LumaWakeWordPackage', async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'lumen-stage3-plugin-'));
    try {
      const proguardDir = path.join(tmpRoot, 'app');
      fs.mkdirSync(proguardDir, { recursive: true });
      fs.writeFileSync(path.join(proguardDir, 'proguard-rules.pro'), '# rules\n', 'utf8');

      withLumaBackgroundWakeWord({ name: 'Lumen', slug: 'lumen' });
      expect(mockCapturedMainApp?.modResults.contents).toContain(
        'add(com.sahib.lumen.wakeword.LumaWakeWordPackage())'
      );

      // Idempotency check on MainApplication patching
      const once = mockCapturedMainApp?.modResults.contents ?? '';
      expect(withLumaBackgroundWakeWord.registerPackageInMainApplication(once)).toBe(once);

      // Run dangerous mod to generate Kotlin sources, vector icon, and ProGuard rule
      expect(mockCapturedDangerousCallback).not.toBeNull();
      await mockCapturedDangerousCallback!({ modRequest: { platformProjectRoot: tmpRoot } });

      const pkgDir = path.join(
        tmpRoot,
        'app',
        'src',
        'main',
        'java',
        'com',
        'sahib',
        'lumen',
        'wakeword'
      );
      expect(fs.existsSync(path.join(pkgDir, 'LumaWakeWordForegroundService.kt'))).toBe(true);
      expect(fs.existsSync(path.join(pkgDir, 'LumaWakeWordModule.kt'))).toBe(true);
      expect(fs.existsSync(path.join(pkgDir, 'LumaWakeWordPackage.kt'))).toBe(true);
      expect(fs.existsSync(path.join(pkgDir, 'LumaWakeActivity.kt'))).toBe(true);

      const wakeActivityKt = fs.readFileSync(path.join(pkgDir, 'LumaWakeActivity.kt'), 'utf8');
      expect(wakeActivityKt).toContain('setShowWhenLocked(true)');
      expect(wakeActivityKt).toContain('setTurnScreenOn(true)');
      expect(wakeActivityKt).toContain('requestDismissKeyguard');
      expect(wakeActivityKt).toContain('override fun onNewIntent(intent: Intent)');
      expect(wakeActivityKt).not.toContain('ACQUIRE_CAUSES_WAKEUP');

      const moduleKt = fs.readFileSync(path.join(pkgDir, 'LumaWakeWordModule.kt'), 'utf8');
      expect(moduleKt).toContain('Settings.canDrawOverlays');
      expect(moduleKt).toContain('ACTION_MANAGE_OVERLAY_PERMISSION');
      expect(moduleKt).toContain('launchLumaVoiceScreen');
      expect(moduleKt).toContain('isDeviceLocked');

      const serviceKt = fs.readFileSync(
        path.join(pkgDir, 'LumaWakeWordForegroundService.kt'),
        'utf8'
      );
      expect(serviceKt).toContain('FOREGROUND_SERVICE_TYPE_MICROPHONE');
      expect(serviceKt).toContain('PARTIAL_WAKE_LOCK');
      expect(serviceKt).toContain('ACTION_STOP');
      expect(serviceKt).toContain('ForegroundServiceStartNotAllowedException');
      expect(serviceKt).toContain('onTimeout');

      const iconPath = path.join(tmpRoot, 'app', 'src', 'main', 'res', 'drawable', 'ic_luma_mic_stat.xml');
      expect(fs.existsSync(iconPath)).toBe(true);

      const proguard = fs.readFileSync(path.join(proguardDir, 'proguard-rules.pro'), 'utf8');
      expect(proguard).toContain('-keep class com.sahib.lumen.wakeword.** { *; }');

      // Run dangerous mod again to verify ProGuard rule is not duplicated
      await mockCapturedDangerousCallback!({ modRequest: { platformProjectRoot: tmpRoot } });
      const proguardAfter = fs.readFileSync(path.join(proguardDir, 'proguard-rules.pro'), 'utf8');
      expect(proguardAfter.match(/com\.sahib\.lumen\.wakeword/g)).toHaveLength(1);
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('keeps FOREGROUND_SERVICE_MEDIA_PLAYBACK and library services removed while declaring LumaWakeWordForegroundService', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { withAndroidManifest } = require('expo/config-plugins');
    (withAndroidManifest as jest.Mock).mockClear();
    withLumaBackgroundWakeWord({ name: 'Lumen', slug: 'lumen' });
    const manifestResult = (withAndroidManifest as jest.Mock).mock.results[0].value;
    const manifest = manifestResult.modResults.manifest;

    expect(manifest.$['xmlns:tools']).toBe('http://schemas.android.com/tools');
    const perms = manifest['uses-permission'] as { $: Record<string, string> }[];
    const findPerm = (name: string) => perms.find((p) => p.$['android:name'] === name);

    expect(findPerm('android.permission.RECORD_AUDIO')?.$['tools:node']).toBeUndefined();
    expect(findPerm('android.permission.FOREGROUND_SERVICE')?.$['tools:node']).toBeUndefined();
    expect(findPerm('android.permission.FOREGROUND_SERVICE_MICROPHONE')?.$['tools:node']).toBeUndefined();
    expect(findPerm('android.permission.POST_NOTIFICATIONS')?.$['tools:node']).toBeUndefined();
    expect(findPerm('android.permission.WAKE_LOCK')?.$['tools:node']).toBeUndefined();
    expect(findPerm('android.permission.SYSTEM_ALERT_WINDOW')?.$['tools:node']).toBeUndefined();
    expect(findPerm('android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK')?.$['tools:node']).toBe('remove');

    const activities = manifest.application[0].activity as { $: Record<string, string> }[];
    const wakeActivity = activities.find((a) => a.$['android:name'] === '.wakeword.LumaWakeActivity');
    expect(wakeActivity?.$).toEqual({
      'android:name': '.wakeword.LumaWakeActivity',
      'android:exported': 'false',
      'android:excludeFromRecents': 'true',
      'android:launchMode': 'singleInstance',
      'android:taskAffinity': '',
      'android:theme': '@android:style/Theme.Black.NoTitleBar.Fullscreen',
    });

    const services = manifest.application[0].service as { $: Record<string, string> }[];
    const findSvc = (name: string) => services.find((s) => s.$['android:name'] === name);

    expect(findSvc('com.margelo.nitro.wakeword.WakeWordForegroundService')?.$['tools:node']).toBe('remove');
    expect(findSvc('com.swmansion.audioapi.system.CentralizedForegroundService')?.$['tools:node']).toBe('remove');
    expect(findSvc('.wakeword.LumaWakeWordForegroundService')?.$).toEqual({
      'android:name': '.wakeword.LumaWakeWordForegroundService',
      'android:exported': 'false',
      'android:foregroundServiceType': 'microphone',
      'android:stopWithTask': 'true',
    });
  });
});
