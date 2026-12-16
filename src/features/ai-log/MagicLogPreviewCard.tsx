import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { Check, Pencil, Trash2 } from 'lucide-react-native';
import Animated, { FadeInDown, useReducedMotion } from 'react-native-reanimated';

import { Chip, PressableScale, TextField } from '@/components';
import type { AiExtractedExpense } from '@/lib/ai';
import { formatCurrencyAmount, toMinorUnits } from '@/lib/utils/date';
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
  const account = draft.account === 'cash' ? 'cash' : 'bank';
  const isTransfer = draft.type === 'transfer';
  const accountText = isTransfer
    ? account === 'cash'
      ? 'Cash → Bank'
      : 'Bank → Cash'
    : account === 'cash'
      ? 'Cash'
      : 'Bank';
  const typeLabel = isTransfer ? 'Move money' : draft.type === 'income' ? 'Income' : 'Expense';

  return (
    <Animated.View
      entering={reducedMotion ? undefined : FadeInDown.delay(index * 40).springify()}
      style={[
        styles.card,
        {
          backgroundColor: theme.colors.surface,
          borderColor: theme.colors.border,
          borderRadius: theme.radius.card,
        },
      ]}
    >
      <View style={styles.cardTop}>
        <View style={[styles.emojiBox, { backgroundColor: theme.colors.surfaceSecondary }]}>
          <Text style={styles.emoji}>{isTransfer ? '🔁' : (cat?.emoji ?? '✨')}</Text>
        </View>
        <View style={styles.cardMeta}>
          <Text
            numberOfLines={2}
            style={[
              styles.headline,
              { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiSemiBold },
            ]}
          >
            {isTransfer ? accountText : `${cat?.name ?? 'Other'} · ${draft.merchant}`} · {amountFormatted}
          </Text>
          <Text
            style={[
              styles.subline,
              { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular },
            ]}
          >
            {dateLabel} · {typeLabel} · {accountText}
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
            <Chip
              label="Move money"
              onPress={() => onUpdate(draft.localId, { type: 'transfer', categoryId: 'transfer' })}
              selected={draft.type === 'transfer'}
            />
          </View>

          <View style={styles.typeRow}>
            {isTransfer ? (
              <>
                <Chip
                  label="Bank → Cash"
                  onPress={() => onUpdate(draft.localId, { account: 'bank' })}
                  selected={account === 'bank'}
                />
                <Chip
                  label="Cash → Bank"
                  onPress={() => onUpdate(draft.localId, { account: 'cash' })}
                  selected={account === 'cash'}
                />
              </>
            ) : (
              <>
                <Chip
                  label="Bank"
                  onPress={() => onUpdate(draft.localId, { account: 'bank' })}
                  selected={account === 'bank'}
                />
                <Chip
                  label="Cash"
                  onPress={() => onUpdate(draft.localId, { account: 'cash' })}
                  selected={account === 'cash'}
                />
              </>
            )}
          </View>

          <View style={styles.twoCol}>
            <View style={styles.flex}>
              <TextField
                label={isTransfer ? 'Label' : 'Merchant'}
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

          {!isTransfer ? (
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
          ) : null}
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
  cardMeta: { flex: 1, minWidth: 0, gap: 2 },
  headline: { fontSize: 14 },
  subline: { fontSize: 12 },
  iconAction: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', flexShrink: 0 },
  editor: { gap: 10, paddingTop: 4 },
  typeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  twoCol: { flexDirection: 'row', gap: 10 },
  flex: { flex: 1, minWidth: 0 },
  amountCol: { width: 104 },
  chipsRow: { gap: 8 },
});
