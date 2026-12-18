import { StyleSheet, Text, View } from 'react-native';
import { AlertTriangle } from 'lucide-react-native';

import { AnimatedNumber, Skeleton } from '@/components';
import { formatShortDayKey, type ThirtyDayBudgetMetrics } from '@/features/budgets/budgetMath';
import { formatCurrencyAmount, fromMinorUnits } from '@/lib/utils/date';
import { useTheme } from '@/theme';
import type { CurrencyMeta } from '@/types/finance';

export interface HomeHeroCardProps {
  loading: boolean;
  currency: CurrencyMeta;
  budgetMetrics: ThirtyDayBudgetMetrics;
  incomeMinor: number;
  unpaidBillsMinor?: number;
  billsExceedRemaining?: boolean;
  shortfallMinor?: number;
}

export function HomeHeroCard({
  loading,
  currency,
  budgetMetrics,
  incomeMinor,
  unpaidBillsMinor = 0,
  billsExceedRemaining = false,
  shortfallMinor = 0,
}: HomeHeroCardProps) {
  const { theme } = useTheme();
  const {
    cycle,
    monthlyBudgetMinor,
    baseDailyAllowanceMinor,
    cycleSpentMinor,
    remainingMonthlyBudgetMinor,
    carryoverFromPriorDaysMinor,
    todayAvailableMinor,
    deficitCarriedForwardMinor,
    isOverMonthlyBudget,
    progress,
  } = budgetMetrics;

  const hasBudget = monthlyBudgetMinor > 0;
  const isZeroToday = hasBudget && todayAvailableMinor === 0;
  const clampedRatio = Math.max(0, Math.min(1, progress));
  const fmt = (minor: number) =>
    formatCurrencyAmount(minor, currency.symbol, currency.minorMultiplier);

  const todayMajor = fromMinorUnits(todayAvailableMinor, currency.minorMultiplier);
  const todayHasDecimals = Math.abs(todayAvailableMinor % currency.minorMultiplier) !== 0;

  const carryoverLabel =
    carryoverFromPriorDaysMinor > 0
      ? `+${fmt(carryoverFromPriorDaysMinor)} saved`
      : carryoverFromPriorDaysMinor < 0
        ? `-${fmt(Math.abs(carryoverFromPriorDaysMinor))} overspent`
        : `${currency.symbol}0`;

  const carryoverColor =
    carryoverFromPriorDaysMinor > 0
      ? theme.colors.income
      : carryoverFromPriorDaysMinor < 0
        ? theme.colors.coral
        : theme.colors.textPrimary;

  const remainingFormatted =
    remainingMonthlyBudgetMinor < 0
      ? `-${fmt(Math.abs(remainingMonthlyBudgetMinor))}`
      : fmt(remainingMonthlyBudgetMinor);

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: theme.colors.surface,
          borderColor:
            isOverMonthlyBudget || isZeroToday ? theme.colors.coral : theme.colors.border,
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
                  color:
                    (isOverMonthlyBudget || isZeroToday) && !theme.isDark
                      ? theme.colors.coral
                      : theme.colors.textSecondary,
                  fontFamily: theme.fontFamilies.uiSemiBold,
                },
              ]}
            >
              TODAY&apos;S AVAILABLE TO SPEND
            </Text>
            {hasBudget ? (
              <View
                style={[
                  styles.pctBadge,
                  {
                    backgroundColor: isOverMonthlyBudget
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
                      color: isOverMonthlyBudget
                        ? theme.isDark
                          ? theme.colors.textPrimary
                          : theme.colors.coral
                        : theme.colors.primary,
                      fontFamily: theme.fontFamilies.uiSemiBold,
                    },
                  ]}
                >
                  Day {cycle.dayNumber}/30 · {Math.min(999, Math.round(progress * 100))}%
                </Text>
              </View>
            ) : null}
          </View>

          <AnimatedNumber
            decimals={hasBudget && todayHasDecimals ? 2 : 0}
            prefix={currency.symbol}
            style={{
              color:
                (isOverMonthlyBudget || isZeroToday) && !theme.isDark
                  ? theme.colors.coral
                  : theme.colors.textPrimary,
              fontFamily: theme.fontFamilies.uiExtraBold,
              fontSize: theme.fontSize.hero,
            }}
            value={hasBudget ? todayMajor : 0}
          />

          <Text
            maxFontSizeMultiplier={2}
            style={[
              styles.subline,
              {
                color:
                  isZeroToday || isOverMonthlyBudget
                    ? theme.colors.coral
                    : theme.colors.textSecondary,
                fontFamily: theme.fontFamilies.uiMedium,
              },
            ]}
          >
            {!hasBudget
              ? 'Set a monthly budget in Settings to track your 30-day daily allowance'
              : isZeroToday
                ? `${currency.symbol}0 available to spend today.${
                    deficitCarriedForwardMinor > 0
                      ? ` ${fmt(deficitCarriedForwardMinor)} overspent carried forward.`
                      : carryoverFromPriorDaysMinor < 0
                        ? ` ${fmt(Math.abs(carryoverFromPriorDaysMinor))} prior overspending absorbed today's allowance.`
                        : ''
                  }`
                : carryoverFromPriorDaysMinor > 0
                  ? `Base ${fmt(baseDailyAllowanceMinor)}/day · +${fmt(carryoverFromPriorDaysMinor)} underspent carried forward`
                  : carryoverFromPriorDaysMinor < 0
                    ? `Base ${fmt(baseDailyAllowanceMinor)}/day · -${fmt(Math.abs(carryoverFromPriorDaysMinor))} overspent carried forward`
                    : `Base ${fmt(baseDailyAllowanceMinor)}/day · Cycle ${formatShortDayKey(cycle.startKey)} – ${formatShortDayKey(cycle.inclusiveEndKey)}`}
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
                maxFontSizeMultiplier={2}
                style={[
                  styles.billsWarnText,
                  { color: theme.colors.coral, fontFamily: theme.fontFamilies.uiSemiBold },
                ]}
              >
                Unpaid bills ({fmt(unpaidBillsMinor)}) exceed remaining budget by {fmt(shortfallMinor)}
              </Text>
            </View>
          ) : null}

          {hasBudget ? (
            <View style={[styles.track, { backgroundColor: theme.colors.surfaceSecondary }]}>
              <View
                style={[
                  styles.fill,
                  {
                    width: `${Math.round(clampedRatio * 100)}%`,
                    backgroundColor: isOverMonthlyBudget ? theme.colors.coral : theme.colors.primary,
                  },
                ]}
              />
            </View>
          ) : null}

          <View style={[styles.metricsRow, { borderTopColor: theme.colors.divider }]}>
            <View style={styles.metricCell}>
              <Text
                maxFontSizeMultiplier={2}
                style={[styles.metricLabel, { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiMedium }]}
              >
                Remaining
              </Text>
              <Text
                maxFontSizeMultiplier={2}
                style={[
                  styles.metricVal,
                  {
                    color: isOverMonthlyBudget ? theme.colors.coral : theme.colors.textPrimary,
                    fontFamily: theme.fontFamilies.uiBold,
                  },
                ]}
              >
                {hasBudget ? remainingFormatted : '—'}
              </Text>
            </View>
            <View style={styles.metricCell}>
              <Text
                maxFontSizeMultiplier={2}
                style={[styles.metricLabel, { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiMedium }]}
              >
                Spent (30d)
              </Text>
              <Text
                maxFontSizeMultiplier={2}
                style={[styles.metricVal, { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiBold }]}
              >
                {fmt(cycleSpentMinor)}
              </Text>
            </View>
            <View style={[styles.metricCell, styles.metricRight]}>
              <Text
                maxFontSizeMultiplier={2}
                style={[styles.metricLabel, { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiMedium }]}
              >
                Budget
              </Text>
              <Text
                maxFontSizeMultiplier={2}
                style={[styles.metricVal, { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiBold }]}
              >
                {hasBudget ? fmt(monthlyBudgetMinor) : '—'}
              </Text>
            </View>
          </View>

          <View style={[styles.metricsRow, { borderTopColor: theme.colors.divider }]}>
            <View style={styles.metricCell}>
              <Text
                maxFontSizeMultiplier={2}
                style={[styles.metricLabel, { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiMedium }]}
              >
                Base / day
              </Text>
              <Text
                maxFontSizeMultiplier={2}
                style={[styles.metricVal, { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiBold }]}
              >
                {hasBudget ? fmt(baseDailyAllowanceMinor) : '—'}
              </Text>
            </View>
            <View style={styles.metricCell}>
              <Text
                maxFontSizeMultiplier={2}
                style={[styles.metricLabel, { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiMedium }]}
              >
                Carryover
              </Text>
              <Text
                maxFontSizeMultiplier={2}
                style={[styles.metricVal, { color: carryoverColor, fontFamily: theme.fontFamilies.uiBold }]}
              >
                {hasBudget ? carryoverLabel : '—'}
              </Text>
            </View>
            <View style={[styles.metricCell, styles.metricRight]}>
              <Text
                maxFontSizeMultiplier={2}
                style={[styles.metricLabel, { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiMedium }]}
              >
                Cycle left
              </Text>
              <Text
                maxFontSizeMultiplier={2}
                style={[styles.metricVal, { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiBold }]}
              >
                {cycle.daysRemaining} {cycle.daysRemaining === 1 ? 'day' : 'days'}
              </Text>
            </View>
          </View>

          {incomeMinor > 0 ? (
            <Text
              maxFontSizeMultiplier={2}
              style={[styles.incomeFooter, { color: theme.colors.income, fontFamily: theme.fontFamilies.uiMedium }]}
            >
              Income logged this cycle: {fmt(incomeMinor)}
            </Text>
          ) : null}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { borderWidth: 1, padding: 20, gap: 10 },
  skeletonCol: { gap: 12 },
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  eyebrow: { fontSize: 11, letterSpacing: 0.9, flexShrink: 1 },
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
  metricsRow: { flexDirection: 'row', paddingTop: 12, marginTop: 2, borderTopWidth: 1, gap: 10 },
  metricCell: { flex: 1, minWidth: 0, gap: 3 },
  metricRight: { alignItems: 'flex-end' },
  metricLabel: { fontSize: 11 },
  metricVal: { fontSize: 14, fontVariant: ['tabular-nums'] },
  incomeFooter: { fontSize: 12, fontVariant: ['tabular-nums'], marginTop: 2 },
});
