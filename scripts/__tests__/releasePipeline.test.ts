// eslint-disable-next-line @typescript-eslint/no-require-imports
const fs = require('node:fs') as { readFileSync: (p: string, enc: string) => string };
// eslint-disable-next-line @typescript-eslint/no-require-imports
const path = require('node:path') as { join: (...parts: string[]) => string };

// eslint-disable-next-line @typescript-eslint/no-require-imports
const {
  classifyReleaseStrategy,
  didLockfileDependenciesChange,
  didPackageDependenciesChange,
  isSafeOtaPath,
} = require('../releaseClassifier') as {
  classifyReleaseStrategy: (params: Record<string, unknown>) => {
    buildMode: 'apk' | 'ota' | 'none';
    reason: string;
    nativeTriggers: string[];
  };
  didLockfileDependenciesChange: (a: unknown, b: unknown) => boolean;
  didPackageDependenciesChange: (a: unknown, b: unknown) => boolean;
  isSafeOtaPath: (filePath: string) => boolean;
};

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { validateProductionConfig } = require('../productionValidator') as {
  validateProductionConfig: (params: Record<string, unknown>) => {
    ok: boolean;
    errors: string[];
  };
};

describe('release pipeline strategy classifier', () => {
  it('chooses OTA for JS/TS/UI-only patch and minor changes when OTA secrets exist', () => {
    const res = classifyReleaseStrategy({
      eventName: 'push',
      forcedMode: 'auto',
      newReleasePublished: true,
      releaseType: 'minor',
      hasPreviousTag: true,
      hasActiveManifestBaseline: true,
      hasExpoOtaSecrets: true,
      changedFiles: [
        'src/features/home/HomeHeroCard.tsx',
        'app/(tabs)/index.tsx',
        'CHANGELOG.md',
        'package.json',
        'package-lock.json',
      ],
      dependenciesChanged: false,
      lockfileDepsChanged: false,
    });
    expect(res.buildMode).toBe('ota');
    expect(res.nativeTriggers).toEqual([]);
  });

  it('ignores semantic-release version bumps in package.json and package-lock.json', () => {
    expect(
      didPackageDependenciesChange(
        { version: '1.6.2', dependencies: { expo: '~58.1.3' } },
        { version: '1.6.3', dependencies: { expo: '~58.1.3' } }
      )
    ).toBe(false);

    expect(
      didPackageDependenciesChange(
        { version: '1.6.2', dependencies: { expo: '~58.1.3' } },
        { version: '1.6.3', dependencies: { expo: '~58.1.3', 'expo-camera': '~58.0.15' } }
      )
    ).toBe(true);

    expect(
      didLockfileDependenciesChange(
        { lockfileVersion: 3, packages: { '': { version: '1.6.2', dependencies: { expo: '~58.1.3' } } } },
        { lockfileVersion: 3, packages: { '': { version: '1.6.3', dependencies: { expo: '~58.1.3' } } } }
      )
    ).toBe(false);
  });

  it('forces APK build on any native, asset, plugin, dependency, or unknown file change', () => {
    expect(isSafeOtaPath('app.config.ts')).toBe(false);
    expect(isSafeOtaPath('plugins/withAndroidSigning.js')).toBe(false);
    expect(isSafeOtaPath('assets/images/icon.png')).toBe(false);
    expect(isSafeOtaPath('unknown-native-file.txt')).toBe(false);

    const nativeFiles = [
      'app.config.ts',
      'plugins/withApkInstaller.js',
      'assets/images/icon.png',
      'eas.json',
      'metro.config.js',
    ];
    for (const file of nativeFiles) {
      const res = classifyReleaseStrategy({
        eventName: 'push',
        forcedMode: 'auto',
        newReleasePublished: true,
        releaseType: 'patch',
        hasPreviousTag: true,
        hasActiveManifestBaseline: true,
        hasExpoOtaSecrets: true,
        changedFiles: ['src/features/home/HomeHeroCard.tsx', file],
        dependenciesChanged: false,
        lockfileDepsChanged: false,
      });
      expect(res.buildMode).toBe('apk');
      expect(res.nativeTriggers).toContain(file);
    }
  });

  it('falls back to safe APK build when OTA secrets are missing or release is major', () => {
    const noSecrets = classifyReleaseStrategy({
      eventName: 'push',
      newReleasePublished: true,
      releaseType: 'patch',
      hasPreviousTag: true,
      hasActiveManifestBaseline: true,
      hasExpoOtaSecrets: false,
      changedFiles: ['src/features/coach/CoachScreen.tsx'],
    });
    expect(noSecrets.buildMode).toBe('apk');

    const major = classifyReleaseStrategy({
      eventName: 'push',
      newReleasePublished: true,
      releaseType: 'major',
      hasPreviousTag: true,
      hasActiveManifestBaseline: true,
      hasExpoOtaSecrets: true,
      changedFiles: ['src/features/coach/CoachScreen.tsx'],
    });
    expect(major.buildMode).toBe('apk');
  });

  it('skips build when push has no releasable commits', () => {
    const res = classifyReleaseStrategy({
      eventName: 'push',
      newReleasePublished: false,
    });
    expect(res.buildMode).toBe('none');
  });
});

describe('production config validator', () => {
  const validExpoConfig = {
    android: { package: 'com.sahib.lumen', versionCode: 10602 },
    runtimeVersion: { policy: 'appVersion' },
    plugins: [
      './plugins/withAndroidSigning',
      './plugins/withApkInstaller',
      'expo-speech-recognition',
      'expo-notifications',
    ],
    updates: {
      enabled: true,
      requestHeaders: { 'expo-channel-name': 'production' },
    },
    extra: { eas: { projectId: '12345678-1234-1234-1234-1234567890ab' } },
  };
  const validEasConfig = { build: { production: { channel: 'production' } } };

  it('accepts valid production configuration', () => {
    const res = validateProductionConfig({
      packageVersion: '1.6.2',
      expoConfig: validExpoConfig,
      easConfig: validEasConfig,
      env: {
        EXPO_PUBLIC_LATEST_MANIFEST_URL:
          'https://github.com/Sahib-nx/lumen/releases/latest/download/latest.json',
        EXPO_PUBLIC_UPDATES_URL: 'https://u.expo.dev/12345678-1234-1234-1234-1234567890ab',
      },
    });
    expect(res.ok).toBe(true);
    expect(res.errors).toEqual([]);
  });

  it('rejects wrong package name, missing channel headers, or invalid Firebase/google-services', () => {
    const res = validateProductionConfig({
      packageVersion: '1.6.2',
      expoConfig: {
        ...validExpoConfig,
        android: { package: 'com.wrong.pkg', versionCode: 999 },
        updates: { enabled: false },
        extra: {},
      },
      easConfig: validEasConfig,
      env: {
        EXPO_PUBLIC_LATEST_MANIFEST_URL: 'http://insecure.example.com/latest.json',
        EXPO_PUBLIC_UPDATES_URL: 'https://u.expo.dev/12345678-1234-1234-1234-1234567890ab',
      },
      googleServicesJson: {
        client: [{ client_info: { android_client_info: { package_name: 'com.other.app' } } }],
      },
      requireFirebaseEnv: true,
    });
    expect(res.ok).toBe(false);
    expect(res.errors.length).toBeGreaterThanOrEqual(5);
  });

  it('ensures workflow files define concurrency locks, validation gates, and manual dispatch', () => {
    const root = process.cwd();
    const releaseYml = fs.readFileSync(path.join(root, '.github/workflows/release.yml'), 'utf8');
    const manualYml = fs.readFileSync(
      path.join(root, '.github/workflows/manual-apk-release.yml'),
      'utf8'
    );
    const apkAction = fs.readFileSync(
      path.join(root, '.github/actions/android-release-apk/action.yml'),
      'utf8'
    );

    expect(releaseYml).toContain('concurrency:');
    expect(releaseYml).toContain('needs: validate');
    expect(releaseYml).toContain('needs: [validate, release]');
    expect(manualYml).toContain('workflow_dispatch:');
    expect(manualYml).toContain('needs: validate');
    expect(apkAction).toContain('gradle/actions/setup-gradle@v4');
    expect(apkAction).toContain('--build-cache');
    expect(apkAction).toContain('arm64-v8a,armeabi-v7a');
  });
});
