import { AlertTriangle, Droplets, Sparkles } from 'lucide-react-native';
import { StyleSheet, Text, View } from 'react-native';

import { AppButton, Card } from '@/components';
import type {
  MoneyLeakReport,
  MonthEndForecast,
  WeeklyAiSummary,
} from '@/features/insights/analyticsTypes';
import { InsightBodyBlock } from '@/features/insights/InsightBodyBlock';
import { formatCurrencyAmount } from '@/lib/utils/date';
import { useTheme } from '@/theme';
import type { CurrencyMeta } from '@/types/finance';

export interface AiForecastAndLeaksSectionProps {
  weeklySummary: WeeklyAiSummary;
  weeklyLoading: boolean;
  weeklyError: string | null;
  hasGeminiKey: boolean;
  onRefreshWeekly: () => void;
  forecast: MonthEndForecast;
  leaks: MoneyLeakReport;
  currency: CurrencyMeta;
}

export function AiForecastAndLeaksSection({
  weeklySummary,
  weeklyLoading,
  weeklyError,
  hasGeminiKey,
  onRefreshWeekly,
  forecast,
  leaks,
  currency,
}: AiForecastAndLeaksSectionProps) {
  const { theme } = useTheme();
  const fmt = (minor: number) =>
    formatCurrencyAmount(minor, currency.symbol, currency.minorMultiplier);

  return (
    <View style={styles.stack}>
      <Card variant="ai">
        <View style={styles.headerRow}>
          <View style={styles.titleRow}>
            <View
              style={[
                styles.aiDot,
                {
                  backgroundColor:
                    weeklySummary.source === 'ai'
                      ? theme.colors.aiYellow
                      : theme.colors.primary,
                },
              ]}
            />
            <Sparkles
              color={
                weeklySummary.source === 'ai' ? theme.colors.aiText : theme.colors.primary
              }
              size={16}
              strokeWidth={1.75}
            />
            <View style={styles.titleMeta}>
              <Text
                style={[
                  styles.cardTitle,
                  { color: theme.colors.aiText, fontFamily: theme.fontFamilies.uiBold },
                ]}
              >
                Weekly Luma Briefing · {weeklySummary.weekKey}
              </Text>
              <Text
                maxFontSizeMultiplier={2}
                style={[
                  styles.sourceLabel,
                  { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiMedium },
                ]}
              >
                {weeklySummary.source === 'ai'
                  ? 'Gemini AI explanation (cached this week)'
                  : 'On-device calculation'}
              </Text>
            </View>
          </View>
          {hasGeminiKey ? (
            <View style={styles.inlineBtnWrap}>
              <AppButton
                label={weeklySummary.source === 'ai' ? 'Refresh' : 'Ask Luma'}
                onPress={onRefreshWeekly}
                state={weeklyLoading ? 'loading' : 'idle'}
                style={styles.inlineBtn}
                variant="ghost"
              />
            </View>
          ) : null}
        </View>
        {weeklyError ? (
          <View
            style={[
              styles.errorBanner,
              theme.isDark ? { backgroundColor: theme.colors.coral } : undefined,
            ]}
          >
            <Text
              maxFontSizeMultiplier={2}
              style={[
                styles.errorText,
                {
                  color: theme.isDark ? theme.colors.textPrimary : theme.colors.coral,
                  fontFamily: theme.fontFamilies.uiMedium,
                },
              ]}
            >
              {weeklyError}
            </Text>
          </View>
        ) : null}
        <InsightBodyBlock
          action={weeklySummary.action}
          observation={weeklySummary.observation}
          whyItMatters={weeklySummary.whyItMatters}
        />
      </Card>

      <Card variant="ai">
        <View style={styles.headerRow}>
          <View style={styles.titleRow}>
            <View
              style={[
                styles.aiDot,
                {
                  backgroundColor: forecast.isOverBudget
                    ? theme.colors.coral
                    : theme.colors.aiYellow,
                },
              ]}
            />
            <AlertTriangle
              color={
                forecast.isOverBudget
                  ? theme.isDark
                    ? theme.colors.textPrimary
                    : theme.colors.coral
                  : theme.colors.aiText
              }
              size={16}
              strokeWidth={1.75}
            />
            <View style={styles.titleMeta}>
              <Text
                maxFontSizeMultiplier={2}
                style={[
                  styles.cardTitle,
                  {
                    color:
                      forecast.isOverBudget && !theme.isDark
                        ? theme.colors.coral
                        : theme.colors.aiText,
                    fontFamily: theme.fontFamilies.uiBold,
                  },
                ]}
              >
                Month-End Forecast
              </Text>
              <Text
                maxFontSizeMultiplier={2}
                style={[
                  styles.sourceLabel,
                  { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiMedium },
                ]}
              >
                On-device calculation
              </Text>
            </View>
          </View>
          {forecast.projectedSpendMinor > 0 ? (
            <View
              style={
                forecast.isOverBudget && theme.isDark
                  ? [styles.overPill, { backgroundColor: theme.colors.coral }]
                  : undefined
              }
            >
              <Text
                maxFontSizeMultiplier={2}
                style={[
                  styles.tabularFigure,
                  {
                    color:
                      forecast.isOverBudget && !theme.isDark
                        ? theme.colors.coral
                        : theme.colors.textPrimary,
                    fontFamily: theme.fontFamilies.displayBold,
                  },
                ]}
              >
                {fmt(forecast.projectedSpendMinor)}
              </Text>
            </View>
          ) : null}
        </View>
        <InsightBodyBlock
          action={forecast.action}
          observation={forecast.observation}
          whyItMatters={forecast.whyItMatters}
        />
      </Card>

      <Card variant="ai">
        <View style={styles.headerRow}>
          <View style={styles.titleRow}>
            <View style={[styles.aiDot, { backgroundColor: theme.colors.aiYellow }]} />
            <Droplets color={theme.colors.aiText} size={16} strokeWidth={1.75} />
            <View style={styles.titleMeta}>
              <Text
                style={[
                  styles.cardTitle,
                  { color: theme.colors.aiText, fontFamily: theme.fontFamilies.uiBold },
                ]}
              >
                Money Leaks Radar
              </Text>
              <Text
                maxFontSizeMultiplier={2}
                style={[
                  styles.sourceLabel,
                  { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiMedium },
                ]}
              >
                On-device rule scan
              </Text>
            </View>
          </View>
          {leaks.hasLeaks ? (
            <Text
              style={[
                styles.tabularFigure,
                { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.displayBold },
              ]}
            >
              {fmt(leaks.totalLeakMinor)}
            </Text>
          ) : null}
        </View>
        <InsightBodyBlock
          action={leaks.action}
          observation={leaks.observation}
          whyItMatters={leaks.whyItMatters}
        />
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: 12 },
  headerRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
    gap: 8,
  },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1, minWidth: 160 },
  titleMeta: { flex: 1, minWidth: 0 },
  aiDot: { width: 8, height: 8, borderRadius: 4 },
  cardTitle: { fontSize: 14, flexShrink: 1 },
  sourceLabel: { fontSize: 11, lineHeight: 15, marginTop: 1 },
  inlineBtnWrap: { flexShrink: 0 },
  inlineBtn: { minHeight: 36, paddingHorizontal: 10 },
  tabularFigure: { fontSize: 15, fontVariant: ['tabular-nums'] },
  errorText: { fontSize: 12, marginBottom: 4 },
  errorBanner: { borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4, marginBottom: 6 },
  overPill: { borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3 },
});
