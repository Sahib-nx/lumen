import { memo, useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { Card, Skeleton } from '@/components';
import { formatCurrencyAmount } from '@/lib/utils/date';
import { useTheme } from '@/theme';
import type { Budget, Category, CurrencyMeta } from '@/types/finance';

export interface TopCategoriesCardProps {
  byCategory: Record<string, number>;
  categories: Category[];
  budgets?: readonly Budget[];
  currency: CurrencyMeta;
  loading?: boolean;
}

function TopCategoriesCardComponent({
  byCategory,
  categories,
  budgets = [],
  currency,
  loading = false,
}: TopCategoriesCardProps) {
  const { theme } = useTheme();

  const topThree = useMemo(() => {
    const entries = Object.entries(byCategory)
      .filter(([, value]) => value > 0)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3);
    const maxVal = entries[0]?.[1] ?? 1;
    return entries.map(([catId, amount]) => {
      const cat = categories.find((c) => c.id === catId);
      const catBudget = budgets.find((b) => b.categoryId === catId);
      const isOver = Boolean(catBudget && catBudget.limit > 0 && amount > catBudget.limit);
      return {
        id: catId,
        name: cat?.name ?? catId,
        emoji: cat?.emoji ?? '✨',
        amount,
        ratio: Math.max(0.08, amount / maxVal),
        isOver,
      };
    });
  }, [budgets, byCategory, categories]);

  return (
    <Card>
      <Text
        style={[
          styles.title,
          { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiBold },
        ]}
      >
        Top Categories
      </Text>

      {loading ? (
        <View style={styles.list}>
          {[0, 1, 2].map((idx) => (
            <Skeleton key={idx} borderRadius={10} height={42} />
          ))}
        </View>
      ) : topThree.length === 0 ? (
        <Text
          style={[
            styles.empty,
            { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular },
          ]}
        >
          Log an expense to see your largest categories here.
        </Text>
      ) : (
        <View style={styles.list}>
          {topThree.map((item) => (
            <View key={item.id} style={styles.row}>
              <View style={[styles.iconTile, { backgroundColor: theme.colors.surfaceSecondary }]}>
                <Text style={styles.emoji}>{item.emoji}</Text>
              </View>
              <View style={styles.barCol}>
                <View style={styles.labelRow}>
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.catName,
                      { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiSemiBold },
                    ]}
                  >
                    {item.name}
                  </Text>
                  <Text
                    style={[
                      styles.amount,
                      {
                        color: item.isOver ? theme.colors.coral : theme.colors.textPrimary,
                        fontFamily: theme.fontFamilies.uiBold,
                      },
                    ]}
                  >
                    {formatCurrencyAmount(item.amount, currency.symbol, currency.minorMultiplier)}
                  </Text>
                </View>
                <View style={[styles.track, { backgroundColor: theme.colors.surfaceSecondary }]}>
                  <View
                    style={[
                      styles.fill,
                      {
                        width: `${Math.round(item.ratio * 100)}%`,
                        backgroundColor: item.isOver ? theme.colors.coral : theme.colors.primary,
                      },
                    ]}
                  />
                </View>
              </View>
            </View>
          ))}
        </View>
      )}
    </Card>
  );
}

export const TopCategoriesCard = memo(TopCategoriesCardComponent);

const styles = StyleSheet.create({
  title: { fontSize: 16, marginBottom: 14 },
  empty: { fontSize: 14, lineHeight: 20 },
  list: { gap: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  iconTile: { width: 40, height: 40, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  emoji: { fontSize: 18 },
  barCol: { flex: 1, gap: 6 },
  labelRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  catName: { fontSize: 14, flex: 1 },
  amount: { fontSize: 14, fontVariant: ['tabular-nums'] },
  track: { height: 6, borderRadius: 999, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 999 },
});
