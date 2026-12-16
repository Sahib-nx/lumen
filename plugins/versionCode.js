/**
 * Parses a semantic version string (for example "1.2.3" or "1.2.3-rc.1") into numeric components.
 */
function parseSemanticVersion(version) {
  const coreVersion = version.trim().split('-')[0]?.split('+')[0] ?? '';
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(coreVersion);
  if (!match) {
    throw new Error(`Invalid semantic version "${version}". Expected "major.minor.patch".`);
  }

  const major = Number(match[1]);
  const minor = Number(match[2]);
  const patch = Number(match[3]);

  if (minor >= 100 || patch >= 100) {
    throw new Error(
      `Semantic version "${version}" exceeds Android versionCode capacity (minor and patch must be < 100).`
    );
  }

  return { major, minor, patch };
}

/**
 * Calculates Android versionCode from a semantic version string:
 * major * 10000 + minor * 100 + patch.
 */
function calculateAndroidVersionCode(version) {
  const { major, minor, patch } = parseSemanticVersion(version);
  return major * 10000 + minor * 100 + patch;
}

module.exports = {
  parseSemanticVersion,
  calculateAndroidVersionCode,
};
