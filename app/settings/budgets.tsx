import { useCallback, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { ArrowLeft } from 'lucide-react-native';

import {
  AppButton,
  type AppButtonState,
  BottomSheet,
  Card,
  ErrorBoundary,
  GlassHeader,
  PressableScale,
  TextField,
} from '@/components';
import { setCategoryBudget, useBudgets } from '@/features/budgets/api';
import { formatShortDayKey } from '@/features/budgets/budgetMath';
import { useThirtyDayBudget } from '@/features/budgets/useThirtyDayBudget';
import { useCategories } from '@/features/categories/api';
import { saveBudgetCycleStartKey, useProfile } from '@/features/profile/api';
import { useSummary } from '@/features/transactions/api';
import { showToast } from '@/lib/toastStore';
import {
  formatCurrencyAmount,
  formatMonthLabel,
  fromMinorUnits,
  getDayKey,
  getMonthKey,
  toMinorUnits,
} from '@/lib/utils/date';
import { useTheme } from '@/theme';
import { CURRENCY_MAP } from '@/types/finance';

function BudgetsScreenContent() {
  const { theme } = useTheme();
  const router = useRouter();
  const month = useMemo(() => getMonthKey(), []);
  const { profile, loading: profileLoading } = useProfile();
  const { categories } = useCategories();
  const { budgets } = useBudgets(month);
  const { summary } = useSummary(month);
  const { metrics: thirtyDayMetrics } = useThirtyDayBudget({
    profile,
    profileLoading,
    budgets,
  });
  const currency = CURRENCY_MAP[profile?.currency ?? 'INR'];

  const [editingTarget, setEditingTarget] = useState<{ id: string; label: string } | null>(null);
  const [limitText, setLimitText] = useState('');
  const [saveState, setSaveState] = useState<AppButtonState>('idle');
  const [errorMsg, setErrorMsg] = useState<string | undefined>(undefined);

  const openEditor = useCallback(
    (id: string, label: string) => {
      const existing = budgets.find((b) => b.categoryId === id);
      setEditingTarget({ id, label });
      setLimitText(
        existing ? String(fromMinorUnits(existing.limit, currency.minorMultiplier)) : ''
      );
      setErrorMsg(undefined);
      setSaveState('idle');
    },
    [budgets, currency.minorMultiplier]
  );

  const handleSave = useCallback(() => {
    if (!editingTarget) {
      return;
    }
    setErrorMsg(undefined);
    const minor = toMinorUnits(limitText, currency.minorMultiplier);
    if (minor <= 0) {
      setErrorMsg('Enter a budget amount above zero.');
      setSaveState('error');
      return;
    }

    setSaveState('loading');
    setCategoryBudget(month, editingTarget.id, minor);
    setSaveState('success');
    showToast({ message: `Updated ${editingTarget.label} budget`, variant: 'success' });
    setTimeout(() => {
      setSaveState('idle');
      setEditingTarget(null);
    }, 450);
  }, [currency.minorMultiplier, editingTarget, limitText, month]);

  const overallBudget = budgets.find((b) => b.categoryId === 'overall');
  const activeOverallLimit =
    overallBudget?.limit ?? profile?.monthlyBudgetLimit ?? thirtyDayMetrics.monthlyBudgetMinor;

  const handleRestartCycleToday = useCallback(() => {
    const todayKey = getDayKey();
    saveBudgetCycleStartKey(todayKey);
    showToast({ message: 'Started a fresh 30-day cycle from today', variant: 'success' });
  }, []);

  return (
    <View style={[styles.flex, { backgroundColor: theme.colors.bg }]}>
      <GlassHeader
        leftAction={
          <PressableScale accessibilityLabel="Go back" onPress={() => router.back()} style={styles.headerBtn}>
            <ArrowLeft size={20} color={theme.colors.textPrimary} strokeWidth={1.75} />
          </PressableScale>
        }
        subtitle={`${formatMonthLabel(month)} · Tap any card to edit`}
        title="Monthly Budgets"
      />

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        <PressableScale onPress={() => openEditor('overall', 'Overall Monthly')}>
          <Card variant="default">
            <View style={styles.budgetHeader}>
              <Text style={[styles.catTitle, { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiBold }]}>
                Overall 30-Day Budget
              </Text>
              <Text style={[styles.limitVal, { color: theme.colors.primary, fontFamily: theme.fontFamilies.uiBold }]}>
                {activeOverallLimit > 0
                  ? formatCurrencyAmount(activeOverallLimit, currency.symbol, currency.minorMultiplier)
                  : 'Not set'}
              </Text>
            </View>
            <Text style={[styles.spentSub, { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular }]}>
              {formatCurrencyAmount(thirtyDayMetrics.cycleSpentMinor, currency.symbol, currency.minorMultiplier)} spent · Cycle {formatShortDayKey(thirtyDayMetrics.cycle.startKey)} – {formatShortDayKey(thirtyDayMetrics.cycle.inclusiveEndKey)} (Day {thirtyDayMetrics.cycle.dayNumber}/30)
            </Text>
            {activeOverallLimit > 0 ? (
              <Text style={[styles.spentSub, { color: theme.colors.primary, fontFamily: theme.fontFamilies.uiMedium }]}>
                Base daily allowance: {formatCurrencyAmount(thirtyDayMetrics.baseDailyAllowanceMinor, currency.symbol, currency.minorMultiplier)}/day · Available today: {formatCurrencyAmount(thirtyDayMetrics.todayAvailableMinor, currency.symbol, currency.minorMultiplier)}
              </Text>
            ) : null}
          </Card>
        </PressableScale>

        {thirtyDayMetrics.cycle.dayNumber > 1 ? (
          <AppButton
            fullWidth
            label="Restart 30-day cycle from today"
            onPress={handleRestartCycleToday}
            variant="secondary"
          />
        ) : null}

        {categories
          .filter((cat) => cat.id !== 'income')
          .map((cat) => {
            const catBudget = budgets.find((b) => b.categoryId === cat.id);
            const spent = summary.byCategory[cat.id] ?? 0;
            const ratio = catBudget && catBudget.limit > 0 ? Math.min(1, spent / catBudget.limit) : 0;
            const isOver = Boolean(catBudget && catBudget.limit > 0 && spent > catBudget.limit);
            const barColor = isOver ? theme.colors.coral : theme.colors.primary;

            return (
              <PressableScale key={cat.id} onPress={() => openEditor(cat.id, cat.name)}>
                <Card>
                  <View style={styles.catRow}>
                    <View style={[styles.iconBox, { backgroundColor: theme.colors.surfaceSecondary }]}>
                      <Text style={styles.emoji}>{cat.emoji}</Text>
                    </View>
                    <View style={styles.catCol}>
                      <View style={styles.budgetHeader}>
                        <Text style={[styles.catTitle, { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiSemiBold }]}>
                          {cat.name}
                        </Text>
                        <Text style={[styles.limitVal, { color: isOver ? theme.colors.coral : theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiBold }]}>
                          {catBudget
                            ? formatCurrencyAmount(catBudget.limit, currency.symbol, currency.minorMultiplier)
                            : 'Tap to set'}
                        </Text>
                      </View>
                      <Text style={[styles.spentSub, { color: isOver ? theme.colors.coral : theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular }]}>
                        {formatCurrencyAmount(spent, currency.symbol, currency.minorMultiplier)} spent
                        {isOver ? ' · Over budget' : ''}
                      </Text>
                      {catBudget ? (
                        <View style={[styles.track, { backgroundColor: theme.colors.surfaceSecondary }]}>
                          <View
                            style={[styles.fill, { width: `${Math.round(ratio * 100)}%`, backgroundColor: barColor }]}
                          />
                        </View>
                      ) : null}
                    </View>
                  </View>
                </Card>
              </PressableScale>
            );
          })}
      </ScrollView>

      <BottomSheet
        onClose={() => setEditingTarget(null)}
        title={editingTarget ? `${editingTarget.label} Budget` : 'Budget'}
        visible={Boolean(editingTarget)}
      >
        <TextField
          keyboardType="numeric"
          label={`Monthly limit (${currency.symbol})`}
          onChangeText={setLimitText}
          value={limitText}
        />
        <AppButton
          errorMessage={errorMsg}
          fullWidth
          label="Save Budget"
          onPress={handleSave}
          onResetState={() => setSaveState('idle')}
          state={saveState}
          successLabel="Saved"
          variant="primary"
        />
      </BottomSheet>
    </View>
  );
}

export default function BudgetsScreen() {
  return (
    <ErrorBoundary routeName="Budgets">
      <BudgetsScreenContent />
    </ErrorBoundary>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  headerBtn: { minHeight: 48, minWidth: 48, alignItems: 'center', justifyContent: 'center' },
  scrollContent: { padding: 16, gap: 12, paddingBottom: 40, maxWidth: 760, width: '100%', alignSelf: 'center' },
  catRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  iconBox: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  emoji: { fontSize: 19 },
  catCol: { flex: 1, gap: 6 },
  budgetHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  catTitle: { fontSize: 15 },
  limitVal: { fontSize: 15, fontVariant: ['tabular-nums'] },
  spentSub: { fontSize: 12 },
  track: { height: 6, borderRadius: 999, overflow: 'hidden', marginTop: 2 },
  fill: { height: '100%', borderRadius: 999 },
});
