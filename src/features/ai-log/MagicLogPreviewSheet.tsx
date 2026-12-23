import { useCallback, useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { RotateCcw, Sparkles } from 'lucide-react-native';

import { AppButton, type AppButtonState, BottomSheet, MoodSelector, TextField } from '@/components';
import { commitExtractedTransactions } from '@/features/transactions/api';
import type { AiExtractedExpense } from '@/lib/ai';
import { hapticError, hapticSelection, hapticSuccess } from '@/lib/haptics';
import { showToast } from '@/lib/toastStore';
import { toMinorUnits } from '@/lib/utils/date';
import { useTheme } from '@/theme';
import type { Category, CurrencyMeta } from '@/types/finance';

import { MagicLogPreviewCard, type EditableAiCardItem } from './MagicLogPreviewCard';

export interface MagicLogPreviewSheetProps {
  visible: boolean;
  items: AiExtractedExpense[];
  source: 'text' | 'voice';
  rawTranscript?: string;
  onReparseTranscript?: (editedText: string) => Promise<void>;
  categories: Category[];
  currency: CurrencyMeta;
  onClose: () => void;
  onSaved?: () => void;
}

function buildEditableDrafts(items: AiExtractedExpense[]): EditableAiCardItem[] {
  return items.map((item, idx) => ({
    ...item,
    localId: `${idx}_${item.merchant}_${item.amountMajor}`,
    originalCategoryId: item.categoryId,
    editing: false,
  }));
}

export function MagicLogPreviewSheet({
  visible,
  items,
  source,
  rawTranscript,
  onReparseTranscript,
  categories,
  currency,
  onClose,
  onSaved,
}: MagicLogPreviewSheetProps) {
  const { theme } = useTheme();
  const { height: windowHeight } = useWindowDimensions();
  const [prevVisible, setPrevVisible] = useState(visible);
  const [prevItems, setPrevItems] = useState(items);
  const [drafts, setDrafts] = useState<EditableAiCardItem[]>(() => buildEditableDrafts(items));
  const [editableTranscript, setEditableTranscript] = useState(rawTranscript ?? '');
  const [reparsing, setReparsing] = useState(false);
  const [mood, setMood] = useState<string | undefined>(undefined);
  const [saveState, setSaveState] = useState<AppButtonState>('idle');
  const savingLockRef = useRef(false);
  const sheetRequestKeyRef = useRef<string>('');

  if (visible !== prevVisible || items !== prevItems) {
    setPrevVisible(visible);
    setPrevItems(items);
    if (visible) {
      setDrafts(buildEditableDrafts(items));
      setEditableTranscript(rawTranscript ?? '');
      setReparsing(false);
      setMood(undefined);
      setSaveState('idle');
    }
  }

  useEffect(() => {
    if (visible) {
      savingLockRef.current = false;
      sheetRequestKeyRef.current = `preview_${Date.now()}_${items.map((i) => `${i.merchant}_${i.amountMajor}`).join('|')}`;
    }
  }, [visible, items]);

  const updateDraft = useCallback((localId: string, patch: Partial<EditableAiCardItem>) => {
    setDrafts((prev) => prev.map((d) => (d.localId === localId ? { ...d, ...patch } : d)));
  }, []);

  const removeDraft = useCallback((localId: string) => {
    void hapticSelection();
    setDrafts((prev) => prev.filter((d) => d.localId !== localId));
  }, []);

  const handleReparse = useCallback(async () => {
    const trimmed = editableTranscript.trim();
    if (!trimmed || !onReparseTranscript || reparsing) return;
    setReparsing(true);
    try {
      await onReparseTranscript(trimmed);
    } finally {
      setReparsing(false);
    }
  }, [editableTranscript, onReparseTranscript, reparsing]);

  const handleSaveAll = useCallback(async () => {
    if (savingLockRef.current) return;
    if (drafts.length === 0) {
      onClose();
      return;
    }

    const invalid = drafts.some((d) => toMinorUnits(d.amountMajor, currency.minorMultiplier) <= 0);
    if (invalid) {
      void hapticError();
      setSaveState('error');
      return;
    }

    savingLockRef.current = true;
    setSaveState('loading');
    try {
      const result = await commitExtractedTransactions({
        items: drafts.map((d) => ({
          amountMajor: d.amountMajor,
          type: d.type,
          account: d.account,
          categoryId: d.categoryId,
          originalCategoryId: d.originalCategoryId,
          merchant: d.merchant,
          dateIso: d.dateIso,
          note: d.note,
        })),
        categories,
        currency,
        source,
        mood,
        requestKey: sheetRequestKeyRef.current,
      });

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
                    ? 'Queued undo for transaction.'
                    : 'Undid saved transaction.',
                variant: 'info',
              });
            })
            .catch((err: unknown) => {
              showToast({
                message: err instanceof Error ? err.message : 'Could not undo transaction.',
                variant: 'danger',
              });
            });
        },
      });
      onSaved?.();

      setTimeout(() => {
        savingLockRef.current = false;
        setSaveState('idle');
        onClose();
      }, 550);
    } catch (error: unknown) {
      savingLockRef.current = false;
      setSaveState('error');
      void hapticError();
      showToast({
        message:
          error instanceof Error ? error.message : 'Could not save transaction. Please try again.',
        variant: 'danger',
      });
    }
  }, [categories, currency, drafts, mood, onClose, onSaved, source]);

  const transcriptChanged =
    source === 'voice' &&
    Boolean(rawTranscript) &&
    editableTranscript.trim().length > 0 &&
    editableTranscript.trim() !== (rawTranscript ?? '').trim();

  const maxScrollHeight = Math.max(320, Math.round(windowHeight * 0.72));

  return (
    <BottomSheet onClose={onClose} title={source === 'voice' ? 'Review Voice Log' : 'AI Preview'} visible={visible}>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        style={{ maxHeight: maxScrollHeight }}
      >
        <View style={styles.hintRow}>
          <Sparkles size={14} color={theme.colors.accent} strokeWidth={1.75} />
          <Text style={[styles.hintText, { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular }]}>
            {drafts.length === 1
              ? 'Review or tweak before saving. Nothing is saved until you confirm.'
              : `${drafts.length} items spotted — review or edit each card before saving.`}
          </Text>
        </View>

        {source === 'voice' && rawTranscript ? (
          <View style={styles.transcriptBox}>
            <TextField
              label="Heard transcript (edit if misheard)"
              multiline
              onChangeText={setEditableTranscript}
              value={editableTranscript}
            />
            {transcriptChanged && onReparseTranscript ? (
              <AppButton
                icon={<RotateCcw size={15} color={theme.colors.textPrimary} strokeWidth={1.75} />}
                label="Re-parse edited text"
                onPress={() => void handleReparse()}
                state={reparsing ? 'loading' : 'idle'}
                variant="secondary"
              />
            ) : null}
          </View>
        ) : null}

        {drafts.map((draft, index) => (
          <MagicLogPreviewCard
            key={draft.localId}
            canRemove={drafts.length > 1}
            categories={categories}
            currency={currency}
            draft={draft}
            index={index}
            onRemove={removeDraft}
            onUpdate={updateDraft}
          />
        ))}

        {drafts.some((d) => d.type === 'expense') ? (
          <MoodSelector onChange={setMood} value={mood} />
        ) : null}

        <AppButton
          label={
            drafts.length === 1
              ? drafts[0]?.type === 'transfer'
                ? 'Save Transfer'
                : drafts[0]?.type === 'income'
                  ? 'Save Income'
                  : 'Save Expense'
              : `Save ${drafts.length} Items`
          }
          onPress={handleSaveAll}
          state={saveState}
          successLabel="Saved"
        />
      </ScrollView>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  scrollContent: { gap: 12, paddingBottom: 12 },
  hintRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  hintText: { fontSize: 13, flex: 1 },
  transcriptBox: { gap: 8 },
});
