import { BookOpen, CalendarHeart, ChevronLeft, ChevronRight, MessageSquareText, Scale } from 'lucide-react-native';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';

import { AppButton, GlassHeader, OfflinePill, PressableScale } from '@/components';
import { useCategories } from '@/features/categories/api';
import { AiForecastAndLeaksSection } from '@/features/insights/AiForecastAndLeaksSection';
import { FutureYouCard } from '@/features/insights/FutureYouCard';
import { GoalsCard } from '@/features/insights/GoalsCard';
import { MoodInsightsCard } from '@/features/insights/MoodInsightsCard';
import { SpendingChartsCard } from '@/features/insights/SpendingChartsCard';
import { SubscriptionRadarCard } from '@/features/insights/SubscriptionRadarCard';
import { useInsightsController } from '@/features/insights/useInsightsController';
import { useRecurringItems } from '@/features/recurring/api';
import { useBreakpoint } from '@/hooks/useBreakpoint';
import { formatMonthLabel } from '@/lib/utils/date';
import { useTheme } from '@/theme';

export default function InsightsScreen() {
  const { theme } = useTheme();
  const { isTablet } = useBreakpoint();
  const router = useRouter();
  const ctrl = useInsightsController();
  const { categories } = useCategories();
  const { items: recurringItems } = useRecurringItems();

  return (
    <View style={[styles.flex, { backgroundColor: theme.colors.bg }]}>
      <GlassHeader
        rightAction={
          <View style={styles.monthSwitcher}>
            <PressableScale
              accessibilityLabel="Previous month"
              haptic="selection"
              onPress={ctrl.goPrevMonth}
              style={[styles.monthBtn, { borderColor: theme.colors.border }]}
            >
              <ChevronLeft color={theme.colors.textPrimary} size={18} strokeWidth={1.75} />
            </PressableScale>
            <Text
              style={[
                styles.monthLabel,
                { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiSemiBold },
              ]}
            >
              {formatMonthLabel(ctrl.selectedMonth)}
            </Text>
            <PressableScale
              accessibilityLabel="Next month"
              disabled={!ctrl.canGoNext}
              haptic="selection"
              onPress={ctrl.goNextMonth}
              style={[
                styles.monthBtn,
                { borderColor: theme.colors.border, opacity: ctrl.canGoNext ? 1 : 0.4 },
              ]}
            >
              <ChevronRight color={theme.colors.textPrimary} size={18} strokeWidth={1.75} />
            </PressableScale>
          </View>
        }
        subtitle="Luma Analytics & Simulator"
        title="Insights"
      />
      <OfflinePill />

      <ScrollView
        contentContainerStyle={[styles.scrollContent, isTablet ? styles.tabletScroll : undefined]}
        showsVerticalScrollIndicator={false}
      >
        <View style={[styles.grid, isTablet ? styles.tabletGrid : undefined]}>
          <View style={[styles.col, isTablet ? styles.tabletCol : undefined]}>
            <SpendingChartsCard
              comparison={ctrl.comparison}
              currency={ctrl.currency}
              dailySeries={ctrl.dailySeries}
              slices={ctrl.slices}
            />
            <FutureYouCard
              currency={ctrl.currency}
              discretionarySpendMinor={ctrl.discretionaryMinor}
            />
          </View>

          <View style={[styles.col, isTablet ? styles.tabletCol : undefined]}>
            <AiForecastAndLeaksSection
              currency={ctrl.currency}
              forecast={ctrl.forecast}
              hasGeminiKey={ctrl.hasGeminiKey}
              leaks={ctrl.leaks}
              onRefreshWeekly={() => void ctrl.handleRefreshWeekly()}
              weeklyError={ctrl.weeklyError}
              weeklyLoading={ctrl.weeklyLoading}
              weeklySummary={ctrl.weeklySummary}
            />
            <MoodInsightsCard report={ctrl.moodReport} />
            <GoalsCard currency={ctrl.currency} />
            <SubscriptionRadarCard
              categories={categories}
              currency={ctrl.currency}
              recurringItems={recurringItems}
              subscriptions={ctrl.subscriptions}
            />
            <View style={styles.toolsRow}>
              <View style={styles.toolBtnWrap}>
                <AppButton
                  fullWidth
                  icon={<Scale color={theme.colors.textPrimary} size={16} strokeWidth={1.75} />}
                  label="Should I buy this?"
                  onPress={() => router.push('/purchase-check')}
                  variant="secondary"
                />
              </View>
              <View style={styles.toolBtnWrap}>
                <AppButton
                  fullWidth
                  icon={<CalendarHeart color={theme.colors.textPrimary} size={16} strokeWidth={1.75} />}
                  label="Season Planner"
                  onPress={() => router.push('/season-planner')}
                  variant="secondary"
                />
              </View>
            </View>
            <AppButton
              fullWidth
              icon={<BookOpen color={theme.colors.textPrimary} size={16} strokeWidth={1.75} />}
              label="My Price Book"
              onPress={() => router.push('/price-book')}
              variant="secondary"
            />
            <AppButton
              fullWidth
              icon={<MessageSquareText color={theme.colors.onPrimary} size={16} strokeWidth={1.75} />}
              label="Ask Luma Coach"
              onPress={() => router.navigate('/(tabs)/coach')}
              variant="primary"
            />
          </View>
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  monthSwitcher: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  monthBtn: {
    width: 48,
    height: 48,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  monthLabel: { fontSize: 13, minWidth: 74, textAlign: 'center' },
  scrollContent: { padding: 16, gap: 14, paddingBottom: 32 },
  tabletScroll: { paddingHorizontal: 28, maxWidth: 1120, width: '100%', alignSelf: 'center' },
  grid: { gap: 14 },
  tabletGrid: { flexDirection: 'row', alignItems: 'flex-start' },
  col: { gap: 14, minWidth: 0 },
  tabletCol: { flex: 1, minWidth: 0 },
  toolsRow: { flexDirection: 'row', gap: 10 },
  toolBtnWrap: { flex: 1, minWidth: 0 },
});
