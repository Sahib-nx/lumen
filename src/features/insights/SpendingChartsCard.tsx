import { useFont } from '@shopify/react-native-skia';
import { TrendingDown, TrendingUp } from 'lucide-react-native';
import { StyleSheet, Text, View } from 'react-native';
import { CartesianChart, Line } from 'victory-native';

import { Card } from '@/components';
import type {
  CategorySliceItem,
  DailySpendPoint,
  MonthComparisonStats,
} from '@/features/insights/analyticsTypes';
import { CategoryDonutCard } from '@/features/insights/CategoryDonutCard';
import { formatCurrencyAmount } from '@/lib/utils/date';
import { useTheme } from '@/theme';
import type { CurrencyMeta } from '@/types/finance';

const MANROPE_FONT = require('@expo-google-fonts/manrope/500Medium/Manrope_500Medium.ttf') as number;

export interface SpendingChartsCardProps {
  slices: CategorySliceItem[];
  dailySeries: DailySpendPoint[];
  comparison: MonthComparisonStats;
  currency: CurrencyMeta;
}

export function SpendingChartsCard({
  slices,
  dailySeries,
  comparison,
  currency,
}: SpendingChartsCardProps) {
  const { theme } = useTheme();
  const axisFont = useFont(MANROPE_FONT, 11);

  const fmt = (minor: number) =>
    formatCurrencyAmount(minor, currency.symbol, currency.minorMultiplier);

  const hasSpending = slices.length > 0 && comparison.currentSpentMinor > 0;
  const deltaPositive = comparison.deltaMinor > 0;

  return (
    <View style={styles.stack}>
      <Card>
        <View style={styles.compareRow}>
          <View>
            <Text
              style={[
                styles.overline,
                { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiMedium },
              ]}
            >
              TOTAL SPENT THIS MONTH
            </Text>
            <Text
              style={[
                styles.heroAmount,
                { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.displayBold },
              ]}
            >
              {fmt(comparison.currentSpentMinor)}
            </Text>
          </View>

          <View
            style={[
              styles.deltaBadge,
              { backgroundColor: theme.colors.surfaceSecondary, borderColor: theme.colors.border },
            ]}
          >
            {deltaPositive ? (
              <TrendingUp color={theme.colors.textSecondary} size={14} strokeWidth={1.75} />
            ) : (
              <TrendingDown color={theme.colors.primary} size={14} strokeWidth={1.75} />
            )}
            <Text
              style={[
                styles.deltaText,
                {
                  color: deltaPositive ? theme.colors.textPrimary : theme.colors.primary,
                  fontFamily: theme.fontFamilies.uiSemiBold,
                },
              ]}
            >
              {comparison.deltaPercent === null
                ? `Prev ${fmt(comparison.previousSpentMinor)}`
                : `${comparison.deltaPercent > 0 ? '+' : ''}${comparison.deltaPercent}% vs last mo`}
            </Text>
          </View>
        </View>
      </Card>

      <CategoryDonutCard hasSpending={hasSpending} slices={slices} />

      <Card>
        <Text
          style={[
            styles.cardTitle,
            { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiBold },
          ]}
        >
          Daily Spend Trend
        </Text>

        {!hasSpending || dailySeries.length === 0 ? (
          <View style={styles.emptyBox}>
            <TrendingUp color={theme.colors.textSecondary} size={22} strokeWidth={1.75} />
            <Text
              style={[
                styles.emptyText,
                { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular },
              ]}
            >
              Your day-by-day spending curve appears once transactions are logged.
            </Text>
          </View>
        ) : (
          <View style={styles.lineChartBox}>
            <CartesianChart
              data={dailySeries}
              domainPadding={{ top: 18, bottom: 8, left: 6, right: 6 }}
              frame={{ lineColor: theme.colors.divider, lineWidth: 1 }}
              xAxis={{
                font: axisFont,
                tickCount: 5,
                lineColor: theme.colors.divider,
                labelColor: theme.colors.textSecondary,
                formatXLabel: (day) => `D${Math.round(Number(day))}`,
              }}
              xKey="day"
              yAxis={[
                {
                  font: axisFont,
                  tickCount: 4,
                  lineColor: theme.colors.divider,
                  labelColor: theme.colors.textSecondary,
                  formatYLabel: (val) => `${currency.symbol}${Math.round(Number(val))}`,
                },
              ]}
              yKeys={['amountMajor']}
            >
              {({ points }) => (
                <Line
                  color={theme.colors.primary}
                  curveType="monotoneX"
                  points={points.amountMajor}
                  strokeWidth={2.5}
                />
              )}
            </CartesianChart>
          </View>
        )}
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: 12 },
  compareRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' },
  overline: { fontSize: 11, letterSpacing: 0.7, marginBottom: 4 },
  heroAmount: { fontSize: 28, fontVariant: ['tabular-nums'], letterSpacing: -0.4 },
  deltaBadge: { flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 6 },
  deltaText: { fontSize: 12, fontVariant: ['tabular-nums'] },
  cardTitle: { fontSize: 15, marginBottom: 12 },
  lineChartBox: { height: 184 },
  emptyBox: { alignItems: 'center', justifyContent: 'center', paddingVertical: 20, gap: 8 },
  emptyText: { fontSize: 13, textAlign: 'center', lineHeight: 19 },
});
