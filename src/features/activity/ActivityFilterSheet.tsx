import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { ChevronLeft, ChevronRight } from 'lucide-react-native';

import { AppButton, BottomSheet, Chip, PressableScale } from '@/components';
import { formatMonthLabel, getMonthKey, shiftMonthKey } from '@/lib/utils/date';
import { useTheme } from '@/theme';
import type { Category, TransactionType } from '@/types/finance';

export type DateRangePreset = 'month' | '7d' | '14d';

export interface ActivityFilterState {
  month: string;
  rangePreset: DateRangePreset;
  type: TransactionType | 'all';
  categoryId?: string;
}

export interface ActivityFilterSheetProps {
  visible: boolean;
  onClose: () => void;
  filters: ActivityFilterState;
  onChangeFilters: (next: ActivityFilterState) => void;
  categories: Category[];
}

export function ActivityFilterSheet({
  visible,
  onClose,
  filters,
  onChangeFilters,
  categories,
}: ActivityFilterSheetProps) {
  const { theme } = useTheme();

  const handleReset = () => {
    onChangeFilters({
      month: getMonthKey(),
      rangePreset: 'month',
      type: 'all',
      categoryId: undefined,
    });
    onClose();
  };

  return (
    <BottomSheet onClose={onClose} title="Filter Activity" visible={visible}>
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false} style={styles.maxHeight}>
        <View style={styles.section}>
          <Text style={[styles.label, { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiMedium }]}>
            MONTH & DATE RANGE
          </Text>
          <View style={styles.monthRow}>
            <PressableScale
              accessibilityLabel="Previous month"
              haptic="selection"
              onPress={() =>
                onChangeFilters({
                  ...filters,
                  month: shiftMonthKey(filters.month, -1),
                  rangePreset: 'month',
                })
              }
              style={[styles.monthBtn, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}
            >
              <ChevronLeft size={18} color={theme.colors.textPrimary} strokeWidth={1.75} />
            </PressableScale>
            <Text style={[styles.monthTitle, { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.displaySemiBold }]}>
              {formatMonthLabel(filters.month)}
            </Text>
            <PressableScale
              accessibilityLabel="Next month"
              haptic="selection"
              onPress={() =>
                onChangeFilters({
                  ...filters,
                  month: shiftMonthKey(filters.month, 1),
                  rangePreset: 'month',
                })
              }
              style={[styles.monthBtn, { backgroundColor: theme.colors.surface, borderColor: theme.colors.border }]}
            >
              <ChevronRight size={18} color={theme.colors.textPrimary} strokeWidth={1.75} />
            </PressableScale>
          </View>

          <View style={styles.chipsWrap}>
            {(
              [
                { key: 'month', label: 'Full Month' },
                { key: '7d', label: 'Last 7 Days' },
                { key: '14d', label: 'Last 14 Days' },
              ] as const
            ).map((preset) => (
              <Chip
                key={preset.key}
                label={preset.label}
                onPress={() =>
                  onChangeFilters({
                    ...filters,
                    month: preset.key === 'month' ? filters.month : getMonthKey(),
                    rangePreset: preset.key,
                  })
                }
                selected={filters.rangePreset === preset.key}
              />
            ))}
          </View>
        </View>

        <View style={styles.section}>
          <Text style={[styles.label, { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiMedium }]}>
            TYPE
          </Text>
          <View style={styles.chipsWrap}>
            {(['all', 'expense', 'income', 'transfer'] as const).map((t) => (
              <Chip
                key={t}
                label={
                  t === 'all'
                    ? 'All'
                    : t === 'expense'
                      ? 'Expenses'
                      : t === 'income'
                        ? 'Income'
                        : 'Move money'
                }
                onPress={() => onChangeFilters({ ...filters, type: t })}
                selected={filters.type === t}
              />
            ))}
          </View>
        </View>

        <View style={styles.section}>
          <Text style={[styles.label, { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiMedium }]}>
            CATEGORY
          </Text>
          <View style={styles.chipsWrap}>
            <Chip
              label="All Categories"
              onPress={() => onChangeFilters({ ...filters, categoryId: undefined })}
              selected={!filters.categoryId}
            />
            {categories.map((cat) => (
              <Chip
                key={cat.id}
                emoji={cat.emoji}
                label={cat.name}
                onPress={() => onChangeFilters({ ...filters, categoryId: cat.id })}
                selected={filters.categoryId === cat.id}
              />
            ))}
          </View>
        </View>

        <View style={styles.actions}>
          <AppButton label="Reset" onPress={handleReset} variant="ghost" />
          <AppButton label="Apply Filters" onPress={onClose} variant="primary" />
        </View>
      </ScrollView>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  maxHeight: { maxHeight: 520 },
  content: { gap: 18, paddingBottom: 8 },
  section: { gap: 10 },
  label: { fontSize: 12, letterSpacing: 0.7 },
  monthRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  monthBtn: { width: 48, height: 48, borderRadius: 16, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  monthTitle: { fontSize: 18 },
  chipsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: 10, marginTop: 6 },
});
