import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { ArrowLeft, Pause, Play, Plus, Repeat } from 'lucide-react-native';

import {
  Card,
  EmptyState,
  ErrorBoundary,
  GlassHeader,
  OfflinePill,
  PressableScale,
  SyncingDot,
} from '@/components';
import { useCategories } from '@/features/categories/api';
import { useProfile } from '@/features/profile/api';
import {
  toggleRecurringActive,
  useRecurringItems,
} from '@/features/recurring/api';
import { RecurringFormSheet } from '@/features/recurring/RecurringFormSheet';
import { showToast } from '@/lib/toastStore';
import { formatCurrencyAmount, getDayKey } from '@/lib/utils/date';
import { useTheme } from '@/theme';
import { CURRENCY_MAP, type RecurringItem } from '@/types/finance';

function RecurringScreenContent() {
  const { theme } = useTheme();
  const router = useRouter();
  const { profile } = useProfile();
  const { categories } = useCategories();
  const { items, hasPendingWrites } = useRecurringItems();
  const currency = CURRENCY_MAP[profile?.currency ?? 'INR'];

  const [sheetOpen, setSheetOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<RecurringItem | null>(null);

  const openCreate = () => {
    setEditingItem(null);
    setSheetOpen(true);
  };

  const openEdit = (item: RecurringItem) => {
    setEditingItem(item);
    setSheetOpen(true);
  };

  const handleToggleActive = (item: RecurringItem) => {
    toggleRecurringActive(item, currency.code);
    showToast({
      message: item.active ? `Paused ${item.name}` : `Resumed ${item.name}`,
      variant: 'info',
    });
  };

  return (
    <View style={[styles.flex, { backgroundColor: theme.colors.bg }]}>
      <GlassHeader
        leftAction={
          <PressableScale
            accessibilityLabel="Back to Settings"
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
              accessibilityLabel="Add recurring bill or income"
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
        subtitle="Bills & salary reminders (manual confirmation)"
        title="Recurring"
      />
      <OfflinePill />

      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        {items.length === 0 ? (
          <Card>
            <EmptyState
              actionLabel="Add Bill or Income"
              icon={<Repeat size={22} color={theme.colors.primary} strokeWidth={1.75} />}
              message="Add rent, utilities, subscriptions, or salary to adjust safe-to-spend and get 1-day reminders."
              onAction={openCreate}
            />
          </Card>
        ) : (
          <Card padded={false}>
            {items.map((item, idx) => {
              const cat = categories.find((c) => c.id === item.categoryId);
              const isIncome = item.type === 'income';
              const amtText = formatCurrencyAmount(
                item.amount,
                currency.symbol,
                currency.minorMultiplier
              );
              const dueKey = getDayKey(item.nextDueDate.toDate());
              const accountLabel = item.account === 'cash' ? 'Cash' : 'Bank';

              return (
                <View
                  key={item.id}
                  style={[
                    styles.row,
                    idx < items.length - 1
                      ? { borderBottomWidth: 1, borderBottomColor: theme.colors.divider }
                      : undefined,
                    !item.active ? { opacity: 0.6 } : undefined,
                  ]}
                >
                  <PressableScale onPress={() => openEdit(item)} style={styles.rowTap}>
                    <View
                      style={[styles.emojiBox, { backgroundColor: theme.colors.surfaceSecondary }]}
                    >
                      <Text style={styles.emoji}>{cat?.emoji ?? (isIncome ? '💼' : '🔁')}</Text>
                    </View>
                    <View style={styles.meta}>
                      <Text
                        numberOfLines={2}
                        style={[
                          styles.name,
                          { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiSemiBold },
                        ]}
                      >
                        {item.name}
                      </Text>
                      <Text
                        numberOfLines={2}
                        style={[
                          styles.sub,
                          { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular },
                        ]}
                      >
                        {item.frequency} · Next {dueKey} · {accountLabel}
                        {!item.active ? ' · Paused' : ''}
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
                  </PressableScale>

                  <PressableScale
                    accessibilityLabel={item.active ? `Pause ${item.name}` : `Resume ${item.name}`}
                    onPress={() => handleToggleActive(item)}
                    style={[
                      styles.pauseBtn,
                      { backgroundColor: theme.colors.surfaceSecondary, borderColor: theme.colors.border },
                    ]}
                  >
                    {item.active ? (
                      <Pause size={15} color={theme.colors.textSecondary} strokeWidth={1.75} />
                    ) : (
                      <Play size={15} color={theme.colors.primary} strokeWidth={1.75} />
                    )}
                  </PressableScale>
                </View>
              );
            })}
          </Card>
        )}
      </ScrollView>

      <RecurringFormSheet
        categories={categories}
        currency={currency}
        editingItem={editingItem}
        onClose={() => setSheetOpen(false)}
        visible={sheetOpen}
      />
    </View>
  );
}

export default function RecurringSettingsScreen() {
  return (
    <ErrorBoundary routeName="Recurring Settings">
      <RecurringScreenContent />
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
  scroll: { padding: 16, gap: 14, paddingBottom: 32, maxWidth: 760, width: '100%', alignSelf: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', paddingRight: 12 },
  rowTap: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14 },
  emojiBox: { width: 38, height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  emoji: { fontSize: 18 },
  meta: { flex: 1, minWidth: 0, gap: 2 },
  name: { fontSize: 15 },
  sub: { fontSize: 12, lineHeight: 16 },
  amount: { fontSize: 15, fontVariant: ['tabular-nums'], flexShrink: 0 },
  pauseBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
