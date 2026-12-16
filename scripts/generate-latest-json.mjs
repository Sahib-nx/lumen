import fs from 'node:fs';
import path from 'node:path';
import latestManifest from './latestManifest.js';

export const {
  DEFAULT_MIN_SUPPORTED_VERSION_CODE,
  buildLatestManifest,
  extractLatestChangelogNotes,
  parseCliArgs,
} = latestManifest;

const cliScriptPath = Array.isArray(process.argv) ? process.argv[1] : undefined;
const isCliEntry =
  typeof cliScriptPath === 'string' &&
  path.basename(cliScriptPath) === 'generate-latest-json.mjs';

if (isCliEntry) {
  const args = parseCliArgs(process.argv.slice(2));
  const pkgPath = path.resolve(path.dirname(cliScriptPath), '../package.json');
  const fallbackPkg = fs.existsSync(pkgPath)
    ? JSON.parse(fs.readFileSync(pkgPath, 'utf8'))
    : { version: '1.0.0' };
  const version = args.version || fallbackPkg.version;
  const apkUrl = args['apk-url'] || '';
  const changelogPath = args.changelog || 'CHANGELOG.md';
  const prevPath = args['previous-manifest'];
  const outputPath = args.output || 'latest.json';
  const isBreaking = args.breaking === 'true' || args['release-type'] === 'major';

  const changelogText = fs.existsSync(changelogPath) ? fs.readFileSync(changelogPath, 'utf8') : '';
  let previousMin = DEFAULT_MIN_SUPPORTED_VERSION_CODE;
  if (prevPath && fs.existsSync(prevPath)) {
    try {
      const prev = JSON.parse(fs.readFileSync(prevPath, 'utf8'));
      if (typeof prev.minSupportedVersionCode === 'number') {
        previousMin = prev.minSupportedVersionCode;
      }
    } catch {
      // Ignore malformed prior manifest
    }
  }

  const notes = extractLatestChangelogNotes(changelogText, version);
  const manifest = buildLatestManifest({
    version,
    apkUrl,
    notes,
    previousMinSupportedVersionCode: previousMin,
    isBreaking,
  });

  fs.writeFileSync(outputPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  console.log(`Generated ${outputPath} for ${version} (${manifest.versionCode})`);
}
