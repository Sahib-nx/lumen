import { StyleSheet, Text, View } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';

import { useTheme } from '@/theme';

const L_PATH_108 =
  'M39.0,31.5 L43.5,31.5 A3.5,3.5 0 0 1 47.0,35.0 L47.0,60.5 A4.5,4.5 0 0 0 51.5,65.0 L69.0,65.0 A3.5,3.5 0 0 1 72.5,68.5 L72.5,73.0 A3.5,3.5 0 0 1 69.0,76.5 L45.5,76.5 A10.0,10.0 0 0 1 35.5,66.5 L35.5,35.0 A3.5,3.5 0 0 1 39.0,31.5 Z';
const SPARK_PATH_108 =
  'M62.5,34.5 Q64.1,41.9 71.5,43.5 Q64.1,45.1 62.5,52.5 Q60.9,45.1 53.5,43.5 Q60.9,41.9 62.5,34.5 Z';

const L_PATH_32 =
  'M4.5,3.5 L8.0,3.5 A2.2,2.2 0 0 1 10.2,5.7 L10.2,18.8 A2.8,2.8 0 0 0 13.0,21.6 L24.8,21.6 A2.2,2.2 0 0 1 27.0,23.8 L27.0,26.8 A2.2,2.2 0 0 1 24.8,29.0 L10.0,29.0 A6.5,6.5 0 0 1 3.5,22.5 L3.5,5.7 A2.2,2.2 0 0 1 5.7,3.5 Z';
const SPARK_PATH_32 =
  'M21.0,4.5 Q22.0,9.5 26.8,10.5 Q22.0,11.5 21.0,16.5 Q20.0,11.5 15.2,10.5 Q20.0,9.5 21.0,4.5 Z';

export type BrandVariant = 'auto' | 'light' | 'dark' | 'monochrome';

export interface LumenMarkProps {
  size?: number;
  withTile?: boolean;
  variant?: BrandVariant;
}

export function LumenMark({ size = 40, withTile = true, variant = 'auto' }: LumenMarkProps) {
  const { theme } = useTheme();
  const isDark = variant === 'dark' || (variant === 'auto' && theme.isDark);
  const isMono = variant === 'monochrome';

  const tileColor = isMono
    ? 'transparent'
    : isDark
      ? '#0F1F1E'
      : '#0F5C55';

  const lFill = isMono
    ? theme.colors.textPrimary
    : withTile
      ? isDark
        ? '#6FC2B5'
        : '#F3F6F5'
      : isDark
        ? '#6FC2B5'
        : '#0F5C55';

  const sparkFill = isMono ? theme.colors.textPrimary : '#FFD166';
  const scale = withTile ? 1.24 : 1.0;

  return (
    <Svg height={size} viewBox="0 0 108 108" width={size}>
      {withTile && !isMono ? (
        <Rect fill={tileColor} height={108} rx={26} width={108} x={0} y={0} />
      ) : null}
      <Path
        d={L_PATH_108}
        fill={lFill}
        origin="54, 54"
        scale={scale}
      />
      <Path
        d={SPARK_PATH_108}
        fill={sparkFill}
        origin="54, 54"
        scale={scale}
      />
    </Svg>
  );
}

export interface LumenHorizontalLogoProps {
  markSize?: number;
  wordSize?: number;
  variant?: BrandVariant;
}

export function LumenHorizontalLogo({
  markSize = 28,
  wordSize = 22,
  variant = 'auto',
}: LumenHorizontalLogoProps) {
  const { theme } = useTheme();
  const isDark = variant === 'dark' || (variant === 'auto' && theme.isDark);
  const isMono = variant === 'monochrome';

  const lFill = isMono ? theme.colors.textPrimary : isDark ? '#6FC2B5' : '#0F5C55';
  const sparkFill = isMono ? theme.colors.textPrimary : '#FFD166';
  const wordColor = isMono ? theme.colors.textPrimary : isDark ? '#EAF2F0' : '#14302E';

  return (
    <View style={styles.row}>
      <Svg height={markSize} viewBox="0 0 32 32" width={markSize}>
        <Path d={L_PATH_32} fill={lFill} />
        <Path d={SPARK_PATH_32} fill={sparkFill} />
      </Svg>
      <Text
        style={[
          styles.wordmark,
          {
            color: wordColor,
            fontSize: wordSize,
            fontFamily: theme.fontFamilies.uiBold,
          },
        ]}
      >
        Lumen
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },
  wordmark: {
    letterSpacing: -0.6,
  },
});
