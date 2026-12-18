import { execFileSync, execSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import validator from './productionValidator.js';

const { validateProductionConfig } = validator;

function parseArgs(argv) {
  return {
    exportBundle: argv.includes('--export-bundle'),
    checkUrls: argv.includes('--check-urls'),
    requireFirebaseEnv: argv.includes('--require-firebase-env'),
  };
}

function loadDotEnvIfPresent(envPath) {
  const loaded = {};
  if (!fs.existsSync(envPath)) return loaded;
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq > 0) {
      const k = trimmed.slice(0, eq).trim();
      const v = trimmed.slice(eq + 1).trim();
      loaded[k] = v;
    }
  }
  return loaded;
}

async function verifyReachableManifest(manifestUrl) {
  const res = await fetch(manifestUrl, {
    method: 'GET',
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) {
    throw new Error(`Manifest URL ${manifestUrl} returned HTTP ${res.status}`);
  }
  const json = await res.json();
  if (!json?.version || !json?.apkUrl) {
    throw new Error(`Manifest URL ${manifestUrl} returned invalid payload`);
  }
  console.log(`Verified manifest endpoint (${json.version}): ${manifestUrl}`);
}

async function main() {
  const flags = parseArgs(process.argv.slice(2));
  const rootDir = process.cwd();
  const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
  const easConfig = fs.existsSync(path.join(rootDir, 'eas.json'))
    ? JSON.parse(fs.readFileSync(path.join(rootDir, 'eas.json'), 'utf8'))
    : null;
  const googleServicesPath = process.env.GOOGLE_SERVICES_JSON || path.join(rootDir, 'google-services.json');
  const googleServicesJson = fs.existsSync(googleServicesPath)
    ? JSON.parse(fs.readFileSync(googleServicesPath, 'utf8'))
    : null;

  const dotEnv = loadDotEnvIfPresent(path.join(rootDir, '.env'));
  const mergedEnv = { ...dotEnv, ...process.env, EXPO_NO_TELEMETRY: '1' };

  const rawExpoConfig =
    process.platform === 'win32'
      ? execSync('npx expo config --type public --json', { encoding: 'utf8', env: mergedEnv })
      : execFileSync('npx', ['expo', 'config', '--type', 'public', '--json'], {
          encoding: 'utf8',
          env: mergedEnv,
        });
  const expoConfig = JSON.parse(rawExpoConfig);

  const result = validateProductionConfig({
    packageVersion: pkg.version,
    expoConfig,
    easConfig,
    env: mergedEnv,
    googleServicesJson,
    requireFirebaseEnv: flags.requireFirebaseEnv,
  });

  for (const warn of result.warnings) {
    console.warn(`WARN: ${warn}`);
  }
  if (!result.ok) {
    for (const err of result.errors) {
      console.error(`ERROR: ${err}`);
    }
    process.exit(1);
  }

  console.log(
    `Validated Expo config: ${expoConfig.android.package} v${pkg.version} (code ${expoConfig.android.versionCode})`
  );

  if (flags.checkUrls && result.manifestUrl) {
    await verifyReachableManifest(result.manifestUrl);
  }

  if (flags.exportBundle) {
    const tmpOut = fs.mkdtempSync(path.join(os.tmpdir(), 'lumen-bundle-check-'));
    try {
      if (process.platform === 'win32') {
        execSync(`npx expo export --platform android --output-dir "${tmpOut}"`, {
          stdio: 'inherit',
          env: mergedEnv,
        });
      } else {
        execFileSync('npx', ['expo', 'export', '--platform', 'android', '--output-dir', tmpOut], {
          stdio: 'inherit',
          env: mergedEnv,
        });
      }
      console.log('Production Android JS bundle export succeeded.');
    } finally {
      fs.rmSync(tmpOut, { recursive: true, force: true });
    }
  }
}

main().catch((err) => {
  console.error('Production validation failed:', err);
  process.exit(1);
});
