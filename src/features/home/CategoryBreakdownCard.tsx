import { StyleSheet, Text, View } from 'react-native';

import { Card, Skeleton } from '@/components';
import { formatCurrencyAmount } from '@/lib/utils/date';
import { useTheme } from '@/theme';

export interface CategoryBreakdownEntry {
  id: string;
  name: string;
  emoji: string;
  amount: number;
  sharePct: number;
  overCat: boolean;
}

export interface CategoryBreakdownCardProps {
  loading: boolean;
  items: CategoryBreakdownEntry[];
  currencySymbol: string;
  minorMultiplier: number;
}

export function CategoryBreakdownCard({
  loading,
  items,
  currencySymbol,
  minorMultiplier,
}: CategoryBreakdownCardProps) {
  const { theme } = useTheme();

  return (
    <Card>
      <Text style={[styles.heading, { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiBold }]}>
        Category Breakdown
      </Text>
      {loading ? (
        <View style={styles.skeletonStack}>
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} borderRadius={8} height={38} />
          ))}
        </View>
      ) : items.length === 0 ? (
        <Text style={[styles.empty, { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular }]}>
          Category percentages and budget status will appear as soon as you log expenses.
        </Text>
      ) : (
        <View style={styles.catList}>
          {items.map((cat) => (
            <View key={cat.id} style={styles.catRow}>
              <View style={[styles.emojiBox, { backgroundColor: theme.colors.surfaceSecondary }]}>
                <Text style={styles.emoji}>{cat.emoji}</Text>
              </View>
              <View style={styles.catMeta}>
                <View style={styles.catTop}>
                  <Text numberOfLines={1} style={[styles.catName, { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiSemiBold }]}>
                    {cat.name}
                  </Text>
                  <Text style={[styles.catAmt, { color: cat.overCat ? theme.colors.coral : theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiBold }]}>
                    {formatCurrencyAmount(cat.amount, currencySymbol, minorMultiplier)} · {cat.sharePct}%
                  </Text>
                </View>
                <View style={[styles.track, { backgroundColor: theme.colors.surfaceSecondary }]}>
                  <View
                    style={[
                      styles.fill,
                      {
                        width: `${Math.max(4, cat.sharePct)}%`,
                        backgroundColor: cat.overCat ? theme.colors.coral : theme.colors.primary,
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

const styles = StyleSheet.create({
  heading: { fontSize: 16, marginBottom: 12 },
  skeletonStack: { gap: 10 },
  empty: { fontSize: 14, lineHeight: 20 },
  catList: { gap: 14 },
  catRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  emojiBox: { width: 38, height: 38, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  emoji: { fontSize: 18 },
  catMeta: { flex: 1, gap: 5 },
  catTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  catName: { fontSize: 14, flex: 1 },
  catAmt: { fontSize: 13, fontVariant: ['tabular-nums'] },
  track: { height: 6, borderRadius: 999, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 999 },
});
