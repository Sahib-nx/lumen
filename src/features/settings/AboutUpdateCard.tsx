import { useState } from 'react';
import * as Updates from 'expo-updates';
import { Info, RefreshCw, RotateCw } from 'lucide-react-native';
import { StyleSheet, Text, View } from 'react-native';

import { AppButton, type AppButtonState, Card } from '@/components';
import {
  getInstalledVersionInfo,
  reloadAppForOtaUpdate,
} from '@/features/updater/updateManifest';
import { useUpdaterStore } from '@/features/updater/updaterStore';
import { showToast } from '@/lib/toastStore';
import { useTheme } from '@/theme';

export function AboutUpdateCard() {
  const { theme } = useTheme();
  const checkForUpdates = useUpdaterStore((s) => s.checkForUpdates);
  const errorMessage = useUpdaterStore((s) => s.errorMessage);
  const otaReadyToReload = useUpdaterStore((s) => s.otaReadyToReload);
  const installed = getInstalledVersionInfo();
  const [btnState, setBtnState] = useState<AppButtonState>('idle');

  const handleCheck = async () => {
    setBtnState('loading');
    const result = await checkForUpdates({ force: true });
    const state = useUpdaterStore.getState();
    if (state.offlineNotice) {
      setBtnState('idle');
      showToast({ message: state.offlineNotice, variant: 'info' });
      return;
    }
    if (state.errorMessage) {
      setBtnState('error');
      showToast({ message: state.errorMessage, variant: 'warning' });
    } else if (state.otaReadyToReload) {
      setBtnState('success');
      showToast({
        message: 'A quick update was downloaded — restart Lumen to apply it.',
        variant: 'success',
      });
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
        {Updates.isEnabled && Updates.channel ? ` · ${Updates.channel}` : ''}
      </Text>

      <View style={styles.actions}>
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
        {otaReadyToReload ? (
          <AppButton
            accessibilityLabel="Restart Lumen to apply update"
            fullWidth
            icon={<RotateCw color={theme.colors.onPrimary} size={16} strokeWidth={1.75} />}
            label="Restart to apply OTA update"
            onPress={() => void reloadAppForOtaUpdate()}
            variant="primary"
          />
        ) : null}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 6 },
  title: { fontSize: 16 },
  versionLine: { fontSize: 13, marginBottom: 12, fontVariant: ['tabular-nums'] },
  actions: { gap: 10 },
});
