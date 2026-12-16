import { useMemo, useState } from 'react';
import { useFont } from '@shopify/react-native-skia';
import { Sparkles } from 'lucide-react-native';
import { StyleSheet, Text, View } from 'react-native';
import { Bar, CartesianChart } from 'victory-native';

import { Card } from '@/components';
import { computeFutureYouProjection } from '@/features/insights/futureAndMoodAnalytics';
import { FutureSliderRow } from '@/features/insights/FutureSliderRow';
import { formatCurrencyAmount } from '@/lib/utils/date';
import { useTheme } from '@/theme';
import type { CurrencyMeta } from '@/types/finance';

const MANROPE_FONT = require('@expo-google-fonts/manrope/500Medium/Manrope_500Medium.ttf') as number;

export interface FutureYouCardProps {
  discretionarySpendMinor: number;
  currency: CurrencyMeta;
}

export function FutureYouCard({ discretionarySpendMinor, currency }: FutureYouCardProps) {
  const { theme } = useTheme();
  const axisFont = useFont(MANROPE_FONT, 11);
  const [trimPercent, setTrimPercent] = useState(15);
  const [extraMajor, setExtraMajor] = useState(2000);

  const extraMaxMajor = 15000;
  const projection = useMemo(
    () =>
      computeFutureYouProjection({
        discretionarySpendMinor,
        trimPercent,
        extraMonthlySaveMinor: extraMajor * currency.minorMultiplier,
        currency,
      }),
    [currency, discretionarySpendMinor, extraMajor, trimPercent]
  );

  const chartData = useMemo(
    () =>
      projection.horizons.map((h) => ({
        label: h.label,
        savedMajor: h.projectedSavedMajor,
      })),
    [projection.horizons]
  );

  const fmt = (minor: number) =>
    formatCurrencyAmount(minor, currency.symbol, currency.minorMultiplier);

  return (
    <Card>
      <Text
        style={[
          styles.title,
          { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiBold },
        ]}
      >
        Future You Simulator
      </Text>
      <Text
        style={[
          styles.subtitle,
          { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular },
        ]}
      >
        Test how cutting impulse categories + steady saving compounds over a year.
      </Text>

      <FutureSliderRow
        label="Trim food & discretionary"
        onScrubRatio={(r) => setTrimPercent(Math.round((r * 50) / 5) * 5)}
        onStep={(d) => setTrimPercent((v) => Math.max(0, Math.min(50, v + d * 5)))}
        ratio={trimPercent / 50}
        valueLabel={`${trimPercent}%`}
      />

      <FutureSliderRow
        label="Extra monthly saving"
        onScrubRatio={(r) => setExtraMajor(Math.round((r * extraMaxMajor) / 500) * 500)}
        onStep={(d) => setExtraMajor((v) => Math.max(0, Math.min(extraMaxMajor, v + d * 500)))}
        ratio={extraMajor / extraMaxMajor}
        valueLabel={fmt(extraMajor * currency.minorMultiplier)}
      />

      <View style={styles.chartBox}>
        <CartesianChart
          data={chartData}
          domainPadding={{ top: 20, left: 36, right: 36 }}
          frame={{ lineColor: theme.colors.divider, lineWidth: 1 }}
          xAxis={{
            font: axisFont,
            lineColor: theme.colors.divider,
            labelColor: theme.colors.textSecondary,
          }}
          xKey="label"
          yAxis={[
            {
              font: axisFont,
              tickCount: 3,
              lineColor: theme.colors.divider,
              labelColor: theme.colors.textSecondary,
              formatYLabel: (v) => `${currency.symbol}${Math.round(Number(v))}`,
            },
          ]}
          yKeys={['savedMajor']}
        >
          {({ points, chartBounds }) => (
            <Bar
              barWidth={36}
              chartBounds={chartBounds}
              color={theme.colors.primary}
              points={points.savedMajor}
              roundedCorners={{ topLeft: 8, topRight: 8 }}
            />
          )}
        </CartesianChart>
      </View>

      <View
        style={[
          styles.verdictBox,
          { backgroundColor: theme.colors.aiSurface, borderColor: theme.colors.aiBorder },
        ]}
      >
        <Sparkles color={theme.colors.aiText} size={15} strokeWidth={1.75} />
        <Text
          style={[
            styles.verdictText,
            { color: theme.colors.aiText, fontFamily: theme.fontFamilies.uiSemiBold },
          ]}
        >
          {projection.verdict}
        </Text>
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: 15, marginBottom: 4 },
  subtitle: { fontSize: 13, lineHeight: 19, marginBottom: 14 },
  chartBox: { height: 165, marginVertical: 8 },
  verdictBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    marginTop: 4,
  },
  verdictText: { flex: 1, fontSize: 13, lineHeight: 18 },
});
