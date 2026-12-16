import { memo } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { formatCurrencyAmount } from '@/lib/utils/date';
import { useTheme } from '@/theme';
import type { CurrencyMeta } from '@/types/finance';

export interface DayStickyHeaderProps {
  label: string;
  totalExpenseMinor: number;
  totalIncomeMinor: number;
  currency: CurrencyMeta;
}

function DayStickyHeaderComponent({
  label,
  totalExpenseMinor,
  totalIncomeMinor,
  currency,
}: DayStickyHeaderProps) {
  const { theme } = useTheme();

  return (
    <View
      style={[
        styles.dayHeader,
        { backgroundColor: theme.colors.bg, borderBottomColor: theme.colors.glassBorder },
      ]}
    >
      <Text
        style={[
          styles.dayLabel,
          { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiSemiBold },
        ]}
      >
        {label}
      </Text>
      <View style={styles.dayTotals}>
        {totalIncomeMinor > 0 ? (
          <Text
            style={[
              styles.dayTotalText,
              { color: theme.colors.success, fontFamily: theme.fontFamilies.displayMedium },
            ]}
          >
            +{formatCurrencyAmount(totalIncomeMinor, currency.symbol, currency.minorMultiplier)}
          </Text>
        ) : null}
        {totalExpenseMinor > 0 ? (
          <Text
            style={[
              styles.dayTotalText,
              { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.displayMedium },
            ]}
          >
            -{formatCurrencyAmount(totalExpenseMinor, currency.symbol, currency.minorMultiplier)}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

export const DayStickyHeader = memo(DayStickyHeaderComponent);

const styles = StyleSheet.create({
  dayHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 8,
    paddingHorizontal: 4,
    borderBottomWidth: 1,
    marginBottom: 8,
  },
  dayLabel: { fontSize: 13, letterSpacing: 0.2 },
  dayTotals: { flexDirection: 'row', gap: 10 },
  dayTotalText: { fontSize: 13, fontVariant: ['tabular-nums'] },
});
