import { StyleSheet, Text, View } from 'react-native';

import { AnimatedNumber, Card, ProgressRing, Skeleton } from '@/components';
import { formatCurrencyAmount } from '@/lib/utils/date';
import { useTheme } from '@/theme';
import type { CurrencyMeta } from '@/types/finance';

export interface HomeHeroCardProps {
  loading: boolean;
  currency: CurrencyMeta;
  safeDailyMajor: number;
  daysLeft: number;
  spentMinor: number;
  leftMinor: number;
  budgetMinor: number;
  progress: number;
}

export function HomeHeroCard({
  loading,
  currency,
  safeDailyMajor,
  daysLeft,
  spentMinor,
  leftMinor,
  budgetMinor,
  progress,
}: HomeHeroCardProps) {
  const { theme } = useTheme();

  return (
    <Card variant="hero">
      {loading ? (
        <View style={styles.skeletonCol}>
          <Skeleton borderRadius={10} height={14} width="45%" />
          <Skeleton borderRadius={16} height={46} width="65%" />
          <Skeleton borderRadius={12} height={14} width="80%" />
        </View>
      ) : (
        <>
          <View style={styles.heroRow}>
            <View style={styles.heroNumbers}>
              <Text
                style={[
                  styles.eyebrow,
                  { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiMedium },
                ]}
              >
                SAFE TO SPEND TODAY
              </Text>
              <AnimatedNumber prefix={currency.symbol} value={safeDailyMajor} />
              <Text
                style={[
                  styles.heroSub,
                  { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular },
                ]}
              >
                {daysLeft} {daysLeft === 1 ? 'day' : 'days'} left this month
              </Text>
            </View>
            <ProgressRing
              centerLabel={`${Math.min(999, Math.round(progress * 100))}%`}
              centerSublabel="Budget"
              colorMode="health"
              progress={progress}
              size={100}
            />
          </View>

          <View style={[styles.statsBar, { borderTopColor: theme.colors.glassBorder }]}>
            <View style={styles.statCell}>
              <Text
                style={[
                  styles.statLabel,
                  { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiMedium },
                ]}
              >
                Spent this month
              </Text>
              <Text
                style={[
                  styles.statVal,
                  { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.displaySemiBold },
                ]}
              >
                {formatCurrencyAmount(spentMinor, currency.symbol, currency.minorMultiplier)}
              </Text>
            </View>
            <View style={styles.statCell}>
              <Text
                style={[
                  styles.statLabel,
                  { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiMedium },
                ]}
              >
                Left to spend
              </Text>
              <Text
                style={[
                  styles.statVal,
                  { color: theme.colors.accent, fontFamily: theme.fontFamilies.displaySemiBold },
                ]}
              >
                {budgetMinor > 0
                  ? formatCurrencyAmount(leftMinor, currency.symbol, currency.minorMultiplier)
                  : 'Set budget'}
              </Text>
            </View>
          </View>
        </>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  skeletonCol: { gap: 10 },
  heroRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 16 },
  heroNumbers: { flex: 1, gap: 4 },
  eyebrow: { fontSize: 12, letterSpacing: 0.8 },
  heroSub: { fontSize: 13 },
  statsBar: { flexDirection: 'row', borderTopWidth: 1, marginTop: 16, paddingTop: 14, gap: 16 },
  statCell: { flex: 1, gap: 3 },
  statLabel: { fontSize: 12 },
  statVal: { fontSize: 18, fontVariant: ['tabular-nums'] },
});
