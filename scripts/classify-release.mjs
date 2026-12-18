import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

import classifier from './releaseClassifier.js';

const {
  didPackageDependenciesChange,
  didLockfileDependenciesChange,
  classifyReleaseStrategy,
} = classifier;

function gitExec(args) {
  return execFileSync('git', args, { encoding: 'utf8' }).trim();
}

function readJsonAtRef(ref, filePath) {
  try {
    const raw = gitExec(['show', `${ref}:${filePath}`]);
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

async function checkManifestBaseline(manifestUrl) {
  if (!manifestUrl) return false;
  try {
    const res = await fetch(manifestUrl, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return false;
    const json = await res.json();
    return Boolean(json && typeof json.version === 'string' && json.version.length > 0);
  } catch {
    return false;
  }
}

async function main() {
  const eventName = process.env.GITHUB_EVENT_NAME || 'push';
  const forcedMode = (process.env.FORCED_BUILD_MODE || 'auto').trim();
  const newReleasePublished = process.env.NEW_RELEASE_PUBLISHED === 'true';
  const releaseType = (process.env.RELEASE_TYPE || 'patch').trim();
  const releaseTag = (process.env.RELEASE_TAG || '').trim();
  const hasExpoOtaSecrets = Boolean(
    process.env.EXPO_TOKEN?.trim() && process.env.EXPO_PUBLIC_UPDATES_URL?.trim()
  );

  let prevTag = '';
  try {
    const tags = gitExec(['tag', '--sort=-v:refname'])
      .split(/\r?\n/)
      .map((t) => t.trim())
      .filter(Boolean);
    prevTag = tags.find((t) => t !== releaseTag) || '';
  } catch {
    prevTag = '';
  }

  let changedFiles = [];
  let dependenciesChanged = false;
  let lockfileDepsChanged = false;
  const targetRef = releaseTag || 'HEAD';

  if (prevTag) {
    try {
      const diffOut = gitExec(['diff', '--name-only', prevTag, targetRef]);
      changedFiles = diffOut.split(/\r?\n/).filter(Boolean);
      dependenciesChanged = didPackageDependenciesChange(
        readJsonAtRef(prevTag, 'package.json'),
        readJsonAtRef(targetRef, 'package.json')
      );
      lockfileDepsChanged = didLockfileDependenciesChange(
        readJsonAtRef(prevTag, 'package-lock.json'),
        readJsonAtRef(targetRef, 'package-lock.json')
      );
    } catch {
      dependenciesChanged = true;
      lockfileDepsChanged = true;
    }
  }

  const repo = process.env.GITHUB_REPOSITORY || 'Sahib-nx/lumen';
  const isPrivate = process.env.REPO_PRIVATE === 'true';
  const hasMirrorToken = Boolean(process.env.RELEASES_REPO_TOKEN?.trim());
  const owner = repo.split('/')[0] || 'Sahib-nx';
  const targetRepo = isPrivate || hasMirrorToken ? `${owner}/lumen-releases` : repo;
  const manifestUrl =
    process.env.EXPO_PUBLIC_LATEST_MANIFEST_URL?.trim() ||
    `https://github.com/${targetRepo}/releases/latest/download/latest.json`;

  const hasActiveManifestBaseline = await checkManifestBaseline(manifestUrl);

  const result = classifyReleaseStrategy({
    eventName,
    forcedMode,
    newReleasePublished,
    releaseType,
    hasPreviousTag: Boolean(prevTag),
    hasActiveManifestBaseline,
    hasExpoOtaSecrets,
    changedFiles,
    dependenciesChanged,
    lockfileDepsChanged,
  });

  console.log(`Strategy decision: buildMode=${result.buildMode}`);
  console.log(`Reason: ${result.reason}`);
  if (result.nativeTriggers.length > 0) {
    console.log(`Native triggers: ${result.nativeTriggers.join(', ')}`);
  }

  const outputPath = process.env.GITHUB_OUTPUT;
  if (outputPath) {
    fs.appendFileSync(outputPath, `build_mode=${result.buildMode}\n`, 'utf8');
    fs.appendFileSync(outputPath, `strategy_reason=${result.reason.replace(/\r?\n/g, ' ')}\n`, 'utf8');
  }

  const summaryPath = process.env.GITHUB_STEP_SUMMARY;
  if (summaryPath) {
    const rows = [
      '### Release Strategy Decision',
      `- **Build Mode:** \`${result.buildMode}\``,
      `- **Reason:** ${result.reason}`,
      `- **Previous Tag:** \`${prevTag || 'none'}\``,
      `- **Changed Files Count:** ${changedFiles.length}`,
      `- **Dependencies Changed:** ${dependenciesChanged || lockfileDepsChanged}`,
      '',
    ];
    fs.appendFileSync(summaryPath, `${rows.join('\n')}\n`, 'utf8');
  }
}

main().catch((err) => {
  console.error('Failed to classify release strategy:', err);
  process.exit(1);
});
