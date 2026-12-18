const { withAppBuildGradle, withGradleProperties } = require('@expo/config-plugins');

const SIGNING_MARKER_START = '// BEGIN Lumen Release Signing';
const SIGNING_MARKER_END = '// END Lumen Release Signing';
const GRADLE_JVM_ARGS = '-Xmx4096m -XX:MaxMetaspaceSize=1024m';

const SIGNING_GRADLE_SNIPPET = `
${SIGNING_MARKER_START}
android {
    signingConfigs {
        release {
            def keystorePath = System.getenv("KEYSTORE_PATH")
            if (keystorePath) {
                def resolvedPath = java.nio.file.Paths.get(keystorePath)
                def keystoreFile = resolvedPath.isAbsolute()
                    ? resolvedPath.toFile()
                    : rootProject.file("..").toPath().resolve(resolvedPath).toFile()
                storeFile keystoreFile
                storePassword System.getenv("KEYSTORE_PASSWORD")
                keyAlias System.getenv("KEY_ALIAS")
                keyPassword System.getenv("KEY_PASSWORD")
            }
        }
    }
    buildTypes {
        release {
            def keystorePath = System.getenv("KEYSTORE_PATH")
            if (keystorePath) {
                if (!System.getenv("KEYSTORE_PASSWORD") || !System.getenv("KEY_ALIAS") || !System.getenv("KEY_PASSWORD")) {
                    throw new GradleException("Release signing requires KEYSTORE_PATH, KEYSTORE_PASSWORD, KEY_ALIAS, and KEY_PASSWORD.")
                }
                signingConfig signingConfigs.release
            }
        }
    }
}
${SIGNING_MARKER_END}
`;

/**
 * Injects idempotent Android release signing configuration into app/build.gradle
 * using KEYSTORE_PATH, KEYSTORE_PASSWORD, KEY_ALIAS, and KEY_PASSWORD.
 */
function applyAndroidSigningConfig(buildGradleContents) {
  if (buildGradleContents.includes(SIGNING_MARKER_START)) {
    return buildGradleContents;
  }
  return `${buildGradleContents.trimEnd()}\n${SIGNING_GRADLE_SNIPPET}`;
}

function upsertGradleProperty(properties, key, value) {
  const existing = properties.find((item) => item.type === 'property' && item.key === key);
  if (existing && existing.type === 'property') {
    existing.value = value;
    return properties;
  }
  return [...properties, { type: 'property', key, value }];
}

/**
 * Updates org.gradle.jvmargs in gradle.properties so R8 release builds have enough Metaspace.
 */
function applyGradleJvmArgs(properties) {
  return upsertGradleProperty(properties, 'org.gradle.jvmargs', GRADLE_JVM_ARGS);
}

/**
 * Enables Gradle local build caching and parallel execution for faster CI & local rebuilds.
 */
function applyGradlePerformanceProps(properties) {
  let next = upsertGradleProperty(properties, 'org.gradle.caching', 'true');
  next = upsertGradleProperty(next, 'org.gradle.parallel', 'true');
  return next;
}

/**
 * Expo config plugin that wires Android release signing to environment variables
 * and configures sufficient Gradle JVM heap/metaspace for R8 release builds.
 */
const withAndroidSigning = (config) => {
  const withSigningGradle = withAppBuildGradle(config, (modConfig) => {
    if (modConfig.modResults.language !== 'groovy') {
      throw new Error(
        `withAndroidSigning expects Groovy app/build.gradle, received "${modConfig.modResults.language}".`
      );
    }

    modConfig.modResults.contents = applyAndroidSigningConfig(modConfig.modResults.contents);
    return modConfig;
  });

  return withGradleProperties(withSigningGradle, (modConfig) => {
    modConfig.modResults = applyGradleJvmArgs(modConfig.modResults);
    modConfig.modResults = applyGradlePerformanceProps(modConfig.modResults);
    return modConfig;
  });
};

module.exports = withAndroidSigning;
module.exports.applyAndroidSigningConfig = applyAndroidSigningConfig;
module.exports.applyGradleJvmArgs = applyGradleJvmArgs;
module.exports.applyGradlePerformanceProps = applyGradlePerformanceProps;
module.exports.withAndroidSigning = withAndroidSigning;
