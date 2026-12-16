import { useState } from 'react';
import { Bell, BellOff, Check, Plus, Repeat } from 'lucide-react-native';
import { StyleSheet, Text, View } from 'react-native';

import { Card, PressableScale } from '@/components';
import type { SubscriptionCandidate } from '@/features/insights/analyticsTypes';
import {
  RecurringFormSheet,
  type RecurringDraftSeed,
} from '@/features/recurring/RecurringFormSheet';
import {
  getScheduledSubscriptionIds,
  toggleSubscriptionReminder,
} from '@/lib/notifications/dailyPulse';
import { showToast } from '@/lib/toastStore';
import { formatCurrencyAmount, normalizeMerchantKey } from '@/lib/utils/date';
import { useTheme } from '@/theme';
import type { Category, CurrencyMeta, RecurringItem } from '@/types/finance';

export interface SubscriptionRadarCardProps {
  subscriptions: SubscriptionCandidate[];
  currency: CurrencyMeta;
  categories?: Category[];
  recurringItems?: RecurringItem[];
}

function formatNextDate(ms: number): string {
  return new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export function SubscriptionRadarCard({
  subscriptions,
  currency,
  categories = [],
  recurringItems = [],
}: SubscriptionRadarCardProps) {
  const { theme } = useTheme();
  const [reminderMap, setReminderMap] = useState<Record<string, string>>(() =>
    getScheduledSubscriptionIds()
  );
  const [confirmSeed, setConfirmSeed] = useState<RecurringDraftSeed | null>(null);

  const trackedNames = new Set(
    recurringItems.map((item) => normalizeMerchantKey(item.name))
  );

  const handleToggle = async (item: SubscriptionCandidate) => {
    try {
      const next = await toggleSubscriptionReminder(item, currency);
      setReminderMap({ ...next });
      const active = Boolean(next[item.id]);
      showToast({
        message: active
          ? `Reminder set for ${item.merchant} (${formatNextDate(item.nextExpectedDateMs)})`
          : `Reminder cleared for ${item.merchant}`,
        variant: 'success',
      });
    } catch (error: unknown) {
      const msg = error instanceof Error ? error.message : 'Unable to schedule reminder.';
      showToast({ message: msg, variant: 'danger' });
    }
  };

  return (
    <Card>
      <View style={styles.headerRow}>
        <View style={styles.titleRow}>
          <Repeat color={theme.colors.primary} size={16} strokeWidth={1.75} />
          <Text
            style={[
              styles.title,
              { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiBold },
            ]}
          >
            Subscription Radar
          </Text>
        </View>
        {subscriptions.length > 0 ? (
          <Text
            style={[
              styles.countLabel,
              { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiMedium },
            ]}
          >
            {subscriptions.length} detected
          </Text>
        ) : null}
      </View>

      {subscriptions.length === 0 ? (
        <View style={styles.emptyBox}>
          <Repeat color={theme.colors.textSecondary} size={20} strokeWidth={1.75} />
          <Text
            style={[
              styles.emptyText,
              { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular },
            ]}
          >
            Recurring bills and subscriptions appear once at least 2 matching cycles are logged.
          </Text>
        </View>
      ) : (
        <View style={styles.list}>
          {subscriptions.map((item, idx) => {
            const reminderActive = Boolean(reminderMap[item.id]);
            const isTracked = trackedNames.has(normalizeMerchantKey(item.merchant));
            return (
              <View
                key={item.id}
                style={[
                  styles.row,
                  idx > 0
                    ? { borderTopWidth: 1, borderTopColor: theme.colors.divider }
                    : undefined,
                ]}
              >
                <View style={styles.meta}>
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.merchant,
                      { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiSemiBold },
                    ]}
                  >
                    {item.merchant}
                  </Text>
                  <Text
                    style={[
                      styles.subtext,
                      { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular },
                    ]}
                  >
                    {item.cadence} · Next {formatNextDate(item.nextExpectedDateMs)}
                  </Text>
                </View>

                <Text
                  style={[
                    styles.amount,
                    { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.displayBold },
                  ]}
                >
                  {formatCurrencyAmount(
                    item.averageAmountMinor,
                    currency.symbol,
                    currency.minorMultiplier
                  )}
                </Text>

                <PressableScale
                  accessibilityLabel={
                    isTracked
                      ? `${item.merchant} tracked as recurring`
                      : `Confirm ${item.merchant} as recurring bill`
                  }
                  disabled={isTracked}
                  haptic="selection"
                  onPress={() =>
                    setConfirmSeed({
                      name: item.merchant,
                      amountMinor: item.averageAmountMinor,
                      type: 'expense',
                      categoryId: item.categoryId,
                      account: 'bank',
                      frequency: item.cadence === 'weekly' ? 'weekly' : 'monthly',
                      nextDueDate: new Date(item.nextExpectedDateMs),
                    })
                  }
                  style={[
                    styles.trackBtn,
                    {
                      backgroundColor: isTracked
                        ? theme.colors.surfaceSecondary
                        : theme.colors.primarySoft,
                      borderColor: isTracked ? theme.colors.border : theme.colors.primary,
                    },
                  ]}
                >
                  {isTracked ? (
                    <Check size={14} color={theme.colors.success} strokeWidth={2} />
                  ) : (
                    <Plus size={14} color={theme.colors.primary} strokeWidth={2} />
                  )}
                  <Text
                    style={[
                      styles.trackBtnText,
                      {
                        color: isTracked ? theme.colors.textSecondary : theme.colors.primary,
                        fontFamily: theme.fontFamilies.uiSemiBold,
                      },
                    ]}
                  >
                    {isTracked ? 'Added' : 'Track'}
                  </Text>
                </PressableScale>

                <PressableScale
                  accessibilityLabel={
                    reminderActive
                      ? `Disable reminder for ${item.merchant}`
                      : `Remind me before ${item.merchant}`
                  }
                  haptic="selection"
                  onPress={() => void handleToggle(item)}
                  style={[
                    styles.bellBtn,
                    {
                      backgroundColor: reminderActive
                        ? theme.colors.primarySoft
                        : theme.colors.surfaceSecondary,
                      borderColor: reminderActive ? theme.colors.primary : theme.colors.border,
                    },
                  ]}
                >
                  {reminderActive ? (
                    <Bell color={theme.colors.primary} size={17} strokeWidth={1.75} />
                  ) : (
                    <BellOff color={theme.colors.textSecondary} size={17} strokeWidth={1.75} />
                  )}
                </PressableScale>
              </View>
            );
          })}
        </View>
      )}

      <RecurringFormSheet
        categories={categories}
        currency={currency}
        onClose={() => setConfirmSeed(null)}
        seed={confirmSeed}
        title="Confirm Recurring Bill"
        visible={Boolean(confirmSeed)}
      />
    </Card>
  );
}

const styles = StyleSheet.create({
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  title: { fontSize: 15 },
  countLabel: { fontSize: 12, fontVariant: ['tabular-nums'] },
  list: { marginTop: 2 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    gap: 10,
  },
  meta: { flex: 1 },
  merchant: { fontSize: 14, marginBottom: 2 },
  subtext: { fontSize: 12, textTransform: 'capitalize' },
  amount: { fontSize: 14, fontVariant: ['tabular-nums'] },
  trackBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 10,
    minHeight: 38,
  },
  trackBtnText: { fontSize: 12 },
  bellBtn: {
    width: 48,
    height: 48,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyBox: {
    alignItems: 'center',
    paddingVertical: 18,
    gap: 8,
  },
  emptyText: {
    fontSize: 13,
    lineHeight: 19,
    textAlign: 'center',
  },
});
