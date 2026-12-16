import { StyleSheet, Text, View } from 'react-native';
import { ArrowLeftRight, Landmark, Pencil, Wallet } from 'lucide-react-native';

import { Card, PressableScale } from '@/components';
import { formatCurrencyAmount } from '@/lib/utils/date';
import { useTheme } from '@/theme';
import type { AccountBalances, CurrencyMeta } from '@/types/finance';

export interface AccountBalancesCardProps {
  balances?: AccountBalances;
  currency: CurrencyMeta;
  onEditBalances: () => void;
  onMoveMoney: () => void;
}

export function AccountBalancesCard({
  balances,
  currency,
  onEditBalances,
  onMoveMoney,
}: AccountBalancesCardProps) {
  const { theme } = useTheme();
  const hasBalances = Boolean(balances);
  const bankMinor = balances?.bank ?? 0;
  const cashMinor = balances?.cash ?? 0;
  const totalMinor = bankMinor + cashMinor;

  const fmt = (minor: number) =>
    formatCurrencyAmount(minor, currency.symbol, currency.minorMultiplier);

  if (!hasBalances) {
    return (
      <Card>
        <View style={styles.emptyRow}>
          <View style={styles.emptyMeta}>
            <Text
              style={[
                styles.emptyTitle,
                { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiSemiBold },
              ]}
            >
              Track Bank & Cash
            </Text>
            <Text
              style={[
                styles.emptySub,
                { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular },
              ]}
            >
              Add your starting Bank and Cash amounts to see live balances.
            </Text>
          </View>
          <PressableScale
            accessibilityLabel="Set Bank and Cash balances"
            onPress={onEditBalances}
            style={[styles.setupBtn, { backgroundColor: theme.colors.primarySoft, borderColor: theme.colors.border }]}
          >
            <Text style={[styles.setupBtnText, { color: theme.colors.primary, fontFamily: theme.fontFamilies.uiSemiBold }]}>
              Set up
            </Text>
          </PressableScale>
        </View>
      </Card>
    );
  }

  return (
    <Card>
      <View style={styles.topRow}>
        <View>
          <Text
            style={[
              styles.eyebrow,
              { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiSemiBold },
            ]}
          >
            TOTAL BALANCE
          </Text>
          <Text
            style={[
              styles.totalValue,
              { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiExtraBold },
            ]}
          >
            {fmt(totalMinor)}
          </Text>
        </View>

        <View style={styles.actionRow}>
          <PressableScale
            accessibilityLabel="Move money between Bank and Cash"
            onPress={onMoveMoney}
            style={[
              styles.pillBtn,
              { backgroundColor: theme.colors.primarySoft, borderColor: theme.colors.border },
            ]}
          >
            <ArrowLeftRight size={14} color={theme.colors.primary} strokeWidth={1.75} />
            <Text
              style={[
                styles.pillBtnText,
                { color: theme.colors.primary, fontFamily: theme.fontFamilies.uiSemiBold },
              ]}
            >
              Move
            </Text>
          </PressableScale>
          <PressableScale
            accessibilityLabel="Edit Bank and Cash balances"
            onPress={onEditBalances}
            style={[
              styles.iconBtn,
              { backgroundColor: theme.colors.surfaceSecondary, borderColor: theme.colors.border },
            ]}
          >
            <Pencil size={14} color={theme.colors.textSecondary} strokeWidth={1.75} />
          </PressableScale>
        </View>
      </View>

      <View style={[styles.splitRow, { borderTopColor: theme.colors.divider }]}>
        <View style={styles.accountCol}>
          <View style={styles.accountLabelRow}>
            <Landmark size={14} color={theme.colors.primary} strokeWidth={1.75} />
            <Text
              style={[
                styles.accountLabel,
                { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiMedium },
              ]}
            >
              Bank
            </Text>
          </View>
          <Text
            style={[
              styles.accountValue,
              { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiBold },
            ]}
          >
            {fmt(bankMinor)}
          </Text>
        </View>

        <View style={[styles.dividerVert, { backgroundColor: theme.colors.divider }]} />

        <View style={styles.accountCol}>
          <View style={styles.accountLabelRow}>
            <Wallet size={14} color={theme.colors.accent} strokeWidth={1.75} />
            <Text
              style={[
                styles.accountLabel,
                { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiMedium },
              ]}
            >
              Cash
            </Text>
          </View>
          <Text
            style={[
              styles.accountValue,
              { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiBold },
            ]}
          >
            {fmt(cashMinor)}
          </Text>
        </View>
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  emptyRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  emptyMeta: { flex: 1, gap: 2 },
  emptyTitle: { fontSize: 15 },
  emptySub: { fontSize: 12, lineHeight: 17 },
  setupBtn: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, minHeight: 40, justifyContent: 'center' },
  setupBtnText: { fontSize: 13 },
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  eyebrow: { fontSize: 11, letterSpacing: 0.8 },
  totalValue: { fontSize: 22, marginTop: 2, fontVariant: ['tabular-nums'] },
  actionRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  pillBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 12,
    minHeight: 38,
  },
  pillBtnText: { fontSize: 12 },
  iconBtn: {
    width: 38,
    height: 38,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  splitRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderTopWidth: 1,
    marginTop: 12,
    paddingTop: 12,
    gap: 12,
  },
  accountCol: { flex: 1, gap: 3 },
  accountLabelRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  accountLabel: { fontSize: 12 },
  accountValue: { fontSize: 16, fontVariant: ['tabular-nums'] },
  dividerVert: { width: 1, height: 28 },
});
