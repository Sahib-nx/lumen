// eslint-disable-next-line @typescript-eslint/no-require-imports
const { execFileSync } = require('node:child_process');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const fs = require('node:fs');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const os = require('node:os');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const path = require('node:path');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { buildLatestManifest, extractLatestChangelogNotes } = require('../latestManifest.js');

describe('generate-latest-json helper', () => {
  const sampleChangelog = [
    '# Changelog',
    '',
    '## [1.4.0](https://example.com) (2026-12-16)',
    '',
    '### Features',
    '* In-app updater bottom sheet',
    '* Weekly AI briefing',
    '',
    '## [1.3.0](https://example.com) (2026-12-15)',
    '* Older release',
  ].join('\n');

  it('extracts notes strictly for the target version section', () => {
    const notes = extractLatestChangelogNotes(sampleChangelog, '1.4.0');
    expect(notes).toContain('In-app updater bottom sheet');
    expect(notes).not.toContain('Older release');
  });

  it('keeps minSupportedVersionCode unchanged on non-breaking releases', () => {
    const manifest = buildLatestManifest({
      version: '1.4.0',
      apkUrl: 'https://github.com/Sahib-nx/lumen-releases/releases/download/v1.4.0/lumen-v1.4.0.apk',
      notes: '### Features\n* Smooth updates',
      previousMinSupportedVersionCode: 10000,
      isBreaking: false,
    });
    expect(manifest.versionCode).toBe(10400);
    expect(manifest.minSupportedVersionCode).toBe(10000);
  });

  it('raises minSupportedVersionCode when breaking change is flagged', () => {
    const manifest = buildLatestManifest({
      version: '2.0.0',
      apkUrl: 'https://github.com/Sahib-nx/lumen-releases/releases/download/v2.0.0/lumen-v2.0.0.apk',
      notes: '### BREAKING CHANGES\n* Required schema migration',
      previousMinSupportedVersionCode: 10000,
      isBreaking: true,
    });
    expect(manifest.versionCode).toBe(20000);
    expect(manifest.minSupportedVersionCode).toBe(20000);
  });

  it('runs generate-latest-json.mjs cleanly as an ES module CLI script', () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lumen-latest-'));
    const outputFile = path.join(tempDir, 'latest.json');
    try {
      execFileSync(
        process.execPath,
        [
          path.resolve(process.cwd(), 'scripts/generate-latest-json.mjs'),
          '--version',
          '1.5.2',
          '--apk-url',
          'https://example.com/lumen-v1.5.2.apk',
          '--output',
          outputFile,
        ],
        { encoding: 'utf8' }
      );
      const written = JSON.parse(fs.readFileSync(outputFile, 'utf8'));
      expect(written.version).toBe('1.5.2');
      expect(written.versionCode).toBe(10502);
      expect(written.minSupportedVersionCode).toBe(10000);
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
