// eslint-disable-next-line @typescript-eslint/no-require-imports
const fs = require('node:fs');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const os = require('node:os');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const path = require('node:path');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { AndroidConfig } = require('expo/config-plugins');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const withApkInstaller = require('../withApkInstaller');

const tempAndroidRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'lumen-apk-plugin-'));

jest.mock('expo/config-plugins', () => ({
  AndroidConfig: {
    Permissions: {
      addPermission: jest.fn((manifest, perm) => {
        if (!manifest.permissions) manifest.permissions = [];
        manifest.permissions.push(perm);
      }),
    },
    Manifest: {
      getMainApplicationOrThrow: jest.fn((manifest) => manifest.application),
    },
  },
  withAndroidManifest: jest.fn((config, cb) =>
    cb({ ...config, modResults: { permissions: [], application: { provider: [] } } })
  ),
  withDangerousMod: jest.fn((config) => config),
}));

describe('withApkInstaller', () => {
  afterAll(() => {
    fs.rmSync(tempAndroidRoot, { recursive: true, force: true });
  });

  it('adds REQUEST_INSTALL_PACKAGES permission and FileProvider metadata', () => {
    const result = withApkInstaller({ name: 'Lumen' });
    expect(AndroidConfig.Permissions.addPermission).toHaveBeenCalledWith(
      expect.anything(),
      'android.permission.REQUEST_INSTALL_PACKAGES'
    );
    expect(result.modResults.application.provider).toHaveLength(1);
    expect(result.modResults.application.provider[0].$).toMatchObject({
      'android:name': 'androidx.core.content.FileProvider',
      'android:authorities': '${applicationId}.lumen.fileprovider',
      'android:grantUriPermissions': 'true',
    });
  });
});
