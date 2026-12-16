import { calculateAndroidVersionCode, parseSemanticVersion } from '../version';

describe('parseSemanticVersion', () => {
  it('parses standard major.minor.patch versions', () => {
    expect(parseSemanticVersion('1.0.0')).toEqual({ major: 1, minor: 0, patch: 0 });
    expect(parseSemanticVersion('2.14.9')).toEqual({ major: 2, minor: 14, patch: 9 });
  });

  it('strips prerelease and build metadata before parsing', () => {
    expect(parseSemanticVersion('1.2.3-beta.1+build.42')).toEqual({
      major: 1,
      minor: 2,
      patch: 3,
    });
  });

  it('throws on invalid semantic versions', () => {
    expect(() => parseSemanticVersion('1.2')).toThrow('Invalid semantic version');
    expect(() => parseSemanticVersion('v1.2.3')).toThrow('Invalid semantic version');
  });

  it('throws when minor or patch is >= 100', () => {
    expect(() => parseSemanticVersion('1.100.0')).toThrow('exceeds Android versionCode capacity');
    expect(() => parseSemanticVersion('1.0.100')).toThrow('exceeds Android versionCode capacity');
  });
});

describe('calculateAndroidVersionCode', () => {
  it('computes major*10000 + minor*100 + patch', () => {
    expect(calculateAndroidVersionCode('1.0.0')).toBe(10000);
    expect(calculateAndroidVersionCode('1.0.1')).toBe(10001);
    expect(calculateAndroidVersionCode('1.1.0')).toBe(10100);
    expect(calculateAndroidVersionCode('2.0.0')).toBe(20000);
    expect(calculateAndroidVersionCode('3.12.45')).toBe(31245);
  });
});
