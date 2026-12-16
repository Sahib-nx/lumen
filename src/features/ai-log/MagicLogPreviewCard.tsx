import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { Check, Pencil, Trash2 } from 'lucide-react-native';
import Animated, { FadeInDown, useReducedMotion } from 'react-native-reanimated';

import { Chip, PressableScale, TextField } from '@/components';
import type { AiExtractedExpense } from '@/lib/ai';
import { formatCurrencyAmount, hexToRgba, toMinorUnits } from '@/lib/utils/date';
import { useTheme } from '@/theme';
import type { Category, CurrencyMeta } from '@/types/finance';

import { formatAiRelativeDate } from './magicLogApi';

export interface EditableAiCardItem extends AiExtractedExpense {
  localId: string;
  originalCategoryId: string;
  editing: boolean;
}

export interface MagicLogPreviewCardProps {
  draft: EditableAiCardItem;
  index: number;
  categories: Category[];
  currency: CurrencyMeta;
  canRemove: boolean;
  onUpdate: (localId: string, patch: Partial<EditableAiCardItem>) => void;
  onRemove: (localId: string) => void;
}

export function MagicLogPreviewCard({
  draft,
  index,
  categories,
  currency,
  canRemove,
  onUpdate,
  onRemove,
}: MagicLogPreviewCardProps) {
  const { theme } = useTheme();
  const reducedMotion = useReducedMotion();

  const cat = categories.find((c) => c.id === draft.categoryId);
  const minorAmount = toMinorUnits(draft.amountMajor, currency.minorMultiplier);
  const amountFormatted = formatCurrencyAmount(minorAmount, currency.symbol, currency.minorMultiplier);
  const dateLabel = formatAiRelativeDate(draft.dateIso);

  return (
    <Animated.View
      entering={reducedMotion ? undefined : FadeInDown.delay(index * 40).springify()}
      style={[
        styles.card,
        {
          backgroundColor: theme.colors.glassElevated,
          borderColor: theme.colors.glassBorder,
          borderRadius: theme.radius.card,
        },
      ]}
    >
      <View style={styles.cardTop}>
        <View
          style={[
            styles.emojiBox,
            { backgroundColor: hexToRgba(cat?.color ?? theme.colors.primary, 0.16) },
          ]}
        >
          <Text style={styles.emoji}>{cat?.emoji ?? '✨'}</Text>
        </View>
        <View style={styles.cardMeta}>
          <Text
            numberOfLines={1}
            style={[
              styles.headline,
              { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiSemiBold },
            ]}
          >
            {cat?.name ?? 'Other'} · {draft.merchant} · {amountFormatted}
          </Text>
          <Text
            style={[
              styles.subline,
              { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular },
            ]}
          >
            {dateLabel} · {draft.type === 'income' ? 'Income' : 'Expense'}
            {draft.learnedFromMemory ? ' · Remembered' : ''}
          </Text>
        </View>

        <PressableScale
          accessibilityLabel="Edit item"
          haptic="selection"
          onPress={() => onUpdate(draft.localId, { editing: !draft.editing })}
          style={styles.iconAction}
        >
          {draft.editing ? (
            <Check size={17} color={theme.colors.success} strokeWidth={1.75} />
          ) : (
            <Pencil size={16} color={theme.colors.textSecondary} strokeWidth={1.75} />
          )}
        </PressableScale>
        {canRemove ? (
          <PressableScale
            accessibilityLabel="Remove item"
            haptic="selection"
            onPress={() => onRemove(draft.localId)}
            style={styles.iconAction}
          >
            <Trash2 size={16} color={theme.colors.danger} strokeWidth={1.75} />
          </PressableScale>
        ) : null}
      </View>

      {draft.editing ? (
        <View style={styles.editor}>
          <View style={styles.typeRow}>
            <Chip
              label="Expense"
              onPress={() => onUpdate(draft.localId, { type: 'expense' })}
              selected={draft.type === 'expense'}
            />
            <Chip
              label="Income"
              onPress={() => onUpdate(draft.localId, { type: 'income' })}
              selected={draft.type === 'income'}
            />
          </View>

          <View style={styles.twoCol}>
            <View style={styles.flex}>
              <TextField
                label="Merchant"
                onChangeText={(merchant) => onUpdate(draft.localId, { merchant })}
                value={draft.merchant}
              />
            </View>
            <View style={styles.amountCol}>
              <TextField
                keyboardType="decimal-pad"
                label="Amount"
                onChangeText={(txt) => {
                  const n = Number(txt);
                  onUpdate(draft.localId, { amountMajor: Number.isFinite(n) ? n : 0 });
                }}
                value={draft.amountMajor > 0 ? String(draft.amountMajor) : ''}
              />
            </View>
          </View>

          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipsRow}>
            {categories.map((c) => (
              <Chip
                key={c.id}
                emoji={c.emoji}
                label={c.name}
                onPress={() => onUpdate(draft.localId, { categoryId: c.id })}
                selected={draft.categoryId === c.id}
              />
            ))}
          </ScrollView>
        </View>
      ) : null}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, padding: 14, gap: 12 },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  emojiBox: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  emoji: { fontSize: 20 },
  cardMeta: { flex: 1, gap: 2 },
  headline: { fontSize: 14 },
  subline: { fontSize: 12 },
  iconAction: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  editor: { gap: 10, paddingTop: 4 },
  typeRow: { flexDirection: 'row', gap: 8 },
  twoCol: { flexDirection: 'row', gap: 10 },
  flex: { flex: 1 },
  amountCol: { width: 112 },
  chipsRow: { gap: 8 },
});
