import { StyleSheet, Text, View } from 'react-native';
import { CalendarClock, Check, SkipForward } from 'lucide-react-native';

import { Card, PressableScale } from '@/components';
import { markRecurringPaid, skipRecurringOccurrence } from '@/features/recurring/api';
import { showToast } from '@/lib/toastStore';
import { formatCurrencyAmount, getDayKey } from '@/lib/utils/date';
import { useTheme } from '@/theme';
import type { Category, CurrencyMeta, RecurringItem } from '@/types/finance';

export interface DueRecurringCardProps {
  items: RecurringItem[];
  categories: Category[];
  currency: CurrencyMeta;
}

function formatDueText(dueDate: Date, now: Date = new Date()): string {
  const dueKey = getDayKey(dueDate);
  const todayKey = getDayKey(now);
  if (dueKey === todayKey) {
    return 'Due today';
  }
  const label = dueDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  return dueKey < todayKey ? `Overdue · ${label}` : `Due ${label}`;
}

export function DueRecurringCard({ items, categories, currency }: DueRecurringCardProps) {
  const { theme } = useTheme();

  if (items.length === 0) {
    return null;
  }

  const handleConfirm = (item: RecurringItem) => {
    const ok = markRecurringPaid(item, currency.code);
    if (!ok) {
      return;
    }
    const amt = formatCurrencyAmount(item.amount, currency.symbol, currency.minorMultiplier);
    showToast({
      message:
        item.type === 'income'
          ? `Recorded ${amt} received for ${item.name}`
          : `Marked ${item.name} (${amt}) as paid`,
      variant: 'success',
    });
  };

  const handleSkip = (item: RecurringItem) => {
    skipRecurringOccurrence(item, currency.code);
    showToast({ message: `Skipped this cycle for ${item.name}`, variant: 'info' });
  };

  return (
    <Card>
      <View style={styles.header}>
        <CalendarClock size={16} color={theme.colors.accent} strokeWidth={1.75} />
        <Text
          style={[
            styles.title,
            { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiBold },
          ]}
        >
          Due Bills & Income
        </Text>
        <Text
          style={[
            styles.count,
            { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiMedium },
          ]}
        >
          {items.length} due
        </Text>
      </View>

      <View style={styles.list}>
        {items.map((item, idx) => {
          const cat = categories.find((c) => c.id === item.categoryId);
          const dueDate = item.nextDueDate.toDate();
          const isIncome = item.type === 'income';
          const amtText = formatCurrencyAmount(
            item.amount,
            currency.symbol,
            currency.minorMultiplier
          );
          const accountLabel = item.account === 'cash' ? 'Cash' : 'Bank';

          return (
            <View
              key={item.id}
              style={[
                styles.rowWrap,
                idx > 0 ? { borderTopWidth: 1, borderTopColor: theme.colors.divider } : undefined,
              ]}
            >
              <View style={styles.topRow}>
                <View style={[styles.emojiTile, { backgroundColor: theme.colors.surfaceSecondary }]}>
                  <Text style={styles.emoji}>{cat?.emoji ?? (isIncome ? '💼' : '🔁')}</Text>
                </View>
                <View style={styles.meta}>
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.itemName,
                      { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiSemiBold },
                    ]}
                  >
                    {item.name}
                  </Text>
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.itemSub,
                      { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular },
                    ]}
                  >
                    {formatDueText(dueDate)} · {item.frequency} · {accountLabel}
                  </Text>
                </View>
                <Text
                  style={[
                    styles.amount,
                    {
                      color: isIncome ? theme.colors.income : theme.colors.textPrimary,
                      fontFamily: theme.fontFamilies.uiBold,
                    },
                  ]}
                >
                  {isIncome ? '+' : '-'}
                  {amtText}
                </Text>
              </View>

              <View style={styles.actionsRow}>
                <PressableScale
                  accessibilityLabel={isIncome ? `Mark ${item.name} as received` : `Mark ${item.name} as paid`}
                  haptic="light"
                  onPress={() => handleConfirm(item)}
                  style={[
                    styles.primaryAction,
                    { backgroundColor: theme.colors.primarySoft, borderColor: theme.colors.primary },
                  ]}
                >
                  <Check size={14} color={theme.colors.primary} strokeWidth={2} />
                  <Text
                    style={[
                      styles.actionText,
                      { color: theme.colors.primary, fontFamily: theme.fontFamilies.uiSemiBold },
                    ]}
                  >
                    {isIncome ? 'Mark as received' : 'Mark as paid'}
                  </Text>
                </PressableScale>

                <PressableScale
                  accessibilityLabel={`Skip ${item.name}`}
                  haptic="selection"
                  onPress={() => handleSkip(item)}
                  style={[
                    styles.skipAction,
                    { backgroundColor: theme.colors.surfaceSecondary, borderColor: theme.colors.border },
                  ]}
                >
                  <SkipForward size={14} color={theme.colors.textSecondary} strokeWidth={1.75} />
                  <Text
                    style={[
                      styles.actionText,
                      { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiMedium },
                    ]}
                  >
                    Skip
                  </Text>
                </PressableScale>
              </View>
            </View>
          );
        })}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 },
  title: { fontSize: 15, flex: 1 },
  count: { fontSize: 12 },
  list: { gap: 10 },
  rowWrap: { paddingTop: 10, gap: 10 },
  topRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  emojiTile: { width: 38, height: 38, borderRadius: 11, alignItems: 'center', justifyContent: 'center' },
  emoji: { fontSize: 18 },
  meta: { flex: 1, gap: 2 },
  itemName: { fontSize: 14 },
  itemSub: { fontSize: 12 },
  amount: { fontSize: 15, fontVariant: ['tabular-nums'] },
  actionsRow: { flexDirection: 'row', gap: 8 },
  primaryAction: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderWidth: 1,
    borderRadius: 12,
    minHeight: 40,
    paddingHorizontal: 12,
  },
  skipAction: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    borderWidth: 1,
    borderRadius: 12,
    minHeight: 40,
    paddingHorizontal: 14,
  },
  actionText: { fontSize: 13 },
});
