const fs = require('node:fs');
const { calculateAndroidVersionCode } = require('../plugins/versionCode');

const DEFAULT_MIN_SUPPORTED_VERSION_CODE = 10000;

/**
 * Extracts clean bullet notes for the top release section in CHANGELOG.md.
 */
function extractLatestChangelogNotes(changelogText, targetVersion) {
  if (!changelogText || !changelogText.trim()) {
    return 'Bug fixes and performance improvements.';
  }

  const lines = changelogText.split(/\r?\n/);
  const escapedVersion = targetVersion.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const startRegex = new RegExp(`^#+\\s+\\[?v?${escapedVersion}\\]?`);
  const nextHeadingRegex = /^#{1,2}\s+\[?v?\d+\.\d+\.\d+/;

  let capturing = false;
  const collected = [];

  for (const line of lines) {
    if (!capturing) {
      if (startRegex.test(line)) {
        capturing = true;
      }
      continue;
    }
    if (nextHeadingRegex.test(line)) {
      break;
    }
    const trimmed = line.trim();
    if (trimmed.length > 0 && !trimmed.startsWith('<!--')) {
      collected.push(trimmed);
    }
  }

  const joined = collected.join('\n').trim();
  if (!joined) {
    return 'Bug fixes and performance improvements.';
  }
  return joined.length > 1200 ? `${joined.slice(0, 1197)}...` : joined;
}

function buildLatestManifest({
  version,
  apkUrl,
  notes,
  previousMinSupportedVersionCode = DEFAULT_MIN_SUPPORTED_VERSION_CODE,
  isBreaking = false,
}) {
  const versionCode = calculateAndroidVersionCode(version);
  const breakingDetected =
    Boolean(isBreaking) ||
    /BREAKING CHANGE/i.test(notes) ||
    /\bfeat!:/i.test(notes);

  const minSupportedVersionCode = breakingDetected
    ? versionCode
    : Math.min(versionCode, Math.max(DEFAULT_MIN_SUPPORTED_VERSION_CODE, previousMinSupportedVersionCode));

  return {
    version,
    versionCode,
    minSupportedVersionCode,
    apkUrl,
    notes: notes && notes.trim().length > 0 ? notes.trim() : 'Bug fixes and improvements.',
  };
}

function parseCliArgs(argv) {
  const result = {};
  for (let i = 0; i < argv.length; i += 1) {
    const key = argv[i];
    const value = argv[i + 1];
    if (key && key.startsWith('--') && value !== undefined) {
      result[key.slice(2)] = value;
      i += 1;
    }
  }
  return result;
}

if (require.main === module) {
  const args = parseCliArgs(process.argv.slice(2));
  const version = args.version || require('../package.json').version;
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

module.exports = {
  DEFAULT_MIN_SUPPORTED_VERSION_CODE,
  buildLatestManifest,
  extractLatestChangelogNotes,
};
