import { useState } from 'react';
import { Download, FileSpreadsheet, FileText, Trash2 } from 'lucide-react-native';
import { StyleSheet, Text, View } from 'react-native';

import { AppButton, type AppButtonState, BottomSheet, Card, TextField } from '@/components';
import { useAuthStore } from '@/features/auth/authStore';
import { useCategories } from '@/features/categories/api';
import { useProfile } from '@/features/profile/api';
import { deleteAllUserDataAndAccount } from '@/features/settings/accountDeletion';
import { exportAndShareCsv, exportAndSharePdf } from '@/features/settings/dataExport';
import { showToast } from '@/lib/toastStore';
import { useTheme } from '@/theme';
import { CURRENCY_MAP } from '@/types/finance';

export function DataPrivacySettingsCard() {
  const { theme } = useTheme();
  const authUser = useAuthStore((s) => s.user);
  const { profile } = useProfile();
  const { categories } = useCategories();

  const currency = CURRENCY_MAP[profile?.currency ?? 'INR'];
  const userName = profile?.name ?? authUser?.displayName ?? 'Lumen User';

  const [csvState, setCsvState] = useState<AppButtonState>('idle');
  const [pdfState, setPdfState] = useState<AppButtonState>('idle');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmText, setConfirmText] = useState('');
  const [deleteState, setDeleteState] = useState<AppButtonState>('idle');

  const handleExportCsv = async () => {
    setCsvState('loading');
    try {
      const count = await exportAndShareCsv(categories, currency);
      setCsvState('success');
      showToast({ message: `Exported ${count} transactions to CSV`, variant: 'success' });
    } catch (error: unknown) {
      setCsvState('error');
      showToast({
        message: error instanceof Error ? error.message : 'Unable to export CSV.',
        variant: 'danger',
      });
    } finally {
      setTimeout(() => setCsvState('idle'), 900);
    }
  };

  const handleExportPdf = async () => {
    setPdfState('loading');
    try {
      const count = await exportAndSharePdf(categories, currency, userName, profile?.balances);
      setPdfState('success');
      showToast({ message: `Generated PDF statement (${count} entries)`, variant: 'success' });
    } catch (error: unknown) {
      setPdfState('error');
      showToast({
        message: error instanceof Error ? error.message : 'Unable to generate PDF.',
        variant: 'danger',
      });
    } finally {
      setTimeout(() => setPdfState('idle'), 900);
    }
  };

  const handleConfirmDelete = async () => {
    if (confirmText.trim().toUpperCase() !== 'DELETE') {
      showToast({ message: 'Type DELETE to confirm permanent removal.', variant: 'warning' });
      return;
    }
    setDeleteState('loading');
    try {
      await deleteAllUserDataAndAccount();
      setDeleteState('success');
      setConfirmOpen(false);
      showToast({ message: 'All data and account deleted', variant: 'info' });
    } catch (error: unknown) {
      setDeleteState('error');
      showToast({
        message: error instanceof Error ? error.message : 'Account deletion failed.',
        variant: 'danger',
      });
    } finally {
      setTimeout(() => setDeleteState('idle'), 1100);
    }
  };

  return (
    <Card>
      <View style={styles.header}>
        <Download color={theme.colors.primary} size={20} strokeWidth={1.75} />
        <Text
          maxFontSizeMultiplier={2}
          style={[
            styles.title,
            { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiSemiBold },
          ]}
        >
          Your Data & Account
        </Text>
      </View>

      <Text
        maxFontSizeMultiplier={2}
        style={[
          styles.subtitle,
          { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular },
        ]}
      >
        Export your full ledger anytime as CSV or PDF, or permanently erase your cloud and local records.
      </Text>

      <View style={styles.exportRow}>
        <View style={styles.flex}>
          <AppButton
            accessibilityLabel="Export transactions as CSV"
            fullWidth
            icon={<FileSpreadsheet color={theme.colors.textPrimary} size={16} strokeWidth={1.75} />}
            label="Export CSV"
            onPress={() => void handleExportCsv()}
            state={csvState}
            successLabel="Shared"
            variant="secondary"
          />
        </View>
        <View style={styles.flex}>
          <AppButton
            accessibilityLabel="Export PDF statement"
            fullWidth
            icon={<FileText color={theme.colors.textPrimary} size={16} strokeWidth={1.75} />}
            label="Export PDF"
            onPress={() => void handleExportPdf()}
            state={pdfState}
            successLabel="Shared"
            variant="secondary"
          />
        </View>
      </View>

      <AppButton
        accessibilityLabel="Delete all my data and account"
        fullWidth
        icon={<Trash2 color="#EAF2F0" size={16} strokeWidth={1.75} />}
        label="Delete All Data & Account"
        onPress={() => {
          setConfirmText('');
          setConfirmOpen(true);
        }}
        variant="danger"
      />

      <BottomSheet
        onClose={() => setConfirmOpen(false)}
        title="Delete Account & Data"
        visible={confirmOpen}
      >
        <View style={styles.sheetStack}>
          <Text
            maxFontSizeMultiplier={2}
            style={[
              styles.warnText,
              { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular },
            ]}
          >
            This permanently erases all transactions, budgets, goals, categories, local backups, and your Lumen login. Type DELETE below to confirm.
          </Text>
          <TextField
            autoCapitalize="characters"
            label="Confirmation"
            onChangeText={setConfirmText}
            placeholder="DELETE"
            value={confirmText}
          />
          <AppButton
            accessibilityLabel="Permanently delete all data and account"
            fullWidth
            label="Permanently Delete"
            onPress={() => void handleConfirmDelete()}
            state={deleteState}
            successLabel="Deleted"
            variant="danger"
          />
        </View>
      </BottomSheet>
    </Card>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 6 },
  title: { fontSize: 16 },
  subtitle: { fontSize: 13, lineHeight: 19, marginBottom: 12 },
  exportRow: { flexDirection: 'row', gap: 10, marginBottom: 10 },
  flex: { flex: 1, minWidth: 0 },
  sheetStack: { gap: 12 },
  warnText: { fontSize: 13, lineHeight: 20 },
});
