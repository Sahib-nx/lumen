import { applyAndroidSigningConfig, applyGradleJvmArgs } from '../withAndroidSigning';

describe('applyAndroidSigningConfig', () => {
  const sampleGradle = `android {
    buildTypes {
        release {
            signingConfig signingConfigs.debug
        }
    }
}`;

  it('appends release signing configuration reading required environment variables', () => {
    const result = applyAndroidSigningConfig(sampleGradle);
    expect(result).toContain('System.getenv("KEYSTORE_PATH")');
    expect(result).toContain('System.getenv("KEYSTORE_PASSWORD")');
    expect(result).toContain('System.getenv("KEY_ALIAS")');
    expect(result).toContain('System.getenv("KEY_PASSWORD")');
    expect(result).toContain('signingConfig signingConfigs.release');
  });

  it('is idempotent when applied multiple times', () => {
    const once = applyAndroidSigningConfig(sampleGradle);
    const twice = applyAndroidSigningConfig(once);
    expect(twice).toBe(once);
  });
});

describe('applyGradleJvmArgs', () => {
  it('updates org.gradle.jvmargs with increased heap and metaspace', () => {
    const updated = applyGradleJvmArgs([
      { type: 'property', key: 'org.gradle.jvmargs', value: '-Xmx2048m -XX:MaxMetaspaceSize=512m' },
    ]);
    expect(updated).toEqual([
      { type: 'property', key: 'org.gradle.jvmargs', value: '-Xmx4096m -XX:MaxMetaspaceSize=1024m' },
    ]);
  });
});
