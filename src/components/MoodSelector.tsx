import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { useTheme } from '@/theme';
import { Chip } from './Chip';

export const MOOD_OPTIONS = [
  { id: 'calm', emoji: '😌', label: 'Calm' },
  { id: 'worth', emoji: '😊', label: 'Worth it' },
  { id: 'impulse', emoji: '⚡', label: 'Impulse' },
  { id: 'regret', emoji: '😅', label: 'Regret' },
  { id: 'treat', emoji: '🎉', label: 'Treat' },
] as const;

export interface MoodSelectorProps {
  value?: string;
  onChange: (nextMood: string | undefined) => void;
  label?: string;
}

export function MoodSelector({
  value,
  onChange,
  label = 'How did it feel? (optional)',
}: MoodSelectorProps) {
  const { theme } = useTheme();

  return (
    <View style={styles.wrap}>
      <Text
        style={[
          styles.label,
          { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiMedium },
        ]}
      >
        {label}
      </Text>
      <ScrollView
        contentContainerStyle={styles.row}
        horizontal
        showsHorizontalScrollIndicator={false}
      >
        {MOOD_OPTIONS.map((opt) => {
          const selected = value === opt.id;
          return (
            <Chip
              key={opt.id}
              emoji={opt.emoji}
              label={opt.label}
              onPress={() => onChange(selected ? undefined : opt.id)}
              selected={selected}
            />
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    gap: 6,
  },
  label: {
    fontSize: 12,
  },
  row: {
    gap: 8,
    paddingVertical: 2,
  },
});
