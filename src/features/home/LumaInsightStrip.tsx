import { useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { ArrowRight, Sparkles } from 'lucide-react-native';

import { Card, PressableScale } from '@/components';
import { useTheme } from '@/theme';
import type { Budget, Category, CurrencyMeta, MonthlySummary } from '@/types/finance';

import { buildLumaInsights } from './lumaInsights';

export { buildLumaInsights, type LumaInsightItem } from './lumaInsights';

export interface LumaInsightStripProps {
  currentSummary: MonthlySummary;
  prevSummary: MonthlySummary;
  budgets: readonly Budget[];
  categories: readonly Category[];
  currency: CurrencyMeta;
  budgetMinor: number;
  onAskLuma: () => void;
}

export function LumaInsightStrip({
  currentSummary,
  prevSummary,
  budgets,
  categories,
  currency,
  budgetMinor,
  onAskLuma,
}: LumaInsightStripProps) {
  const { theme } = useTheme();
  const primaryInsight = useMemo(
    () =>
      buildLumaInsights({
        currentSummary,
        prevSummary,
        budgets,
        categories,
        currency,
        budgetMinor,
      })[0],
    [budgetMinor, budgets, categories, currency, currentSummary, prevSummary]
  );

  if (!primaryInsight) {
    return null;
  }

  return (
    <PressableScale accessibilityLabel="Open Luma AI insights" onPress={onAskLuma}>
      <Card variant="ai">
        <View style={styles.headerRow}>
          <View style={styles.badge}>
            <View style={[styles.aiDot, { backgroundColor: theme.colors.aiYellow }]}>
              <Sparkles size={12} color="#14302E" strokeWidth={2} />
            </View>
            <Text style={[styles.badgeLabel, { color: theme.colors.aiText, fontFamily: theme.fontFamilies.uiBold }]}>
              LUMA AI INSIGHT
            </Text>
          </View>
          <ArrowRight size={16} color={theme.colors.textSecondary} strokeWidth={1.75} />
        </View>
        <Text style={[styles.observation, { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiSemiBold }]}>
          {primaryInsight.observation}
        </Text>
        <Text style={[styles.action, { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular }]}>
          {primaryInsight.action}
        </Text>
      </Card>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  aiDot: { width: 22, height: 22, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  badgeLabel: { fontSize: 11, letterSpacing: 0.7 },
  observation: { fontSize: 14, lineHeight: 20, marginBottom: 4 },
  action: { fontSize: 13, lineHeight: 18 },
});
