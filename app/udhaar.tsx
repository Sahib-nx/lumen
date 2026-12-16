import { useMemo, useState } from 'react';
import { ScrollView, Share, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import {
  ArrowLeft,
  BookOpenCheck,
  MessageCircle,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react-native';

import {
  Card,
  EmptyState,
  ErrorBoundary,
  GlassHeader,
  OfflinePill,
  PressableScale,
  SyncingDot,
} from '@/components';
import { deleteDebt, restoreDebt, useDebts } from '@/features/debts/api';
import { DebtFormSheet } from '@/features/debts/DebtFormSheet';
import {
  buildUdhaarReminderMessage,
  computeUdhaarTotals,
  getDebtPaidMinor,
  getDebtPendingMinor,
  groupDebtsByPerson,
} from '@/features/debts/debtMath';
import { DebtPaymentSheet } from '@/features/debts/DebtPaymentSheet';
import { useProfile } from '@/features/profile/api';
import { useBreakpoint } from '@/hooks/useBreakpoint';
import { hapticLight } from '@/lib/haptics';
import { showToast } from '@/lib/toastStore';
import { formatCurrencyAmount, getDayKey } from '@/lib/utils/date';
import { useTheme } from '@/theme';
import { CURRENCY_MAP, type DebtEntry } from '@/types/finance';

function UdhaarContent() {
  const { theme } = useTheme();
  const router = useRouter();
  const { isTablet } = useBreakpoint();
  const { profile } = useProfile();
  const { debts, hasPendingWrites } = useDebts();
  const currency = CURRENCY_MAP[profile?.currency ?? 'INR'];

  const [formOpen, setFormOpen] = useState(false);
  const [editingDebt, setEditingDebt] = useState<DebtEntry | null>(null);
  const [paymentTarget, setPaymentTarget] = useState<DebtEntry | null>(null);

  const totals = useMemo(() => computeUdhaarTotals(debts), [debts]);
  const groups = useMemo(() => groupDebtsByPerson(debts), [debts]);

  const fmt = (minor: number) =>
    formatCurrencyAmount(minor, currency.symbol, currency.minorMultiplier);

  const openCreate = () => {
    setEditingDebt(null);
    setFormOpen(true);
  };

  const openEdit = (debt: DebtEntry) => {
    setEditingDebt(debt);
    setFormOpen(true);
  };

  const handleDelete = (debt: DebtEntry) => {
    deleteDebt(debt);
    showToast({
      message: `Deleted Udhaar entry for ${debt.person}`,
      variant: 'danger',
      actionLabel: 'Undo',
      onAction: () => restoreDebt(debt),
    });
  };

  const handleWhatsAppRemind = async (person: string, pendingMinor: number) => {
    void hapticLight();
    const message = buildUdhaarReminderMessage(person, pendingMinor, currency);
    try {
      await Share.share({ message });
    } catch {
      showToast({ message: 'Unable to open share sheet right now.', variant: 'danger' });
    }
  };

  return (
    <View style={[styles.flex, { backgroundColor: theme.colors.bg }]}>
      <GlassHeader
        leftAction={
          <PressableScale
            accessibilityLabel="Go back"
            onPress={() => router.back()}
            style={styles.iconBtn}
          >
            <ArrowLeft size={20} color={theme.colors.textPrimary} strokeWidth={1.75} />
          </PressableScale>
        }
        rightAction={
          <View style={styles.headerRight}>
            <SyncingDot visible={hasPendingWrites} />
            <PressableScale
              accessibilityLabel="Add Udhaar entry"
              onPress={openCreate}
              style={[
                styles.addBtn,
                { backgroundColor: theme.colors.primarySoft, borderColor: theme.colors.border },
              ]}
            >
              <Plus size={18} color={theme.colors.primary} strokeWidth={2} />
            </PressableScale>
          </View>
        }
        subtitle="Track money lent & borrowed · Not counted as spend"
        title="Udhaar Book"
      />
      <OfflinePill />

      <ScrollView
        contentContainerStyle={[styles.scroll, isTablet ? styles.tabletScroll : undefined]}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.summaryRow}>
          <Card style={styles.summaryCard}>
            <Text
              style={[
                styles.summaryLabel,
                { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiSemiBold },
              ]}
            >
              YOU WILL GET
            </Text>
            <Text
              style={[
                styles.summaryValue,
                { color: theme.colors.income, fontFamily: theme.fontFamilies.uiExtraBold },
              ]}
            >
              {fmt(totals.youWillGetMinor)}
            </Text>
          </Card>

          <Card style={styles.summaryCard}>
            <Text
              style={[
                styles.summaryLabel,
                { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiSemiBold },
              ]}
            >
              YOU OWE
            </Text>
            <Text
              style={[
                styles.summaryValue,
                {
                  color: totals.youOweMinor > 0 ? theme.colors.coral : theme.colors.textPrimary,
                  fontFamily: theme.fontFamilies.uiExtraBold,
                },
              ]}
            >
              {fmt(totals.youOweMinor)}
            </Text>
          </Card>
        </View>

        {groups.length === 0 ? (
          <Card>
            <EmptyState
              actionLabel="Add Udhaar Entry"
              icon={<BookOpenCheck size={22} color={theme.colors.primary} strokeWidth={1.75} />}
              message="Log money lent or borrowed, record part payments, and share polite reminders without touching spending or income."
              onAction={openCreate}
            />
          </Card>
        ) : (
          <View style={[styles.groupsGrid, isTablet ? styles.tabletGrid : undefined]}>
            {groups.map((group) => (
              <View key={group.key} style={isTablet ? styles.tabletCol : undefined}>
                <Card>
                  <View style={styles.personHeader}>
                    <View style={styles.personMeta}>
                      <Text
                        numberOfLines={1}
                        style={[
                          styles.personName,
                          { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiBold },
                        ]}
                      >
                        {group.person}
                      </Text>
                      <Text
                        style={[
                          styles.personSummary,
                          { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiMedium },
                        ]}
                      >
                        {group.theyOwePendingMinor === 0 && group.iOwePendingMinor === 0
                          ? 'All settled'
                          : group.netPendingMinor > 0
                            ? `Will get ${fmt(group.netPendingMinor)}`
                            : group.netPendingMinor < 0
                              ? `You owe ${fmt(Math.abs(group.netPendingMinor))}`
                              : `Get ${fmt(group.theyOwePendingMinor)} · Owe ${fmt(group.iOwePendingMinor)}`}
                      </Text>
                    </View>

                    {group.theyOwePendingMinor > 0 ? (
                      <PressableScale
                        accessibilityLabel={`Remind ${group.person} on WhatsApp`}
                        onPress={() => void handleWhatsAppRemind(group.person, group.theyOwePendingMinor)}
                        style={[
                          styles.remindBtn,
                          { backgroundColor: theme.colors.primarySoft, borderColor: theme.colors.border },
                        ]}
                      >
                        <MessageCircle size={14} color={theme.colors.primary} strokeWidth={1.75} />
                        <Text
                          style={[
                            styles.remindText,
                            { color: theme.colors.primary, fontFamily: theme.fontFamilies.uiSemiBold },
                          ]}
                        >
                          Remind on WhatsApp
                        </Text>
                      </PressableScale>
                    ) : null}
                  </View>

                  <View style={styles.entryList}>
                    {group.entries.map((debt, idx) => {
                      const paidMinor = getDebtPaidMinor(debt);
                      const pendingMinor = getDebtPendingMinor(debt);
                      const isTheyOwe = debt.direction === 'theyOwe';
                      const accountLabel = debt.account === 'cash' ? 'Cash' : 'Bank';

                      return (
                        <View
                          key={debt.id}
                          style={[
                            styles.entryBox,
                            idx > 0
                              ? { borderTopWidth: 1, borderTopColor: theme.colors.divider }
                              : undefined,
                          ]}
                        >
                          <View style={styles.entryTop}>
                            <View style={styles.entryMeta}>
                              <Text
                                style={[
                                  styles.entryTitle,
                                  { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiSemiBold },
                                ]}
                              >
                                {isTheyOwe ? 'Lent' : 'Borrowed'} {fmt(debt.amount)} · {accountLabel}
                              </Text>
                              <Text
                                style={[
                                  styles.entrySub,
                                  { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular },
                                ]}
                              >
                                {getDayKey(debt.date.toDate())}
                                {paidMinor > 0 ? ` · Paid ${fmt(paidMinor)}` : ''}
                                {debt.skipBalanceChange ? ' · Old debt' : ''}
                                {debt.note ? ` · ${debt.note}` : ''}
                              </Text>
                            </View>

                            <Text
                              style={[
                                styles.pendingAmt,
                                {
                                  color:
                                    pendingMinor === 0
                                      ? theme.colors.textMuted
                                      : isTheyOwe
                                        ? theme.colors.income
                                        : theme.colors.coral,
                                  fontFamily: theme.fontFamilies.uiBold,
                                },
                              ]}
                            >
                              {pendingMinor === 0 ? 'Settled' : `${fmt(pendingMinor)} left`}
                            </Text>
                          </View>

                          <View style={styles.entryActions}>
                            {pendingMinor > 0 ? (
                              <PressableScale
                                onPress={() => setPaymentTarget(debt)}
                                style={[
                                  styles.payBtn,
                                  {
                                    backgroundColor: theme.colors.surfaceSecondary,
                                    borderColor: theme.colors.border,
                                  },
                                ]}
                              >
                                <Text
                                  style={[
                                    styles.payBtnText,
                                    { color: theme.colors.primary, fontFamily: theme.fontFamilies.uiSemiBold },
                                  ]}
                                >
                                  {isTheyOwe ? 'Receive payment' : 'Record payment'}
                                </Text>
                              </PressableScale>
                            ) : null}

                            <PressableScale
                              accessibilityLabel={`Edit entry for ${debt.person}`}
                              onPress={() => openEdit(debt)}
                              style={[
                                styles.smallIconBtn,
                                { backgroundColor: theme.colors.surfaceSecondary, borderColor: theme.colors.border },
                              ]}
                            >
                              <Pencil size={14} color={theme.colors.textSecondary} strokeWidth={1.75} />
                            </PressableScale>

                            <PressableScale
                              accessibilityLabel={`Delete entry for ${debt.person}`}
                              onPress={() => handleDelete(debt)}
                              style={[
                                styles.smallIconBtn,
                                { backgroundColor: theme.colors.coralSoft, borderColor: theme.colors.coral },
                              ]}
                            >
                              <Trash2 size={14} color={theme.colors.coral} strokeWidth={1.75} />
                            </PressableScale>
                          </View>
                        </View>
                      );
                    })}
                  </View>
                </Card>
              </View>
            ))}
          </View>
        )}
      </ScrollView>

      <DebtFormSheet
        currency={currency}
        editingDebt={editingDebt}
        onClose={() => setFormOpen(false)}
        visible={formOpen}
      />

      <DebtPaymentSheet
        currency={currency}
        debt={paymentTarget}
        onClose={() => setPaymentTarget(null)}
        visible={Boolean(paymentTarget)}
      />
    </View>
  );
}

export default function UdhaarScreen() {
  return (
    <ErrorBoundary routeName="UdhaarBook">
      <UdhaarContent />
    </ErrorBoundary>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  iconBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  addBtn: {
    width: 40,
    height: 40,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scroll: { padding: 16, gap: 14, paddingBottom: 36 },
  tabletScroll: { maxWidth: 1080, width: '100%', alignSelf: 'center', paddingHorizontal: 28 },
  summaryRow: { flexDirection: 'row', gap: 12 },
  summaryCard: { flex: 1 },
  summaryLabel: { fontSize: 11, letterSpacing: 0.7 },
  summaryValue: { fontSize: 22, marginTop: 4, fontVariant: ['tabular-nums'] },
  groupsGrid: { gap: 12 },
  tabletGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  tabletCol: { width: '48.8%' },
  personHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' },
  personMeta: { flex: 1, gap: 2 },
  personName: { fontSize: 17 },
  personSummary: { fontSize: 13 },
  remindBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 10,
    minHeight: 36,
  },
  remindText: { fontSize: 12 },
  entryList: { marginTop: 10, gap: 10 },
  entryBox: { paddingTop: 10, gap: 8 },
  entryTop: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10 },
  entryMeta: { flex: 1, gap: 2 },
  entryTitle: { fontSize: 14 },
  entrySub: { fontSize: 12, lineHeight: 17 },
  pendingAmt: { fontSize: 14, fontVariant: ['tabular-nums'] },
  entryActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  payBtn: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 10,
    minHeight: 36,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  payBtnText: { fontSize: 12 },
  smallIconBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
