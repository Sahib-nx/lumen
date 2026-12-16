import { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { Sparkles } from 'lucide-react-native';

import { AppButton, type AppButtonState, Card, Chip, MoodSelector, TextField } from '@/components';
import { isoDateToLocalDate } from '@/features/ai-log/magicLogApi';
import { addTransaction } from '@/features/transactions/api';
import { saveMerchantCategory, type ReceiptScanOutput } from '@/lib/ai';
import { hapticError, hapticSuccess } from '@/lib/haptics';
import { showToast } from '@/lib/toastStore';
import { formatCurrencyAmount, toMinorUnits } from '@/lib/utils/date';
import { useTheme } from '@/theme';
import type { Category, CurrencyMeta } from '@/types/finance';

export interface ReceiptPreviewCardProps {
  initialData: ReceiptScanOutput;
  categories: Category[];
  currency: CurrencyMeta;
  onSaved: () => void;
  onRetake: () => void;
}

export function ReceiptPreviewCard({
  initialData,
  categories,
  currency,
  onSaved,
  onRetake,
}: ReceiptPreviewCardProps) {
  const { theme } = useTheme();
  const [merchant, setMerchant] = useState(initialData.merchant);
  const [totalText, setTotalText] = useState(String(initialData.totalMajor));
  const [dateIso, setDateIso] = useState(initialData.dateIso);
  const [categoryId, setCategoryId] = useState(initialData.suggestedCategoryId);
  const [note, setNote] = useState(initialData.note);
  const [mood, setMood] = useState<string | undefined>(undefined);
  const [saveState, setSaveState] = useState<AppButtonState>('idle');

  const handleSave = useCallback(() => {
    const minorTotal = toMinorUnits(totalText, currency.minorMultiplier);
    if (minorTotal <= 0) {
      void hapticError();
      setSaveState('error');
      return;
    }

    setSaveState('loading');
    const cleanMerchant = merchant.trim() || 'Receipt';
    if (categoryId !== initialData.suggestedCategoryId) {
      saveMerchantCategory(cleanMerchant, categoryId);
    }

    addTransaction({
      amount: minorTotal,
      type: 'expense',
      categoryId,
      merchant: cleanMerchant,
      note: note.trim(),
      date: isoDateToLocalDate(dateIso),
      source: 'receipt',
      mood,
    });

    setSaveState('success');
    void hapticSuccess();
    const cat = categories.find((c) => c.id === categoryId);
    showToast({
      message: `Nice — ${formatCurrencyAmount(minorTotal, currency.symbol, currency.minorMultiplier)} logged for ${cleanMerchant} ${cat?.emoji ?? '🧾'}`,
      variant: 'success',
    });

    setTimeout(() => {
      setSaveState('idle');
      onSaved();
    }, 550);
  }, [
    categories,
    categoryId,
    currency.minorMultiplier,
    currency.symbol,
    dateIso,
    initialData.suggestedCategoryId,
    merchant,
    mood,
    note,
    onSaved,
    totalText,
  ]);

  const taxMinor = toMinorUnits(initialData.taxMajor, currency.minorMultiplier);

  return (
    <Card style={styles.card}>
      <View style={styles.badgeRow}>
        <View style={[styles.aiDot, { backgroundColor: theme.colors.aiYellow }]}>
          <Sparkles size={12} color="#14302E" strokeWidth={2} />
        </View>
        <Text style={[styles.badgeText, { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiSemiBold }]}>
          Luma receipt scan · {Math.round(initialData.confidence * 100)}% match
          {initialData.learnedFromMemory ? ' · Remembered' : ''}
        </Text>
      </View>

      <View style={styles.row}>
        <View style={styles.flex}>
          <TextField label="Merchant" onChangeText={setMerchant} value={merchant} />
        </View>
        <View style={styles.totalField}>
          <TextField
            keyboardType="decimal-pad"
            label={`Total (${currency.symbol})`}
            onChangeText={setTotalText}
            value={totalText}
          />
        </View>
      </View>

      <View style={styles.row}>
        <View style={styles.flex}>
          <TextField label="Date (YYYY-MM-DD)" onChangeText={setDateIso} value={dateIso} />
        </View>
        {taxMinor > 0 ? (
          <View
            style={[
              styles.taxPill,
              {
                backgroundColor: theme.colors.surfaceSecondary,
                borderColor: theme.colors.border,
              },
            ]}
          >
            <Text style={[styles.taxLabel, { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular }]}>
              Tax
            </Text>
            <Text style={[styles.taxVal, { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.displayMedium }]}>
              {formatCurrencyAmount(taxMinor, currency.symbol, currency.minorMultiplier)}
            </Text>
          </View>
        ) : null}
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
        {categories.map((cat) => (
          <Chip
            key={cat.id}
            emoji={cat.emoji}
            label={cat.name}
            onPress={() => setCategoryId(cat.id)}
            selected={categoryId === cat.id}
          />
        ))}
      </ScrollView>

      {initialData.lineItems.length > 0 ? (
        <View style={[styles.itemsBox, { borderColor: theme.colors.border }]}>
          <Text style={[styles.itemsTitle, { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiSemiBold }]}>
            Line Items ({initialData.lineItems.length})
          </Text>
          {initialData.lineItems.slice(0, 6).map((item, idx) => (
            <View key={`${item.name}_${idx}`} style={styles.lineItemRow}>
              <Text numberOfLines={1} style={[styles.lineName, { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiRegular }]}>
                {item.name}
              </Text>
              <Text style={[styles.lineAmt, { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.displayMedium }]}>
                {formatCurrencyAmount(
                  toMinorUnits(item.amountMajor, currency.minorMultiplier),
                  currency.symbol,
                  currency.minorMultiplier
                )}
              </Text>
            </View>
          ))}
        </View>
      ) : null}

      <TextField label="Note" onChangeText={setNote} placeholder="Optional details" value={note} />

      <MoodSelector onChange={setMood} value={mood} />

      <View style={styles.actions}>
        <View style={styles.retakeWrap}>
          <AppButton label="Retake" onPress={onRetake} variant="secondary" />
        </View>
        <View style={styles.saveWrap}>
          <AppButton label="Save Receipt" onPress={handleSave} state={saveState} successLabel="Saved" />
        </View>
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { gap: 12 },
  badgeRow: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  aiDot: { width: 20, height: 20, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  badgeText: { fontSize: 12 },
  row: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  flex: { flex: 1 },
  totalField: { width: 120 },
  taxPill: {
    borderWidth: 1,
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 10,
    justifyContent: 'center',
    minHeight: 54,
  },
  taxLabel: { fontSize: 11 },
  taxVal: { fontSize: 15 },
  chips: { gap: 8 },
  itemsBox: { borderTopWidth: 1, paddingTop: 10, gap: 6 },
  itemsTitle: { fontSize: 12 },
  lineItemRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 10 },
  lineName: { flex: 1, fontSize: 13 },
  lineAmt: { fontSize: 13 },
  actions: { flexDirection: 'row', gap: 10, paddingTop: 4 },
  retakeWrap: { flex: 1 },
  saveWrap: { flex: 2 },
});
