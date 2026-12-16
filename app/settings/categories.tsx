import { useCallback, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { ArrowDown, ArrowLeft, ArrowUp, Plus, Trash2 } from 'lucide-react-native';

import {
  AppButton,
  type AppButtonState,
  BottomSheet,
  Card,
  Chip,
  ErrorBoundary,
  GlassHeader,
  PressableScale,
  TextField,
} from '@/components';
import {
  deleteCustomCategory,
  reorderCategories,
  saveCategory,
  useCategories,
} from '@/features/categories/api';
import { showToast } from '@/lib/toastStore';
import { hexToRgba } from '@/lib/utils/date';
import { useTheme } from '@/theme';
import type { Category } from '@/types/finance';

const EMOJI_CHOICES = ['🍔', '☕', '🚕', '🛍️', '⚡', '🎬', '💊', '✈️', '🎓', '🏠', '🐾', '🎁', '💪', '🎮', '📚', '💼'];
const COLOR_CHOICES = ['#0F5C55', '#6FC2B5', '#14302E', '#5E706D', '#2F6F68', '#3A7D76', '#B93A34', '#4B6B68'];

function CategoriesScreenContent() {
  const { theme } = useTheme();
  const router = useRouter();
  const { categories } = useCategories();

  const [sheetOpen, setSheetOpen] = useState(false);
  const [editing, setEditing] = useState<Category | null>(null);
  const [name, setName] = useState('');
  const [emoji, setEmoji] = useState('🍔');
  const [color, setColor] = useState('#0F5C55');
  const [saveState, setSaveState] = useState<AppButtonState>('idle');
  const [errorMsg, setErrorMsg] = useState<string | undefined>(undefined);

  const openCreate = useCallback(() => {
    setEditing(null);
    setName('');
    setEmoji('✨');
    setColor('#0F5C55');
    setErrorMsg(undefined);
    setSaveState('idle');
    setSheetOpen(true);
  }, []);

  const openEdit = useCallback((cat: Category) => {
    setEditing(cat);
    setName(cat.name);
    setEmoji(cat.emoji);
    setColor(cat.color);
    setErrorMsg(undefined);
    setSaveState('idle');
    setSheetOpen(true);
  }, []);

  const moveCategory = useCallback(
    (index: number, delta: -1 | 1) => {
      const targetIndex = index + delta;
      if (targetIndex < 0 || targetIndex >= categories.length) {
        return;
      }
      const next = [...categories];
      const current = next[index]!;
      next[index] = next[targetIndex]!;
      next[targetIndex] = current;
      reorderCategories(next);
    },
    [categories]
  );

  const handleSave = useCallback(() => {
    setErrorMsg(undefined);
    if (name.trim().length === 0) {
      setErrorMsg('Enter a category name.');
      setSaveState('error');
      return;
    }
    setSaveState('loading');
    saveCategory({
      id: editing?.id,
      name,
      emoji,
      color,
      isDefault: editing?.isDefault ?? false,
      sortOrder: editing?.sortOrder ?? categories.length,
    });
    setSaveState('success');
    showToast({ message: `${emoji} ${name.trim()} saved`, variant: 'success' });
    setTimeout(() => {
      setSaveState('idle');
      setSheetOpen(false);
    }, 450);
  }, [categories.length, color, editing, emoji, name]);

  return (
    <View style={[styles.flex, { backgroundColor: theme.colors.bg }]}>
      <GlassHeader
        leftAction={
          <PressableScale accessibilityLabel="Go back" onPress={() => router.back()} style={styles.headerBtn}>
            <ArrowLeft size={20} color={theme.colors.textPrimary} strokeWidth={1.75} />
          </PressableScale>
        }
        rightAction={
          <PressableScale accessibilityLabel="Add category" onPress={openCreate} style={styles.headerBtn}>
            <Plus size={20} color={theme.colors.primary} strokeWidth={1.75} />
          </PressableScale>
        }
        subtitle="Add, edit or reorder"
        title="Categories"
      />

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {categories.map((cat, index) => (
          <Card key={cat.id} padded={false} style={styles.catCard}>
            <View style={styles.catRow}>
              <PressableScale onPress={() => openEdit(cat)} style={styles.catMain}>
                <View style={[styles.iconBox, { backgroundColor: hexToRgba(cat.color, 0.15) }]}>
                  <Text style={styles.emoji}>{cat.emoji}</Text>
                </View>
                <View style={styles.catText}>
                  <Text style={[styles.catName, { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiSemiBold }]}>
                    {cat.name}
                  </Text>
                  <Text style={[styles.catMeta, { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular }]}>
                    {cat.isDefault ? 'Default category' : 'Custom category'}
                  </Text>
                </View>
              </PressableScale>

              <View style={styles.actions}>
                <PressableScale
                  accessibilityLabel={`Move ${cat.name} up`}
                  disabled={index === 0}
                  haptic="selection"
                  onPress={() => moveCategory(index, -1)}
                  style={styles.actionBtn}
                >
                  <ArrowUp size={16} color={theme.colors.textSecondary} strokeWidth={1.75} />
                </PressableScale>
                <PressableScale
                  accessibilityLabel={`Move ${cat.name} down`}
                  disabled={index === categories.length - 1}
                  haptic="selection"
                  onPress={() => moveCategory(index, 1)}
                  style={styles.actionBtn}
                >
                  <ArrowDown size={16} color={theme.colors.textSecondary} strokeWidth={1.75} />
                </PressableScale>
                {!cat.isDefault ? (
                  <PressableScale
                    accessibilityLabel={`Delete ${cat.name}`}
                    onPress={() => {
                      deleteCustomCategory(cat);
                      showToast({ message: `Removed ${cat.name}`, variant: 'info' });
                    }}
                    style={styles.actionBtn}
                  >
                    <Trash2 size={16} color={theme.colors.danger} strokeWidth={1.75} />
                  </PressableScale>
                ) : null}
              </View>
            </View>
          </Card>
        ))}
      </ScrollView>

      <BottomSheet onClose={() => setSheetOpen(false)} title={editing ? 'Edit Category' : 'New Category'} visible={sheetOpen}>
        <TextField label="Category name" onChangeText={setName} value={name} />
        <Text style={[styles.pickerLabel, { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiMedium }]}>
          PICK EMOJI
        </Text>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.pickerRow}>
          {EMOJI_CHOICES.map((e) => (
            <Chip key={e} label={e} onPress={() => setEmoji(e)} selected={emoji === e} />
          ))}
        </ScrollView>

        <Text style={[styles.pickerLabel, { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiMedium }]}>
          ACCENT COLOR
        </Text>
        <View style={styles.colorRow}>
          {COLOR_CHOICES.map((c) => (
            <PressableScale
              key={c}
              haptic="selection"
              onPress={() => setColor(c)}
              style={[
                styles.colorSwatch,
                { backgroundColor: c, borderColor: color === c ? theme.colors.textPrimary : 'transparent' },
              ]}
            >
              <View />
            </PressableScale>
          ))}
        </View>

        <AppButton
          errorMessage={errorMsg}
          fullWidth
          label="Save Category"
          onPress={handleSave}
          onResetState={() => setSaveState('idle')}
          state={saveState}
          successLabel="Saved"
          variant="primary"
        />
      </BottomSheet>
    </View>
  );
}

export default function CategoriesScreen() {
  return (
    <ErrorBoundary routeName="Categories">
      <CategoriesScreenContent />
    </ErrorBoundary>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  headerBtn: { minHeight: 48, minWidth: 48, alignItems: 'center', justifyContent: 'center' },
  scrollContent: { padding: 16, gap: 10, paddingBottom: 40, maxWidth: 760, width: '100%', alignSelf: 'center' },
  catCard: { paddingHorizontal: 14, paddingVertical: 8 },
  catRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  catMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12 },
  iconBox: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  emoji: { fontSize: 19 },
  catText: { flex: 1, gap: 2 },
  catName: { fontSize: 15 },
  catMeta: { fontSize: 12 },
  actions: { flexDirection: 'row', alignItems: 'center' },
  actionBtn: { minWidth: 42, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  pickerLabel: { fontSize: 12, letterSpacing: 0.6 },
  pickerRow: { gap: 8 },
  colorRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  colorSwatch: { width: 40, height: 40, borderRadius: 999, borderWidth: 3 },
});
