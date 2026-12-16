import { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { Trash2 } from 'lucide-react-native';

import {
  AppButton,
  type AppButtonState,
  BottomSheet,
  Chip,
  TextField,
} from '@/components';
import {
  addSeasonEvent,
  deleteSeasonEvent,
  updateSeasonEvent,
} from '@/features/events/api';
import { EVENT_NAME_PRESETS } from '@/features/events/eventMath';
import { hapticError, hapticSuccess } from '@/lib/haptics';
import { showToast } from '@/lib/toastStore';
import { fromMinorUnits, getDayKey, toMinorUnits } from '@/lib/utils/date';
import { useTheme } from '@/theme';
import type { CurrencyMeta, SeasonEvent } from '@/types/finance';

export interface SeasonEventFormSheetProps {
  visible: boolean;
  onClose: () => void;
  currency: CurrencyMeta;
  editingEvent?: SeasonEvent | null;
}

function parseIsoDate(raw: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const d = new Date(year, month, day, 12, 0, 0, 0);
  if (d.getFullYear() !== year || d.getMonth() !== month || d.getDate() !== day) {
    return null;
  }
  return d;
}

function defaultFutureDateStr(): string {
  const d = new Date();
  d.setDate(d.getDate() + 45);
  return getDayKey(d);
}

export function SeasonEventFormSheet({
  visible,
  onClose,
  currency,
  editingEvent,
}: SeasonEventFormSheetProps) {
  const { theme } = useTheme();
  const [prevVisible, setPrevVisible] = useState(visible);
  const [prevEventId, setPrevEventId] = useState<string | undefined>(editingEvent?.id);

  const [name, setName] = useState(() => editingEvent?.name ?? '');
  const [dateText, setDateText] = useState(() =>
    editingEvent ? getDayKey(editingEvent.date.toDate()) : defaultFutureDateStr()
  );
  const [costText, setCostText] = useState(() =>
    editingEvent ? String(fromMinorUnits(editingEvent.expectedCost, currency.minorMultiplier)) : ''
  );
  const [savedText, setSavedText] = useState(() =>
    editingEvent ? String(fromMinorUnits(editingEvent.alreadySaved, currency.minorMultiplier)) : '0'
  );
  const [saveState, setSaveState] = useState<AppButtonState>('idle');
  const [errorMsg, setErrorMsg] = useState<string | undefined>(undefined);

  if (visible !== prevVisible || (visible && editingEvent?.id !== prevEventId)) {
    setPrevVisible(visible);
    setPrevEventId(editingEvent?.id);
    if (visible) {
      setName(editingEvent?.name ?? '');
      setDateText(editingEvent ? getDayKey(editingEvent.date.toDate()) : defaultFutureDateStr());
      setCostText(
        editingEvent
          ? String(fromMinorUnits(editingEvent.expectedCost, currency.minorMultiplier))
          : ''
      );
      setSavedText(
        editingEvent
          ? String(fromMinorUnits(editingEvent.alreadySaved, currency.minorMultiplier))
          : '0'
      );
      setSaveState('idle');
      setErrorMsg(undefined);
    }
  }

  const handleSave = useCallback(() => {
    setErrorMsg(undefined);
    const trimmedName = name.trim();
    if (!trimmedName) {
      void hapticError();
      setErrorMsg('Pick a preset or enter an event name.');
      setSaveState('error');
      return;
    }

    const parsedDate = parseIsoDate(dateText);
    if (!parsedDate) {
      void hapticError();
      setErrorMsg('Enter the event date as YYYY-MM-DD.');
      setSaveState('error');
      return;
    }

    const expectedCost = toMinorUnits(costText, currency.minorMultiplier);
    if (expectedCost <= 0) {
      void hapticError();
      setErrorMsg('Expected cost must be greater than zero.');
      setSaveState('error');
      return;
    }

    const alreadySaved = savedText.trim().length > 0 ? toMinorUnits(savedText, currency.minorMultiplier) : 0;

    setSaveState('loading');
    const payload = {
      name: trimmedName,
      date: parsedDate,
      expectedCost,
      alreadySaved,
    };

    if (editingEvent) {
      updateSeasonEvent(editingEvent.id, payload, currency.code);
      showToast({ message: `Updated ${trimmedName}`, variant: 'success' });
    } else {
      addSeasonEvent(payload, currency.code);
      showToast({
        message: `Added ${trimmedName} · reminder set 30 days before`,
        variant: 'success',
      });
    }

    setSaveState('success');
    void hapticSuccess();
    setTimeout(() => {
      setSaveState('idle');
      onClose();
    }, 350);
  }, [
    costText,
    currency.code,
    currency.minorMultiplier,
    dateText,
    editingEvent,
    name,
    onClose,
    savedText,
  ]);

  const handleDelete = useCallback(() => {
    if (!editingEvent) return;
    deleteSeasonEvent(editingEvent.id);
    showToast({ message: `Deleted ${editingEvent.name}`, variant: 'info' });
    onClose();
  }, [editingEvent, onClose]);

  return (
    <BottomSheet
      onClose={onClose}
      title={editingEvent ? 'Edit Event' : 'Add Season Event'}
      visible={visible}
    >
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        style={styles.maxHeight}
      >
        <View style={styles.section}>
          <Text
            style={[
              styles.label,
              { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiMedium },
            ]}
          >
            Presets
          </Text>
          <View style={styles.chipRow}>
            {EVENT_NAME_PRESETS.map((preset) => (
              <Chip
                key={preset}
                label={preset}
                onPress={() => setName(preset)}
                selected={name.trim().toLowerCase() === preset.toLowerCase()}
              />
            ))}
          </View>
        </View>

        <TextField
          label="Event name"
          onChangeText={setName}
          placeholder="Eid, Wedding, Winter, Travel..."
          value={name}
        />

        <TextField
          helperText="Format: YYYY-MM-DD (reminder fires 30 days before)"
          label="Event date"
          onChangeText={setDateText}
          placeholder="YYYY-MM-DD"
          value={dateText}
        />

        <TextField
          keyboardType="decimal-pad"
          label={`Expected cost (${currency.symbol})`}
          onChangeText={setCostText}
          placeholder="0"
          value={costText}
        />

        <TextField
          keyboardType="decimal-pad"
          label={`Already saved (${currency.symbol})`}
          onChangeText={setSavedText}
          placeholder="0"
          value={savedText}
        />

        <View style={styles.actions}>
          <AppButton
            errorMessage={errorMsg}
            fullWidth
            label={editingEvent ? 'Save Changes' : 'Save Event'}
            onPress={handleSave}
            onResetState={() => setSaveState('idle')}
            state={saveState}
            successLabel="Saved"
            variant="primary"
          />
          {editingEvent ? (
            <AppButton
              fullWidth
              icon={<Trash2 size={16} color="#F5F7FF" strokeWidth={1.75} />}
              label="Delete Event"
              onPress={handleDelete}
              variant="danger"
            />
          ) : null}
        </View>
      </ScrollView>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  maxHeight: { maxHeight: 560 },
  content: { gap: 12, paddingBottom: 10 },
  section: { gap: 6 },
  label: { fontSize: 12 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  actions: { gap: 10, marginTop: 4 },
});
