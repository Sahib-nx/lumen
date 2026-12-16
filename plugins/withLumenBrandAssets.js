const { AndroidConfig, withAndroidColors } = require('expo/config-plugins');

const LUMEN_ANDROID_COLORS = {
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
};

/**
 * Injects official Lumen brand palette colors into android/app/src/main/res/values/colors.xml
 * during Expo Continuous Native Generation (prebuild).
 */
function withLumenBrandAssets(config) {
  return withAndroidColors(config, (modConfig) => {
    let colors = modConfig.modResults;
    for (const [name, value] of Object.entries(LUMEN_ANDROID_COLORS)) {
      colors = AndroidConfig.Colors.assignColorValue(colors, { name, value });
    }
    modConfig.modResults = colors;
    return modConfig;
  });
}

module.exports = withLumenBrandAssets;
