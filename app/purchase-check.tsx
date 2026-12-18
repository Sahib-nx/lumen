import { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { ArrowLeft, Calculator, Clock, Landmark, ShieldCheck, Target } from 'lucide-react-native';

import {
  Card,
  Chip,
  ErrorBoundary,
  GlassHeader,
  OfflinePill,
  PressableScale,
  TextField,
} from '@/components';
import { useBudgets } from '@/features/budgets/api';
import { useThirtyDayBudget } from '@/features/budgets/useThirtyDayBudget';
import { useGoals } from '@/features/goals/api';
import { useProfile } from '@/features/profile/api';
import {
  computeAverageMonthlySaving,
  evaluatePurchaseCheck,
} from '@/features/purchase-check/purchaseMath';
import { useRecurringItems } from '@/features/recurring/api';
import { computeUnpaidBillsBeforeMonthEnd } from '@/features/recurring/recurringMath';
import { useSummary } from '@/features/transactions/api';
import { useBreakpoint } from '@/hooks/useBreakpoint';
import {
  formatCurrencyAmount,
  getMonthKey,
  shiftMonthKey,
  toMinorUnits,
} from '@/lib/utils/date';
import { useTheme } from '@/theme';
import { CURRENCY_MAP } from '@/types/finance';

function PurchaseCheckContent() {
  const { theme } = useTheme();
  const router = useRouter();
  const { isTablet } = useBreakpoint();

  const currentMonth = useMemo(() => getMonthKey(), []);
  const prevMonth1 = useMemo(() => shiftMonthKey(currentMonth, -1), [currentMonth]);
  const prevMonth2 = useMemo(() => shiftMonthKey(currentMonth, -2), [currentMonth]);

  const { profile, loading: profileLoading } = useProfile();
  const { budgets } = useBudgets(currentMonth);
  const { summary: curSummary } = useSummary(currentMonth);
  const { summary: prevSummary1 } = useSummary(prevMonth1);
  const { summary: prevSummary2 } = useSummary(prevMonth2);
  const { items: recurringItems } = useRecurringItems();
  const { goals } = useGoals();
  const { metrics: thirtyDayMetrics } = useThirtyDayBudget({
    profile,
    profileLoading,
    budgets,
  });

  const currency = CURRENCY_MAP[profile?.currency ?? 'INR'];
  const [itemName, setItemName] = useState('');
  const [priceText, setPriceText] = useState('');
  const [workHoursText, setWorkHoursText] = useState('160');
  const [selectedGoalId, setSelectedGoalId] = useState<string | null>(null);

  const priceMinor = toMinorUnits(priceText, currency.minorMultiplier);
  const parsedWorkHours = Number(workHoursText);
  const workHoursPerMonth =
    Number.isFinite(parsedWorkHours) && parsedWorkHours > 0 ? parsedWorkHours : 160;

  const budgetMinor = thirtyDayMetrics.monthlyBudgetMinor;
  const daysLeft = thirtyDayMetrics.cycle.daysRemaining;
  const unpaidBillsMinor = useMemo(
    () => computeUnpaidBillsBeforeMonthEnd(recurringItems),
    [recurringItems]
  );
  const avgMonthlySavingMinor = useMemo(
    () => computeAverageMonthlySaving([curSummary, prevSummary1, prevSummary2]),
    [curSummary, prevSummary1, prevSummary2]
  );
  const selectedGoal = goals.find((g) => g.id === selectedGoalId) ?? null;

  const evaluation = useMemo(
    () =>
      evaluatePurchaseCheck({
        itemName: itemName.trim() || 'This purchase',
        priceMinor,
        budgetMinor,
        spentMinor: thirtyDayMetrics.cycleSpentMinor,
        unpaidBillsMinor,
        daysLeft,
        currency,
        balances: profile?.balances,
        monthlyIncomeMinor: profile?.monthlyIncome ?? 0,
        workHoursPerMonth,
        avgMonthlySavingMinor,
        selectedGoal,
      }),
    [
      avgMonthlySavingMinor,
      budgetMinor,
      currency,
      daysLeft,
      itemName,
      priceMinor,
      profile?.balances,
      profile?.monthlyIncome,
      selectedGoal,
      thirtyDayMetrics.cycleSpentMinor,
      unpaidBillsMinor,
      workHoursPerMonth,
    ]
  );

  const fmt = (minor: number) =>
    formatCurrencyAmount(minor, currency.symbol, currency.minorMultiplier);

  const isNotNow = evaluation.verdict === 'Not now';
  const isComfortable = evaluation.verdict === 'Comfortable';

  const verdictCardStyle = isNotNow
    ? {
        backgroundColor: theme.colors.coralSoft,
        borderColor: theme.colors.coral,
      }
    : isComfortable
      ? {
          backgroundColor: theme.colors.primarySoft,
          borderColor: theme.colors.primary,
        }
      : {
          backgroundColor: theme.colors.surfaceSecondary,
          borderColor: theme.colors.border,
        };

  const verdictTextColor = isNotNow
    ? theme.colors.coral
    : isComfortable
      ? theme.colors.primary
      : theme.colors.textPrimary;

  return (
    <View style={[styles.flex, { backgroundColor: theme.colors.bg }]}>
      <GlassHeader
        leftAction={
          <PressableScale
            accessibilityLabel="Go back"
            onPress={() => router.back()}
            style={styles.backBtn}
          >
            <ArrowLeft size={20} color={theme.colors.textPrimary} strokeWidth={1.75} />
          </PressableScale>
        }
        subtitle="Instant code check · No AI needed"
        title="Should I buy this?"
      />
      <OfflinePill />

      <ScrollView
        contentContainerStyle={[styles.scroll, isTablet ? styles.tabletScroll : undefined]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={[styles.grid, isTablet ? styles.tabletGrid : undefined]}>
          <View style={[styles.col, isTablet ? styles.tabletCol : undefined]}>
            <Card>
              <View style={styles.cardHeader}>
                <Calculator size={18} color={theme.colors.primary} strokeWidth={1.75} />
                <Text
                  style={[
                    styles.cardTitle,
                    { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiBold },
                  ]}
                >
                  Purchase Details
                </Text>
              </View>

              <View style={styles.formStack}>
                <TextField
                  label="Item"
                  onChangeText={setItemName}
                  placeholder="e.g. Noise-canceling headphones"
                  value={itemName}
                />
                <TextField
                  keyboardType="decimal-pad"
                  label={`Price (${currency.symbol})`}
                  onChangeText={setPriceText}
                  placeholder="0"
                  value={priceText}
                />
                <TextField
                  helperText="Default 160 hrs/month (used with monthly income)"
                  keyboardType="numeric"
                  label="Work hours / month"
                  onChangeText={setWorkHoursText}
                  value={workHoursText}
                />

                {goals.length > 0 ? (
                  <View style={styles.goalPicker}>
                    <Text
                      style={[
                        styles.label,
                        { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiMedium },
                      ]}
                    >
                      Goal to check delay against (optional)
                    </Text>
                    <View style={styles.chipRow}>
                      <Chip
                        label="None"
                        onPress={() => setSelectedGoalId(null)}
                        selected={!selectedGoalId}
                      />
                      {goals.map((g) => (
                        <Chip
                          key={g.id}
                          emoji={g.emoji}
                          label={g.name}
                          onPress={() => setSelectedGoalId(g.id)}
                          selected={selectedGoalId === g.id}
                        />
                      ))}
                    </View>
                  </View>
                ) : null}
              </View>
            </Card>
          </View>

          <View style={[styles.col, isTablet ? styles.tabletCol : undefined]}>
            {priceMinor > 0 ? (
              <>
                <View
                  style={[
                    styles.verdictBox,
                    verdictCardStyle,
                    { borderRadius: theme.radius.card },
                  ]}
                >
                  <View style={styles.verdictTop}>
                    <ShieldCheck size={18} color={verdictTextColor} strokeWidth={1.85} />
                    <Text
                      style={[
                        styles.verdictTitle,
                        { color: verdictTextColor, fontFamily: theme.fontFamilies.uiExtraBold },
                      ]}
                    >
                      {evaluation.verdict}
                    </Text>
                  </View>
                  <Text
                    style={[
                      styles.verdictReason,
                      { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiMedium },
                    ]}
                  >
                    {itemName.trim() ? `${itemName.trim()}: ` : ''}
                    {evaluation.reason}
                  </Text>
                </View>

                <Card>
                  <Text
                    style={[
                      styles.cardTitle,
                      { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiBold, marginBottom: 10 },
                    ]}
                  >
                    Impact Breakdown
                  </Text>

                  <View style={styles.metricList}>
                    <View style={[styles.metricRow, { borderBottomColor: theme.colors.divider }]}>
                      <Text style={[styles.metricLabel, { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular }]}>
                        Safe to spend today
                      </Text>
                      <Text style={[styles.metricValue, { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiBold }]}>
                        {budgetMinor > 0
                          ? `${currency.symbol}${evaluation.beforeSafeDailyMajor.toLocaleString('en-IN')} → ${currency.symbol}${evaluation.afterSafeDailyMajor.toLocaleString('en-IN')}/day`
                          : 'No budget set'}
                      </Text>
                    </View>

                    <View style={[styles.metricRow, { borderBottomColor: theme.colors.divider }]}>
                      <View style={styles.labelIconRow}>
                        <Landmark size={14} color={theme.colors.primary} strokeWidth={1.75} />
                        <Text style={[styles.metricLabel, { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular }]}>
                          Bank + Cash after bills
                        </Text>
                      </View>
                      <Text
                        style={[
                          styles.metricValue,
                          {
                            color:
                              evaluation.afterLiquidAfterBillsMinor !== null &&
                              evaluation.afterLiquidAfterBillsMinor < 0
                                ? theme.colors.coral
                                : theme.colors.textPrimary,
                            fontFamily: theme.fontFamilies.uiBold,
                          },
                        ]}
                      >
                        {evaluation.beforeLiquidAfterBillsMinor !== null &&
                        evaluation.afterLiquidAfterBillsMinor !== null
                          ? `${fmt(evaluation.beforeLiquidAfterBillsMinor)} → ${fmt(evaluation.afterLiquidAfterBillsMinor)}`
                          : 'Balances not set'}
                      </Text>
                    </View>

                    <View style={[styles.metricRow, { borderBottomColor: theme.colors.divider }]}>
                      <View style={styles.labelIconRow}>
                        <Clock size={14} color={theme.colors.primary} strokeWidth={1.75} />
                        <Text style={[styles.metricLabel, { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular }]}>
                          Hours of work
                        </Text>
                      </View>
                      <Text style={[styles.metricValue, { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiBold }]}>
                        {evaluation.workHours !== null
                          ? `${evaluation.workHours} hrs`
                          : 'Set monthly income'}
                      </Text>
                    </View>

                    {selectedGoal && evaluation.goalDelayDays !== null ? (
                      <View style={styles.metricRowNoBorder}>
                        <View style={styles.labelIconRow}>
                          <Target size={14} color={theme.colors.primary} strokeWidth={1.75} />
                          <Text style={[styles.metricLabel, { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular }]}>
                            Delay for {selectedGoal.name}
                          </Text>
                        </View>
                        <Text style={[styles.metricValue, { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiBold }]}>
                          +{evaluation.goalDelayDays} {evaluation.goalDelayDays === 1 ? 'day' : 'days'}
                        </Text>
                      </View>
                    ) : null}
                  </View>
                </Card>
              </>
            ) : (
              <Card>
                <Text
                  style={[
                    styles.emptyHint,
                    { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular },
                  ]}
                >
                  Enter an item and price to see its instant effect on your daily safe-to-spend, Bank + Cash after upcoming bills, work hours, and goal timeline.
                </Text>
              </Card>
            )}
          </View>
        </View>
      </ScrollView>
    </View>
  );
}

export default function PurchaseCheckScreen() {
  return (
    <ErrorBoundary routeName="PurchaseCheck">
      <PurchaseCheckContent />
    </ErrorBoundary>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  backBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  scroll: { padding: 16, gap: 14, paddingBottom: 36 },
  tabletScroll: { maxWidth: 1040, width: '100%', alignSelf: 'center', paddingHorizontal: 28 },
  grid: { gap: 14 },
  tabletGrid: { flexDirection: 'row', alignItems: 'flex-start' },
  col: { gap: 14, minWidth: 0 },
  tabletCol: { flex: 1, minWidth: 0 },
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 12 },
  cardTitle: { fontSize: 16 },
  formStack: { gap: 12 },
  goalPicker: { gap: 6 },
  label: { fontSize: 12 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  verdictBox: { borderWidth: 1, padding: 18, gap: 8 },
  verdictTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  verdictTitle: { fontSize: 22 },
  verdictReason: { fontSize: 14, lineHeight: 20 },
  metricList: { gap: 10 },
  metricRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
    paddingBottom: 10,
    borderBottomWidth: 1,
  },
  metricRowNoBorder: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  labelIconRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  metricLabel: { fontSize: 13 },
  metricValue: { fontSize: 14, fontVariant: ['tabular-nums'], textAlign: 'right' },
  emptyHint: { fontSize: 14, lineHeight: 20 },
});
