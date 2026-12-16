import { StyleSheet, Text, View } from 'react-native';
import { AlertTriangle } from 'lucide-react-native';

import { AnimatedNumber, Skeleton } from '@/components';
import { formatCurrencyAmount, fromMinorUnits } from '@/lib/utils/date';
import { useTheme } from '@/theme';
import type { CurrencyMeta } from '@/types/finance';

export interface HomeHeroCardProps {
  loading: boolean;
  currency: CurrencyMeta;
  safeDailyMajor: number;
  daysLeft: number;
  spentMinor: number;
  incomeMinor: number;
  budgetMinor: number;
  progress: number;
  unpaidBillsMinor?: number;
  billsExceedRemaining?: boolean;
  shortfallMinor?: number;
}

export function HomeHeroCard({
  loading,
  currency,
  safeDailyMajor,
  daysLeft,
  spentMinor,
  incomeMinor,
  budgetMinor,
  progress,
  unpaidBillsMinor = 0,
  billsExceedRemaining = false,
  shortfallMinor = 0,
}: HomeHeroCardProps) {
  const { theme } = useTheme();
  const rawRemainingMinor = budgetMinor - spentMinor;
  const isOverBudget = budgetMinor > 0 && rawRemainingMinor < 0;
  const remainingMajor = Math.round(
    fromMinorUnits(Math.abs(rawRemainingMinor), currency.minorMultiplier)
  );
  const clampedRatio = Math.max(0, Math.min(1, progress));
  const fmt = (minor: number) =>
    formatCurrencyAmount(minor, currency.symbol, currency.minorMultiplier);

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: theme.colors.surface,
          borderColor: isOverBudget ? theme.colors.coral : theme.colors.border,
          borderRadius: theme.radius.card,
        },
        !theme.isDark ? theme.shadows.subtleCard : undefined,
      ]}
    >
      {loading ? (
        <View style={styles.skeletonCol}>
          <Skeleton borderRadius={8} height={14} width="42%" />
          <Skeleton borderRadius={12} height={46} width="62%" />
          <Skeleton borderRadius={8} height={8} width="100%" />
          <Skeleton borderRadius={10} height={36} width="100%" />
        </View>
      ) : (
        <>
          <View style={styles.topRow}>
            <Text
              maxFontSizeMultiplier={2}
              style={[
                styles.eyebrow,
                {
                  color: isOverBudget && !theme.isDark ? theme.colors.coral : theme.colors.textSecondary,
                  fontFamily: theme.fontFamilies.uiSemiBold,
                },
              ]}
            >
              {isOverBudget ? 'OVER BUDGET BY' : 'REMAINING TO SPEND'}
            </Text>
            {budgetMinor > 0 ? (
              <View
                style={[
                  styles.pctBadge,
                  {
                    backgroundColor: isOverBudget
                      ? theme.isDark
                        ? theme.colors.coral
                        : theme.colors.coralSoft
                      : theme.colors.primarySoft,
                  },
                ]}
              >
                <Text
                  maxFontSizeMultiplier={2}
                  style={[
                    styles.pctText,
                    {
                      color: isOverBudget
                        ? theme.isDark
                          ? theme.colors.textPrimary
                          : theme.colors.coral
                        : theme.colors.primary,
                      fontFamily: theme.fontFamilies.uiSemiBold,
                    },
                  ]}
                >
                  {Math.min(999, Math.round(progress * 100))}% used
                </Text>
              </View>
            ) : null}
          </View>

          <AnimatedNumber
            prefix={isOverBudget ? `-${currency.symbol}` : currency.symbol}
            style={{
              color: isOverBudget && !theme.isDark ? theme.colors.coral : theme.colors.textPrimary,
              fontFamily: theme.fontFamilies.uiExtraBold,
              fontSize: theme.fontSize.hero,
            }}
            value={budgetMinor > 0 ? remainingMajor : 0}
          />

          <Text
            style={[
              styles.subline,
              {
                color: isOverBudget ? theme.colors.coral : theme.colors.textSecondary,
                fontFamily: theme.fontFamilies.uiMedium,
              },
            ]}
          >
            {budgetMinor <= 0
              ? 'Set a monthly budget in Settings to track safe daily spending'
              : isOverBudget
                ? `Budget exceeded with ${daysLeft} ${daysLeft === 1 ? 'day' : 'days'} remaining`
                : `${currency.symbol}${safeDailyMajor.toLocaleString('en-IN')}/day safe for ${daysLeft} ${
                    daysLeft === 1 ? 'day' : 'days'
                  }${unpaidBillsMinor > 0 && !billsExceedRemaining ? ` · after ${fmt(unpaidBillsMinor)} bills` : ''}`}
          </Text>

          {billsExceedRemaining ? (
            <View
              style={[
                styles.billsWarnBox,
                {
                  backgroundColor: theme.colors.coralSoft,
                  borderColor: theme.colors.coral,
                },
              ]}
            >
              <AlertTriangle size={15} color={theme.colors.coral} strokeWidth={1.85} />
              <Text
                style={[
                  styles.billsWarnText,
                  { color: theme.colors.coral, fontFamily: theme.fontFamilies.uiSemiBold },
                ]}
              >
                Unpaid bills ({fmt(unpaidBillsMinor)}) exceed what&apos;s left by {fmt(shortfallMinor)}
              </Text>
            </View>
          ) : null}

          {budgetMinor > 0 ? (
            <View style={[styles.track, { backgroundColor: theme.colors.surfaceSecondary }]}>
              <View
                style={[
                  styles.fill,
                  {
                    width: `${Math.round(clampedRatio * 100)}%`,
                    backgroundColor: isOverBudget ? theme.colors.coral : theme.colors.primary,
                  },
                ]}
              />
            </View>
          ) : null}

          <View style={[styles.metricsRow, { borderTopColor: theme.colors.divider }]}>
            <View style={styles.metricCell}>
              <Text style={[styles.metricLabel, { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiMedium }]}>
                Spent
              </Text>
              <Text style={[styles.metricVal, { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiBold }]}>
                {formatCurrencyAmount(spentMinor, currency.symbol, currency.minorMultiplier)}
              </Text>
            </View>
            <View style={styles.metricCell}>
              <Text style={[styles.metricLabel, { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiMedium }]}>
                Income
              </Text>
              <Text style={[styles.metricVal, { color: theme.colors.income, fontFamily: theme.fontFamilies.uiBold }]}>
                {formatCurrencyAmount(incomeMinor, currency.symbol, currency.minorMultiplier)}
              </Text>
            </View>
            <View style={[styles.metricCell, styles.metricRight]}>
              <Text style={[styles.metricLabel, { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiMedium }]}>
                Budget
              </Text>
              <Text style={[styles.metricVal, { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiBold }]}>
                {budgetMinor > 0
                  ? formatCurrencyAmount(budgetMinor, currency.symbol, currency.minorMultiplier)
                  : '—'}
              </Text>
            </View>
          </View>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { borderWidth: 1, padding: 20, gap: 10 },
  skeletonCol: { gap: 12 },
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  eyebrow: { fontSize: 11, letterSpacing: 0.9 },
  pctBadge: { borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  pctText: { fontSize: 11, fontVariant: ['tabular-nums'] },
  subline: { fontSize: 13, lineHeight: 19, fontVariant: ['tabular-nums'] },
  billsWarnBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  billsWarnText: { fontSize: 12, flex: 1, lineHeight: 17 },
  track: { height: 7, borderRadius: 999, overflow: 'hidden', marginTop: 2 },
  fill: { height: '100%', borderRadius: 999 },
  metricsRow: { flexDirection: 'row', paddingTop: 14, marginTop: 4, borderTopWidth: 1, gap: 12 },
  metricCell: { flex: 1, gap: 3 },
  metricRight: { alignItems: 'flex-end' },
  metricLabel: { fontSize: 12 },
  metricVal: { fontSize: 15, fontVariant: ['tabular-nums'] },
});
