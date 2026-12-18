import type { ConfigPlugin, Properties } from '@expo/config-plugins';

export declare function applyAndroidSigningConfig(buildGradleContents: string): string;
export declare function applyGradleJvmArgs(
  properties: Properties.PropertiesItem[]
): Properties.PropertiesItem[];
export declare function applyGradlePerformanceProps(
  properties: Properties.PropertiesItem[]
): Properties.PropertiesItem[];
export declare const withAndroidSigning: ConfigPlugin;
export default withAndroidSigning;
