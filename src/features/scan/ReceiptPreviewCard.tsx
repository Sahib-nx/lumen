import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Landmark, Plus, Sparkles, Trash2, Wallet } from 'lucide-react-native';

import { AppButton, type AppButtonState, Card, Chip, MoodSelector, TextField } from '@/components';
import { saveReceiptItems } from '@/features/items/api';
import {
  computeUnitPriceMinor,
  isDiscountOrTaxLine,
  normalizeItemUnitAndQuantity,
} from '@/features/items/itemMath';
import { commitExtractedTransactions } from '@/features/transactions/api';
import { toDateValue } from '@/features/transactions/balanceMath';
import type { ReceiptLineItem, ReceiptScanOutput } from '@/lib/ai';
import { hapticError, hapticLight, hapticSuccess } from '@/lib/haptics';
import { showToast } from '@/lib/toastStore';
import { formatCurrencyAmount, toMinorUnits } from '@/lib/utils/date';
import { useTheme } from '@/theme';
import type { AccountType, Category, CurrencyMeta } from '@/types/finance';

export interface ReceiptPreviewCardProps {
  initialData: ReceiptScanOutput;
  categories: Category[];
  currency: CurrencyMeta;
  onSaved: () => void;
  onRetake: () => void;
}

interface EditableReceiptItem {
  key: string;
  name: string;
  quantityText: string;
  unit: string;
  amountText: string;
}

function buildEditableItems(rawItems: readonly ReceiptLineItem[]): EditableReceiptItem[] {
  return rawItems
    .filter((item) => !isDiscountOrTaxLine(item))
    .map((item, idx) => {
      const normalized = normalizeItemUnitAndQuantity(item.unit, item.quantity);
      return {
        key: `item_${idx}_${Date.now()}`,
        name: (item.normalizedName || item.name).trim(),
        quantityText: String(normalized.quantity),
        unit: normalized.unit,
        amountText: String(item.amountMajor),
      };
    });
}

export function ReceiptPreviewCard({
  initialData,
  categories,
  currency,
  onSaved,
  onRetake,
}: ReceiptPreviewCardProps) {
  const { theme } = useTheme();
  const [prevInitialData, setPrevInitialData] = useState(initialData);
  const [merchant, setMerchant] = useState(initialData.merchant);
  const [totalText, setTotalText] = useState(String(initialData.totalMajor));
  const [dateIso, setDateIso] = useState(initialData.dateIso);
  const [categoryId, setCategoryId] = useState(initialData.suggestedCategoryId);
  const [note, setNote] = useState(initialData.note);
  const [account, setAccount] = useState<AccountType>('bank');
  const [mood, setMood] = useState<string | undefined>(undefined);
  const [editableItems, setEditableItems] = useState<EditableReceiptItem[]>(() =>
    buildEditableItems(initialData.lineItems)
  );
  const [saveState, setSaveState] = useState<AppButtonState>('idle');
  const savingLockRef = useRef(false);
  const requestKeyRef = useRef<string>('');

  if (initialData !== prevInitialData) {
    setPrevInitialData(initialData);
    setMerchant(initialData.merchant);
    setTotalText(String(initialData.totalMajor));
    setDateIso(initialData.dateIso);
    setCategoryId(initialData.suggestedCategoryId);
    setNote(initialData.note);
    setEditableItems(buildEditableItems(initialData.lineItems));
  }

  useEffect(() => {
    savingLockRef.current = false;
    requestKeyRef.current = `receipt_${Date.now()}_${initialData.merchant}_${initialData.totalMajor}`;
  }, [initialData]);

  const updateEditableItem = useCallback(
    (key: string, patch: Partial<Omit<EditableReceiptItem, 'key'>>) => {
      setEditableItems((prev) =>
        prev.map((item) => (item.key === key ? { ...item, ...patch } : item))
      );
    },
    []
  );

  const removeEditableItem = useCallback((key: string) => {
    void hapticLight();
    setEditableItems((prev) => prev.filter((item) => item.key !== key));
  }, []);

  const addBlankItem = useCallback(() => {
    void hapticLight();
    setEditableItems((prev) => [
      ...prev,
      {
        key: `item_manual_${Date.now()}_${prev.length}`,
        name: '',
        quantityText: '1',
        unit: 'pcs',
        amountText: '',
      },
    ]);
  }, []);

  const handleSave = useCallback(async () => {
    if (savingLockRef.current) return;

    const cleanDate = dateIso.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDate)) {
      void hapticError();
      setSaveState('error');
      showToast({ message: 'Enter receipt date as YYYY-MM-DD.', variant: 'warning' });
      return;
    }

    const totalMajor = Number.parseFloat(totalText.replace(/,/g, ''));
    const minorTotal = toMinorUnits(totalText, currency.minorMultiplier);
    if (!Number.isFinite(totalMajor) || minorTotal <= 0) {
      void hapticError();
      setSaveState('error');
      showToast({ message: 'Enter a valid receipt total above zero.', variant: 'warning' });
      return;
    }

    savingLockRef.current = true;
    setSaveState('loading');
    try {
      const cleanMerchant = merchant.trim() || 'Receipt';
      const result = await commitExtractedTransactions({
        items: [
          {
            amountMajor: totalMajor,
            type: 'expense',
            account,
            categoryId,
            originalCategoryId: initialData.suggestedCategoryId,
            merchant: cleanMerchant,
            dateIso: cleanDate,
            note: note.trim(),
          },
        ],
        categories,
        currency,
        source: 'receipt',
        mood,
        requestKey: requestKeyRef.current,
      });

      const txId = result.transactionIds[0];
      const txDate = toDateValue(result.createdTransactions[0]!.date);

      const itemsToSave = editableItems
        .map((item) => {
          const parsedQty = Number.parseFloat(item.quantityText.replace(/,/g, '.'));
          const amountMinor = toMinorUnits(item.amountText, currency.minorMultiplier);
          return {
            name: item.name.trim(),
            unit: item.unit.trim() || 'pcs',
            quantity: Number.isFinite(parsedQty) && parsedQty > 0 ? parsedQty : 1,
            amountMinor,
          };
        })
        .filter((item) => item.name.length > 0 && item.amountMinor > 0 && !isDiscountOrTaxLine(item));

      if (txId && itemsToSave.length > 0) {
        void saveReceiptItems({
          merchant: cleanMerchant,
          date: txDate,
          transactionId: txId,
          items: itemsToSave,
        });
      }

      setSaveState('success');
      void hapticSuccess();
      showToast({
        message: result.confirmationMessage,
        variant: result.status === 'queued' ? 'info' : 'success',
        actionLabel: 'Undo',
        onAction: () => {
          void result
            .undo()
            .then((undoStatus) => {
              showToast({
                message:
                  undoStatus === 'queued'
                    ? 'Queued undo for receipt expense.'
                    : 'Undid receipt expense.',
                variant: 'info',
              });
            })
            .catch((err: unknown) => {
              showToast({
                message: err instanceof Error ? err.message : 'Could not undo receipt expense.',
                variant: 'danger',
              });
            });
        },
      });

      setTimeout(() => {
        savingLockRef.current = false;
        setSaveState('idle');
        onSaved();
      }, 550);
    } catch (error: unknown) {
      savingLockRef.current = false;
      setSaveState('error');
      void hapticError();
      showToast({
        message:
          error instanceof Error ? error.message : 'Could not save receipt expense.',
        variant: 'danger',
      });
    }
  }, [
    account,
    categories,
    categoryId,
    currency,
    dateIso,
    editableItems,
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

      {initialData.confidence < 0.7 ? (
        <View
          style={[
            styles.cautionBanner,
            { backgroundColor: theme.colors.coralSoft, borderColor: theme.colors.coral },
          ]}
        >
          <Text
            style={[
              styles.cautionText,
              { color: theme.colors.coral, fontFamily: theme.fontFamilies.uiMedium },
            ]}
          >
            Low scan confidence — verify the total, merchant, and date before tapping Add Expense.
          </Text>
        </View>
      ) : null}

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

      <View style={styles.accountRow}>
        <Text style={[styles.accountLabel, { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiMedium }]}>
          Paid from
        </Text>
        <View style={styles.accountChips}>
          <Chip
            icon={<Landmark size={14} color={account === 'bank' ? theme.colors.primary : theme.colors.textSecondary} strokeWidth={1.75} />}
            label="Bank"
            onPress={() => setAccount('bank')}
            selected={account === 'bank'}
          />
          <Chip
            icon={<Wallet size={14} color={account === 'cash' ? theme.colors.primary : theme.colors.textSecondary} strokeWidth={1.75} />}
            label="Cash"
            onPress={() => setAccount('cash')}
            selected={account === 'cash'}
          />
        </View>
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

      <View style={[styles.itemsBox, { borderColor: theme.colors.border }]}>
        <View style={styles.itemsHeader}>
          <Text style={[styles.itemsTitle, { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiSemiBold }]}>
            Line Items ({editableItems.length})
          </Text>
          <Pressable
            accessibilityLabel="Add line item"
            accessibilityRole="button"
            onPress={addBlankItem}
            style={[styles.addItemBtn, { borderColor: theme.colors.border, backgroundColor: theme.colors.surfaceSecondary }]}
          >
            <Plus size={14} color={theme.colors.primary} strokeWidth={2} />
            <Text style={[styles.addItemText, { color: theme.colors.primary, fontFamily: theme.fontFamilies.uiMedium }]}>
              Add item
            </Text>
          </Pressable>
        </View>

        {editableItems.length === 0 ? (
          <Text style={[styles.emptyItemsText, { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular }]}>
            No items extracted. Tap Add item to track an item price.
          </Text>
        ) : (
          editableItems.map((item) => {
            const parsedQty = Number.parseFloat(item.quantityText.replace(/,/g, '.'));
            const amountMinor = toMinorUnits(item.amountText, currency.minorMultiplier);
            const normalized = normalizeItemUnitAndQuantity(
              item.unit,
              Number.isFinite(parsedQty) && parsedQty > 0 ? parsedQty : 1
            );
            const unitPriceMinor = computeUnitPriceMinor(amountMinor, normalized.quantity);
            const unitRateText =
              amountMinor > 0
                ? `${formatCurrencyAmount(unitPriceMinor, currency.symbol, currency.minorMultiplier)}/${normalized.unit}`
                : null;

            return (
              <View
                key={item.key}
                style={[
                  styles.editableItemCard,
                  {
                    backgroundColor: theme.colors.surfaceSecondary,
                    borderColor: theme.colors.border,
                  },
                ]}
              >
                <View style={styles.editableTopRow}>
                  <TextInput
                    accessibilityLabel="Item name"
                    onChangeText={(text) => updateEditableItem(item.key, { name: text })}
                    placeholder="Item name (e.g. Milk)"
                    placeholderTextColor={theme.colors.textSecondary}
                    style={[
                      styles.itemInput,
                      styles.itemNameInput,
                      {
                        color: theme.colors.textPrimary,
                        borderColor: theme.colors.border,
                        backgroundColor: theme.colors.surface,
                        fontFamily: theme.fontFamilies.uiMedium,
                      },
                    ]}
                    value={item.name}
                  />
                  <Pressable
                    accessibilityLabel={`Remove ${item.name || 'item'}`}
                    accessibilityRole="button"
                    onPress={() => removeEditableItem(item.key)}
                    style={styles.removeBtn}
                  >
                    <Trash2 size={16} color={theme.colors.danger} strokeWidth={1.75} />
                  </Pressable>
                </View>

                <View style={styles.editableBottomRow}>
                  <View style={styles.qtyCol}>
                    <Text style={[styles.miniLabel, { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular }]}>
                      Qty
                    </Text>
                    <TextInput
                      accessibilityLabel="Item quantity"
                      keyboardType="decimal-pad"
                      onChangeText={(text) => updateEditableItem(item.key, { quantityText: text })}
                      placeholder="1"
                      placeholderTextColor={theme.colors.textSecondary}
                      style={[
                        styles.itemInput,
                        {
                          color: theme.colors.textPrimary,
                          borderColor: theme.colors.border,
                          backgroundColor: theme.colors.surface,
                          fontFamily: theme.fontFamilies.displayMedium,
                        },
                      ]}
                      value={item.quantityText}
                    />
                  </View>

                  <View style={styles.unitCol}>
                    <Text style={[styles.miniLabel, { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular }]}>
                      Unit
                    </Text>
                    <TextInput
                      accessibilityLabel="Item unit"
                      autoCapitalize="none"
                      onChangeText={(text) => updateEditableItem(item.key, { unit: text })}
                      placeholder="kg / L / pcs"
                      placeholderTextColor={theme.colors.textSecondary}
                      style={[
                        styles.itemInput,
                        {
                          color: theme.colors.textPrimary,
                          borderColor: theme.colors.border,
                          backgroundColor: theme.colors.surface,
                          fontFamily: theme.fontFamilies.uiRegular,
                        },
                      ]}
                      value={item.unit}
                    />
                  </View>

                  <View style={styles.priceCol}>
                    <Text style={[styles.miniLabel, { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular }]}>
                      {unitRateText ? `Price · ${unitRateText}` : `Price (${currency.symbol})`}
                    </Text>
                    <TextInput
                      accessibilityLabel="Item price"
                      keyboardType="decimal-pad"
                      onChangeText={(text) => updateEditableItem(item.key, { amountText: text })}
                      placeholder="0.00"
                      placeholderTextColor={theme.colors.textSecondary}
                      style={[
                        styles.itemInput,
                        {
                          color: theme.colors.textPrimary,
                          borderColor: theme.colors.border,
                          backgroundColor: theme.colors.surface,
                          fontFamily: theme.fontFamilies.displayMedium,
                        },
                      ]}
                      value={item.amountText}
                    />
                  </View>
                </View>
              </View>
            );
          })
        )}
      </View>

      <TextField label="Note" onChangeText={setNote} placeholder="Optional details" value={note} />

      <MoodSelector onChange={setMood} value={mood} />

      <View style={styles.actions}>
        <View style={styles.retakeWrap}>
          <AppButton label="Retake" onPress={onRetake} variant="secondary" />
        </View>
        <View style={styles.saveWrap}>
          <AppButton label="Add Expense" onPress={handleSave} state={saveState} successLabel="Saved" />
        </View>
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { gap: 12 },
  badgeRow: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  cautionBanner: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 10, paddingVertical: 8 },
  cautionText: { fontSize: 12, lineHeight: 16 },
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
  accountRow: { gap: 6 },
  accountLabel: { fontSize: 12 },
  accountChips: { flexDirection: 'row', gap: 8 },
  chips: { gap: 8 },
  itemsBox: { borderTopWidth: 1, paddingTop: 10, gap: 8 },
  itemsHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  itemsTitle: { fontSize: 12 },
  addItemBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 6,
    minHeight: 34,
  },
  addItemText: { fontSize: 12 },
  emptyItemsText: { fontSize: 12 },
  editableItemCard: { borderWidth: 1, borderRadius: 14, padding: 10, gap: 8 },
  editableTopRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  editableBottomRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 },
  itemInput: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 13,
    minHeight: 38,
  },
  itemNameInput: { flex: 1 },
  removeBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  miniLabel: { fontSize: 11, marginBottom: 3 },
  qtyCol: { width: 68 },
  unitCol: { width: 72 },
  priceCol: { flex: 1 },
  actions: { flexDirection: 'row', gap: 10, paddingTop: 4 },
  retakeWrap: { flex: 1 },
  saveWrap: { flex: 2 },
});
