const { calculateAndroidVersionCode } = require('../plugins/versionCode');

const EXPECTED_ANDROID_PACKAGE = 'com.sahib.lumen';
const DEFAULT_MANIFEST_URL =
  'https://github.com/Sahib-nx/lumen/releases/latest/download/latest.json';

function isValidHttpsUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  try {
    const parsed = new URL(rawUrl.trim());
    return parsed.protocol === 'https:' && parsed.hostname.length > 0;
  } catch {
    return false;
  }
}

/**
 * Validates resolved Expo configuration, EAS channel setup, and production URLs.
 */
function validateProductionConfig({
  packageVersion,
  expoConfig,
  easConfig,
  env = {},
  googleServicesJson = null,
  requireFirebaseEnv = false,
}) {
  const errors = [];
  const warnings = [];

  if (!packageVersion || !/^\d+\.\d+\.\d+/.test(packageVersion)) {
    errors.push(`Invalid package.json version "${packageVersion}".`);
  }

  if (!expoConfig || typeof expoConfig !== 'object') {
    errors.push('Resolved Expo config is missing.');
    return { ok: false, errors, warnings };
  }

  if (expoConfig.android?.package !== EXPECTED_ANDROID_PACKAGE) {
    errors.push(
      `Expected android.package="${EXPECTED_ANDROID_PACKAGE}", got "${expoConfig.android?.package}".`
    );
  }

  const expectedCode = calculateAndroidVersionCode(packageVersion);
  if (expoConfig.android?.versionCode !== expectedCode) {
    errors.push(
      `Expected android.versionCode=${expectedCode} for version ${packageVersion}, got ${expoConfig.android?.versionCode}.`
    );
  }

  if (!expoConfig.runtimeVersion) {
    errors.push('Expo runtimeVersion is missing.');
  }

  const pluginNames = (expoConfig.plugins || []).map((entry) =>
    Array.isArray(entry) ? entry[0] : entry
  );
  for (const requiredPlugin of [
    './plugins/withAndroidSigning',
    './plugins/withApkInstaller',
    'expo-speech-recognition',
    'expo-notifications',
  ]) {
    if (!pluginNames.includes(requiredPlugin)) {
      errors.push(`Required Expo plugin "${requiredPlugin}" is missing from app.config.ts.`);
    }
  }

  if (!easConfig?.build?.production?.channel) {
    errors.push('eas.json must define build.production.channel.');
  } else if (easConfig.build.production.channel !== 'production') {
    errors.push(
      `eas.json build.production.channel expected "production", got "${easConfig.build.production.channel}".`
    );
  }

  const manifestUrl = env.EXPO_PUBLIC_LATEST_MANIFEST_URL?.trim() || DEFAULT_MANIFEST_URL;
  if (!isValidHttpsUrl(manifestUrl)) {
    errors.push(`Invalid HTTPS manifest URL: "${manifestUrl}".`);
  }

  const updatesUrl = env.EXPO_PUBLIC_UPDATES_URL?.trim();
  if (updatesUrl) {
    if (!isValidHttpsUrl(updatesUrl)) {
      errors.push(`Invalid HTTPS EXPO_PUBLIC_UPDATES_URL: "${updatesUrl}".`);
    }
    if (!expoConfig.updates?.enabled) {
      errors.push('EXPO_PUBLIC_UPDATES_URL is set, but expoConfig.updates.enabled is false.');
    }
    if (expoConfig.updates?.requestHeaders?.['expo-channel-name'] !== 'production') {
      errors.push(
        'expoConfig.updates.requestHeaders["expo-channel-name"] must be "production" when OTA updates are enabled.'
      );
    }
    if (!expoConfig.extra?.eas?.projectId) {
      errors.push('expoConfig.extra.eas.projectId must be configured when EXPO_PUBLIC_UPDATES_URL is set.');
    }
  }

  if (requireFirebaseEnv) {
    const requiredKeys = [
      'EXPO_PUBLIC_FIREBASE_API_KEY',
      'EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN',
      'EXPO_PUBLIC_FIREBASE_PROJECT_ID',
      'EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET',
      'EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID',
      'EXPO_PUBLIC_FIREBASE_APP_ID',
    ];
    for (const key of requiredKeys) {
      if (!env[key] || !String(env[key]).trim()) {
        errors.push(`Missing required production environment variable: ${key}`);
      }
    }

    if (!googleServicesJson) {
      errors.push('google-services.json is missing or unreadable.');
    } else {
      const clientPackages = (googleServicesJson.client || []).map(
        (c) => c?.client_info?.android_client_info?.package_name
      );
      if (!clientPackages.includes(EXPECTED_ANDROID_PACKAGE)) {
        errors.push(
          `google-services.json does not contain a client matching package "${EXPECTED_ANDROID_PACKAGE}".`
        );
      }
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    manifestUrl,
    updatesUrl: updatesUrl || null,
  };
}

module.exports = {
  EXPECTED_ANDROID_PACKAGE,
  DEFAULT_MANIFEST_URL,
  isValidHttpsUrl,
  validateProductionConfig,
};
