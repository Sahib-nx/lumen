// eslint-disable-next-line @typescript-eslint/no-require-imports
const { AndroidConfig, withAndroidColors } = require('expo/config-plugins');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const withLumenBrandAssets = require('../withLumenBrandAssets');

jest.mock('expo/config-plugins', () => ({
  AndroidConfig: {
    Colors: {
      assignColorValue: jest.fn((colors, { name, value }) => ({ ...colors, [name]: value })),
    },
  },
  withAndroidColors: jest.fn((config, cb) => cb({ ...config, modResults: {} })),
}));

describe('withLumenBrandAssets', () => {
  test('registers official Lumen hex palette in Android colors.xml modResults', () => {
    const result = withLumenBrandAssets({ name: 'Lumen' });
    expect(withAndroidColors).toHaveBeenCalledTimes(1);
    expect(AndroidConfig.Colors.assignColorValue).toHaveBeenCalled();
    expect(result.modResults).toMatchObject({
      lumen_pine_green: '#0F5C55',
      lumen_spark_yellow: '#FFD166',
      lumen_ink: '#14302E',
      lumen_coral: '#B93A34',
      lumen_light_bg: '#F3F6F5',
      lumen_muted_slate: '#5E706D',
      lumen_dark_bg: '#0F1F1E',
      lumen_dark_surface: '#172B29',
      lumen_dark_text: '#EAF2F0',
      lumen_teal_primary: '#6FC2B5',
      ic_launcher_background: '#0F5C55',
    });
  });
});
