const { AndroidConfig, withAndroidManifest } = require('expo/config-plugins');

const STAGE_1_REMOVED_PERMISSIONS = [
  'android.permission.FOREGROUND_SERVICE',
  'android.permission.FOREGROUND_SERVICE_MICROPHONE',
  'android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK',
];

const STAGE_1_STRIPPED_MAIN_PERMISSIONS = [
  'android.permission.SYSTEM_ALERT_WINDOW',
];

const STAGE_1_REMOVED_SERVICES = [
  'com.margelo.nitro.wakeword.WakeWordForegroundService',
  'com.swmansion.audioapi.system.CentralizedForegroundService',
];

function ensureToolsNamespace(manifest) {
  manifest.manifest.$ = manifest.manifest.$ || {};
  if (!manifest.manifest.$['xmlns:tools']) {
    manifest.manifest.$['xmlns:tools'] = 'http://schemas.android.com/tools';
  }
}

function removePermissionWithToolsNode(manifest, permissionName) {
  manifest.manifest['uses-permission'] = manifest.manifest['uses-permission'] || [];
  const existing = manifest.manifest['uses-permission'].find(
    (entry) => entry?.$?.['android:name'] === permissionName
  );
  if (existing) {
    existing.$['tools:node'] = 'remove';
  } else {
    manifest.manifest['uses-permission'].push({
      $: {
        'android:name': permissionName,
        'tools:node': 'remove',
      },
    });
  }
}

function removeServiceWithToolsNode(manifest, serviceName) {
  const app = AndroidConfig.Manifest.getMainApplicationOrThrow(manifest);
  app.service = Array.isArray(app.service) ? app.service : [];
  const existing = app.service.find((entry) => entry?.$?.['android:name'] === serviceName);
  if (existing) {
    existing.$['tools:node'] = 'remove';
  } else {
    app.service.push({
      $: {
        'android:name': serviceName,
        'tools:node': 'remove',
      },
    });
  }
}

function stripPermissionFromMainManifest(manifest, permissionName) {
  if (!Array.isArray(manifest.manifest['uses-permission'])) {
    return;
  }
  manifest.manifest['uses-permission'] = manifest.manifest['uses-permission'].filter(
    (entry) => entry?.$?.['android:name'] !== permissionName
  );
}

/**
 * Ensures Stage 1 "Hey Luma" stays strictly foreground-only by removing
 * foreground-service permissions and services merged from audio/wake-word libraries,
 * and stripping SYSTEM_ALERT_WINDOW from the main manifest (leaving src/debug intact).
 */
function withLumaStage1Permissions(config) {
  return withAndroidManifest(config, (modConfig) => {
    const manifest = modConfig.modResults;
    ensureToolsNamespace(manifest);
    AndroidConfig.Permissions.ensurePermissions(manifest, ['android.permission.RECORD_AUDIO']);

    for (const permission of STAGE_1_REMOVED_PERMISSIONS) {
      removePermissionWithToolsNode(manifest, permission);
    }
    for (const permission of STAGE_1_STRIPPED_MAIN_PERMISSIONS) {
      stripPermissionFromMainManifest(manifest, permission);
    }
    for (const service of STAGE_1_REMOVED_SERVICES) {
      removeServiceWithToolsNode(manifest, service);
    }

    return modConfig;
  });
}

module.exports = withLumaStage1Permissions;
