const SAFE_OTA_EXACT_PATHS = new Set([
  'CHANGELOG.md',
  'README.md',
  'LICENSE',
  'tsconfig.json',
  'eslint.config.js',
  'jest.config.js',
  'jest.setup.js',
  'commitlint.config.js',
  '.releaserc.json',
  '.env.example',
  '.gitignore',
  'firestore.rules',
  'firestore.indexes.json',
  'expo-env.d.ts',
]);

const SAFE_OTA_PREFIXES = ['src/', 'app/', 'docs/', '.github/'];

const NATIVE_CRITICAL_PREFIXES = ['plugins/', 'assets/', 'android/'];
const NATIVE_CRITICAL_EXACT = new Set([
  'app.config.ts',
  'app.json',
  'eas.json',
  'google-services.json',
  'metro.config.js',
  'babel.config.js',
  'babel.config.cjs',
  'lumen-release.keystore',
]);

function isSafeOtaPath(filePath) {
  const normalized = String(filePath || '').replace(/\\/g, '/').trim();
  if (!normalized) {
    return true;
  }
  if (NATIVE_CRITICAL_EXACT.has(normalized)) {
    return false;
  }
  if (NATIVE_CRITICAL_PREFIXES.some((prefix) => normalized.startsWith(prefix))) {
    return false;
  }
  if (normalized === 'package.json' || normalized === 'package-lock.json') {
    return true;
  }
  if (SAFE_OTA_EXACT_PATHS.has(normalized)) {
    return true;
  }
  if (SAFE_OTA_PREFIXES.some((prefix) => normalized.startsWith(prefix))) {
    return true;
  }
  return false;
}

/**
 * Compares package.json objects ignoring version/metadata fields that semantic-release bumps.
 */
function didPackageDependenciesChange(prevPkg, nextPkg) {
  if (!prevPkg || !nextPkg) return true;
  const prevDeps = JSON.stringify(prevPkg.dependencies || {});
  const nextDeps = JSON.stringify(nextPkg.dependencies || {});
  const prevOverrides = JSON.stringify(prevPkg.overrides || {});
  const nextOverrides = JSON.stringify(nextPkg.overrides || {});
  const prevResolutions = JSON.stringify(prevPkg.resolutions || {});
  const nextResolutions = JSON.stringify(nextPkg.resolutions || {});
  return (
    prevDeps !== nextDeps ||
    prevOverrides !== nextOverrides ||
    prevResolutions !== nextResolutions
  );
}

/**
 * Compares package-lock.json dependency trees ignoring root version metadata bumped by semantic-release.
 */
function didLockfileDependenciesChange(prevLock, nextLock) {
  if (!prevLock || !nextLock) return true;
  const stripRootVersion = (lock) => {
    const packages = { ...(lock.packages || {}) };
    if (packages['']) {
      packages[''] = { ...packages[''], version: undefined };
    }
    return JSON.stringify({
      lockfileVersion: lock.lockfileVersion,
      packages,
      dependencies: lock.dependencies,
    });
  };
  return stripRootVersion(prevLock) !== stripRootVersion(nextLock);
}

/**
 * Decides whether a release should publish an Expo OTA update, build a full signed APK, or skip.
 * Defaults conservatively to `'apk'` whenever any native uncertainty exists.
 */
function classifyReleaseStrategy({
  eventName = 'push',
  forcedMode = 'auto',
  newReleasePublished = true,
  releaseType = 'patch',
  hasPreviousTag = true,
  hasActiveManifestBaseline = true,
  hasExpoOtaSecrets = false,
  changedFiles = [],
  dependenciesChanged = false,
  lockfileDepsChanged = false,
}) {
  if (forcedMode === 'apk') {
    return {
      buildMode: 'apk',
      reason: 'Manual APK build requested.',
      nativeTriggers: ['manual:apk'],
    };
  }

  if (eventName === 'push' && !newReleasePublished) {
    return {
      buildMode: 'none',
      reason: 'No releasable commits since last tag.',
      nativeTriggers: [],
    };
  }

  const nativeTriggers = [];
  if (releaseType === 'major') {
    nativeTriggers.push('release_type:major');
  }
  if (!hasPreviousTag) {
    nativeTriggers.push('no_previous_release_tag');
  }
  if (!hasActiveManifestBaseline) {
    nativeTriggers.push('no_existing_latest_json_baseline');
  }
  if (dependenciesChanged) {
    nativeTriggers.push('package.json:dependencies');
  }
  if (lockfileDepsChanged) {
    nativeTriggers.push('package-lock.json:dependencies');
  }

  for (const file of changedFiles) {
    const normalized = String(file || '').replace(/\\/g, '/').trim();
    if (!normalized) continue;
    if (!isSafeOtaPath(normalized)) {
      nativeTriggers.push(normalized);
    }
  }

  if (nativeTriggers.length > 0) {
    return {
      buildMode: 'apk',
      reason: `Native or binary-level changes detected (${nativeTriggers.slice(0, 5).join(', ')}). Building full signed APK.`,
      nativeTriggers,
    };
  }

  if (!hasExpoOtaSecrets) {
    return {
      buildMode: 'apk',
      reason:
        'Changes are OTA-compatible, but EXPO_TOKEN or EXPO_PUBLIC_UPDATES_URL is not configured; falling back to safe APK build.',
      nativeTriggers: [],
    };
  }

  return {
    buildMode: 'ota',
    reason: 'Changes are JS/TS/UI-only and OTA secrets are configured; publishing Expo OTA update.',
    nativeTriggers: [],
  };
}

module.exports = {
  isSafeOtaPath,
  didPackageDependenciesChange,
  didLockfileDependenciesChange,
  classifyReleaseStrategy,
};
