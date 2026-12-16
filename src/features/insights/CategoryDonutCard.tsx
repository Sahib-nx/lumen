import { PieChart } from 'lucide-react-native';
import { StyleSheet, Text, View } from 'react-native';
import { Pie, PolarChart } from 'victory-native';

import { Card } from '@/components';
import type { CategorySliceItem } from '@/features/insights/analyticsTypes';
import { useTheme } from '@/theme';

export function CategoryDonutCard({
  slices,
  hasSpending,
}: {
  slices: CategorySliceItem[];
  hasSpending: boolean;
}) {
  const { theme } = useTheme();

  return (
    <Card>
      <Text
        style={[
          styles.cardTitle,
          { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiBold },
        ]}
      >
        Category Breakdown
      </Text>

      {!hasSpending ? (
        <View style={styles.emptyBox}>
          <PieChart color={theme.colors.textSecondary} size={22} strokeWidth={1.75} />
          <Text
            style={[
              styles.emptyText,
              { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular },
            ]}
          >
            Log an expense to see how your spending splits across categories.
          </Text>
        </View>
      ) : (
        <View style={styles.donutLayout}>
          <View style={styles.donutBox}>
            <PolarChart
              colorKey="color"
              data={slices.slice(0, 6)}
              labelKey="label"
              valueKey="amountMinor"
            >
              <Pie.Chart innerRadius="62%">{() => <Pie.Slice />}</Pie.Chart>
            </PolarChart>
          </View>

          <View style={styles.legendList}>
            {slices.slice(0, 5).map((slice) => (
              <View key={slice.categoryId} style={styles.legendRow}>
                <View style={styles.legendLeft}>
                  <View style={[styles.swatch, { backgroundColor: slice.color }]} />
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.legendLabel,
                      { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiMedium },
                    ]}
                  >
                    {slice.emoji} {slice.label}
                  </Text>
                </View>
                <Text
                  style={[
                    styles.legendValue,
                    { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiSemiBold },
                  ]}
                >
                  {slice.sharePercent}%
                </Text>
              </View>
            ))}
          </View>
        </View>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  cardTitle: { fontSize: 15, marginBottom: 12 },
  donutLayout: { flexDirection: 'row', alignItems: 'center', gap: 16 },
  donutBox: { width: 150, height: 150 },
  legendList: { flex: 1, gap: 8 },
  legendRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  legendLeft: { flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 },
  swatch: { width: 8, height: 8, borderRadius: 4 },
  legendLabel: { fontSize: 13, flexShrink: 1 },
  legendValue: { fontSize: 13, fontVariant: ['tabular-nums'] },
  emptyBox: { alignItems: 'center', justifyContent: 'center', paddingVertical: 20, gap: 8 },
  emptyText: { fontSize: 13, textAlign: 'center', lineHeight: 19 },
});
