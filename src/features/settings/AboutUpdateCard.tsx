import { useState } from 'react';
import { Info, RefreshCw } from 'lucide-react-native';
import { StyleSheet, Text, View } from 'react-native';

import { AppButton, type AppButtonState, Card } from '@/components';
import { getInstalledVersionInfo } from '@/features/updater/updateManifest';
import { useUpdaterStore } from '@/features/updater/updaterStore';
import { showToast } from '@/lib/toastStore';
import { useTheme } from '@/theme';

export function AboutUpdateCard() {
  const { theme } = useTheme();
  const checkForUpdates = useUpdaterStore((s) => s.checkForUpdates);
  const errorMessage = useUpdaterStore((s) => s.errorMessage);
  const installed = getInstalledVersionInfo();
  const [btnState, setBtnState] = useState<AppButtonState>('idle');

  const handleCheck = async () => {
    setBtnState('loading');
    const result = await checkForUpdates({ force: true });
    const latestError = useUpdaterStore.getState().errorMessage;
    if (latestError) {
      setBtnState('error');
      showToast({ message: latestError, variant: 'warning' });
    } else if (result === 'up_to_date') {
      setBtnState('success');
      showToast({ message: `Lumen v${installed.version} is up to date`, variant: 'success' });
    } else {
      setBtnState('idle');
    }
    setTimeout(() => setBtnState('idle'), 1100);
  };

  return (
    <Card>
      <View style={styles.header}>
        <Info color={theme.colors.primary} size={20} strokeWidth={1.75} />
        <Text
          maxFontSizeMultiplier={2}
          style={[
            styles.title,
            { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiSemiBold },
          ]}
        >
          About Lumen
        </Text>
      </View>

      <Text
        maxFontSizeMultiplier={2}
        style={[
          styles.versionLine,
          { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiMedium },
        ]}
      >
        Version {installed.version} (build {installed.versionCode})
      </Text>

      <AppButton
        accessibilityLabel="Check for app updates"
        errorMessage={btnState === 'error' ? (errorMessage ?? undefined) : undefined}
        fullWidth
        icon={<RefreshCw color={theme.colors.textPrimary} size={16} strokeWidth={1.75} />}
        label="Check for updates"
        onPress={() => void handleCheck()}
        state={btnState}
        successLabel="Up to date"
        variant="secondary"
      />
    </Card>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 6 },
  title: { fontSize: 16 },
  versionLine: { fontSize: 13, marginBottom: 12, fontVariant: ['tabular-nums'] },
});
