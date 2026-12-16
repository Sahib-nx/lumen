const fs = require('node:fs');
const path = require('node:path');
const { AndroidConfig, withAndroidManifest, withDangerousMod } = require('expo/config-plugins');

const INSTALL_PERMISSION = 'android.permission.REQUEST_INSTALL_PACKAGES';
const PROVIDER_AUTHORITY = '${applicationId}.lumen.fileprovider';
const PROVIDER_XML_NAME = 'lumen_apk_paths';

const FILE_PROVIDER_PATHS_XML = `<?xml version="1.0" encoding="utf-8"?>
<paths>
  <cache-path name="lumen_apk_cache" path="." />
  <files-path name="lumen_apk_files" path="." />
</paths>
`;

/**
 * Adds REQUEST_INSTALL_PACKAGES permission and an explicit FileProvider entry
 * with cache/files paths XML for safe APK installation intents on Android.
 */
function withApkInstaller(config) {
  let nextConfig = withAndroidManifest(config, (modConfig) => {
    const manifest = modConfig.modResults;
    AndroidConfig.Permissions.addPermission(manifest, INSTALL_PERMISSION);

    const app = AndroidConfig.Manifest.getMainApplicationOrThrow(manifest);
    if (!Array.isArray(app.provider)) {
      app.provider = [];
    }

    const exists = app.provider.some(
      (entry) => entry?.$?.['android:authorities'] === PROVIDER_AUTHORITY
    );

    if (!exists) {
      app.provider.push({
        $: {
          'android:name': 'androidx.core.content.FileProvider',
          'android:authorities': PROVIDER_AUTHORITY,
          'android:exported': 'false',
          'android:grantUriPermissions': 'true',
        },
        'meta-data': [
          {
            $: {
              'android:name': 'android.support.FILE_PROVIDER_PATHS',
              'android:resource': `@xml/${PROVIDER_XML_NAME}`,
            },
          },
        ],
      });
    }

    return modConfig;
  });

  nextConfig = withDangerousMod(nextConfig, [
    'android',
    async (modConfig) => {
      const xmlDir = path.join(
        modConfig.modRequest.platformProjectRoot,
        'app',
        'src',
        'main',
        'res',
        'xml'
      );
      fs.mkdirSync(xmlDir, { recursive: true });
      fs.writeFileSync(path.join(xmlDir, `${PROVIDER_XML_NAME}.xml`), FILE_PROVIDER_PATHS_XML, 'utf8');
      return modConfig;
    },
  ]);

  return nextConfig;
}

module.exports = withApkInstaller;
