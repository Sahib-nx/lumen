import { StyleSheet, View } from 'react-native';
import { SlidersHorizontal, X } from 'lucide-react-native';

import { PressableScale, TextField } from '@/components';
import { useTheme } from '@/theme';

export interface ActivitySearchRowProps {
  searchQuery: string;
  onChangeSearch: (value: string) => void;
  hasActiveFilter: boolean;
  onOpenFilter: () => void;
}

export function ActivitySearchRow({
  searchQuery,
  onChangeSearch,
  hasActiveFilter,
  onOpenFilter,
}: ActivitySearchRowProps) {
  const { theme } = useTheme();

  return (
    <View style={styles.searchRow}>
      <View style={styles.searchField}>
        <TextField
          label="Search merchant, note, category"
          onChangeText={onChangeSearch}
          rightSlot={
            searchQuery.length > 0 ? (
              <PressableScale accessibilityLabel="Clear search" onPress={() => onChangeSearch('')}>
                <X size={16} color={theme.colors.textSecondary} strokeWidth={1.75} />
              </PressableScale>
            ) : null
          }
          value={searchQuery}
        />
      </View>
      <PressableScale
        accessibilityLabel="Filter transactions"
        haptic="selection"
        onPress={onOpenFilter}
        style={[
          styles.filterBtn,
          {
            backgroundColor: hasActiveFilter ? theme.colors.primarySoft : theme.colors.surface,
            borderColor: hasActiveFilter ? theme.colors.primary : theme.colors.border,
          },
        ]}
      >
        <SlidersHorizontal
          size={18}
          color={hasActiveFilter ? theme.colors.primary : theme.colors.textPrimary}
          strokeWidth={1.75}
        />
      </PressableScale>
    </View>
  );
}

const styles = StyleSheet.create({
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  searchField: { flex: 1 },
  filterBtn: { width: 54, height: 58, borderRadius: 16, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
});
