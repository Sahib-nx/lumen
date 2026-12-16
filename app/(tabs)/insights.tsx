import { useMemo } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { MessageSquareText, Sparkles, TrendingDown, TrendingUp } from 'lucide-react-native';

import {
  AppButton,
  Card,
  ErrorBoundary,
  GlassHeader,
  OfflinePill,
  Skeleton,
} from '@/components';
import { useBudgets } from '@/features/budgets/api';
import { useCategories } from '@/features/categories/api';
import { CategoryBreakdownCard } from '@/features/home/CategoryBreakdownCard';
import { buildLumaInsights } from '@/features/home/lumaInsights';
import { useProfile } from '@/features/profile/api';
import { useSummary } from '@/features/transactions/api';
import { useBreakpoint } from '@/hooks/useBreakpoint';
import { formatCurrencyAmount, formatMonthLabel, getMonthKey, shiftMonthKey } from '@/lib/utils/date';
import { useTheme } from '@/theme';
import { CURRENCY_MAP } from '@/types/finance';

function InsightsTabContent() {
  const { theme } = useTheme();
  const { isTablet } = useBreakpoint();
  const router = useRouter();
  const currentMonth = useMemo(() => getMonthKey(), []);
  const prevMonth = useMemo(() => shiftMonthKey(currentMonth, -1), [currentMonth]);

  const { profile } = useProfile();
  const { categories } = useCategories();
  const { budgets } = useBudgets(currentMonth);
  const { summary: currentSummary, loading: curLoading } = useSummary(currentMonth);
  const { summary: prevSummary, loading: prevLoading } = useSummary(prevMonth);

  const currency = CURRENCY_MAP[profile?.currency ?? 'INR'];
  const overallBudget = budgets.find((b) => b.categoryId === 'overall');
  const budgetMinor = overallBudget?.limit ?? profile?.monthlyIncome ?? 0;
  const isOverBudget = budgetMinor > 0 && currentSummary.totalSpent > budgetMinor;

  const deltaMinor = currentSummary.totalSpent - prevSummary.totalSpent;
  const hasPrev = prevSummary.totalSpent > 0;
  const deltaPct = hasPrev ? Math.round((deltaMinor / prevSummary.totalSpent) * 100) : 0;

  const insights = useMemo(
    () => buildLumaInsights({ currentSummary, prevSummary, budgets, categories, currency, budgetMinor }),
    [budgetMinor, budgets, categories, currency, currentSummary, prevSummary]
  );

  const breakdown = useMemo(() => {
    const total = Math.max(1, currentSummary.totalSpent);
    return Object.entries(currentSummary.byCategory)
      .filter(([, amt]) => amt > 0)
      .sort((a, b) => b[1] - a[1])
      .map(([catId, amount]) => {
        const cat = categories.find((c) => c.id === catId);
        const catBudget = budgets.find((b) => b.categoryId === catId);
        return {
          id: catId,
          name: cat?.name ?? catId,
          emoji: cat?.emoji ?? '✨',
          amount,
          sharePct: Math.round((amount / total) * 100),
          overCat: Boolean(catBudget && catBudget.limit > 0 && amount > catBudget.limit),
        };
      });
  }, [budgets, categories, currentSummary.byCategory, currentSummary.totalSpent]);

  const loading = curLoading || prevLoading;

  return (
    <View style={styles.flex}>
      <GlassHeader subtitle={`${formatMonthLabel(currentMonth)} · Luma Analytics`} title="Insights" />
      <OfflinePill />

      <ScrollView
        contentContainerStyle={[styles.scrollContent, isTablet ? styles.tabletScroll : undefined]}
        showsVerticalScrollIndicator={false}
      >
        <View style={[styles.grid, isTablet ? styles.tabletGrid : undefined]}>
          <View style={styles.col}>
            <Card>
              <Text style={[styles.eyebrow, { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiSemiBold }]}>
                THIS MONTH VS LAST MONTH
              </Text>
              {loading ? (
                <View style={styles.skeletonStack}>
                  <Skeleton borderRadius={10} height={36} width="60%" />
                  <Skeleton borderRadius={8} height={18} width="80%" />
                </View>
              ) : (
                <>
                  <Text style={[styles.heroAmount, { color: isOverBudget ? theme.colors.coral : theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiExtraBold }]}>
                    {formatCurrencyAmount(currentSummary.totalSpent, currency.symbol, currency.minorMultiplier)}
                  </Text>
                  <View style={styles.deltaRow}>
                    {hasPrev ? (
                      <>
                        {deltaMinor > 0 ? (
                          <TrendingUp size={16} color={theme.colors.coral} strokeWidth={1.75} />
                        ) : (
                          <TrendingDown size={16} color={theme.colors.primary} strokeWidth={1.75} />
                        )}
                        <Text
                          style={[
                            styles.deltaText,
                            { color: deltaMinor > 0 ? theme.colors.coral : theme.colors.primary, fontFamily: theme.fontFamilies.uiSemiBold },
                          ]}
                        >
                          {deltaMinor > 0 ? `+${deltaPct}%` : `${deltaPct}%`} vs {formatMonthLabel(prevMonth)} (
                          {formatCurrencyAmount(prevSummary.totalSpent, currency.symbol, currency.minorMultiplier)})
                        </Text>
                      </>
                    ) : (
                      <Text style={[styles.deltaText, { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular }]}>
                        First active month — comparison starts next month.
                      </Text>
                    )}
                  </View>
                </>
              )}
            </Card>

            <View style={styles.sectionBlock}>
              <Text style={[styles.sectionHeading, { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiBold }]}>
                Luma AI Insights
              </Text>
              {insights.map((item) => (
                <Card key={item.id} variant="ai">
                  <View style={styles.aiBadgeRow}>
                    <View style={[styles.aiDot, { backgroundColor: theme.colors.aiYellow }]}>
                      <Sparkles size={12} color="#14302E" strokeWidth={2} />
                    </View>
                    <Text style={[styles.aiLabel, { color: theme.colors.aiText, fontFamily: theme.fontFamilies.uiBold }]}>
                      OBSERVATION & ACTION
                    </Text>
                  </View>
                  <Text style={[styles.insightObs, { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiSemiBold }]}>
                    {item.observation}
                  </Text>
                  <Text style={[styles.insightWhy, { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular }]}>
                    {item.whyItMatters}
                  </Text>
                  <Text style={[styles.insightAction, { color: theme.colors.primary, fontFamily: theme.fontFamilies.uiSemiBold }]}>
                    Suggested: {item.action}
                  </Text>
                </Card>
              ))}
              <AppButton
                fullWidth
                icon={<MessageSquareText size={16} color={theme.colors.onPrimary} strokeWidth={1.75} />}
                label="Ask Luma Coach"
                onPress={() => router.navigate('/(tabs)/coach')}
                variant="primary"
              />
            </View>
          </View>

          <View style={styles.col}>
            <CategoryBreakdownCard
              currencySymbol={currency.symbol}
              items={breakdown}
              loading={loading}
              minorMultiplier={currency.minorMultiplier}
            />
          </View>
        </View>
      </ScrollView>
    </View>
  );
}

export default function InsightsTab() {
  return (
    <ErrorBoundary routeName="Insights">
      <InsightsTabContent />
    </ErrorBoundary>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  scrollContent: { padding: 16, gap: 16, paddingBottom: 32 },
  tabletScroll: { paddingHorizontal: 28, maxWidth: 1080, width: '100%', alignSelf: 'center' },
  grid: { gap: 16 },
  tabletGrid: { flexDirection: 'row', alignItems: 'flex-start' },
  col: { flex: 1, gap: 14 },
  eyebrow: { fontSize: 11, letterSpacing: 0.8, marginBottom: 6 },
  skeletonStack: { gap: 10 },
  heroAmount: { fontSize: 34, letterSpacing: -0.6, fontVariant: ['tabular-nums'], marginBottom: 6 },
  deltaRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  deltaText: { fontSize: 13, fontVariant: ['tabular-nums'], flex: 1 },
  sectionBlock: { gap: 10 },
  sectionHeading: { fontSize: 16, paddingHorizontal: 2 },
  aiBadgeRow: { flexDirection: 'row', alignItems: 'center', gap: 7, marginBottom: 8 },
  aiDot: { width: 22, height: 22, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  aiLabel: { fontSize: 11, letterSpacing: 0.7 },
  insightObs: { fontSize: 14, lineHeight: 20, marginBottom: 4 },
  insightWhy: { fontSize: 13, lineHeight: 18, marginBottom: 6 },
  insightAction: { fontSize: 13, lineHeight: 18 },
});
