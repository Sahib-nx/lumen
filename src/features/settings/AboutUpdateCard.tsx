import { useEffect, useRef } from 'react';
import * as Updates from 'expo-updates';
import { AlertCircle, CheckCircle2, Info, RefreshCw, RotateCw } from 'lucide-react-native';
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
  const checking = useUpdaterStore((s) => s.checking);
  const checkOutcome = useUpdaterStore((s) => s.checkOutcome);
  const status = useUpdaterStore((s) => s.status);
  const manifest = useUpdaterStore((s) => s.manifest);
  const errorMessage = useUpdaterStore((s) => s.errorMessage);
  const apkErrorMessage = useUpdaterStore((s) => s.apkErrorMessage);
  const otaErrorMessage = useUpdaterStore((s) => s.otaErrorMessage);
  const offlineNotice = useUpdaterStore((s) => s.offlineNotice);
  const otaReadyToReload = useUpdaterStore((s) => s.otaReadyToReload);
  const checkForUpdates = useUpdaterStore((s) => s.checkForUpdates);
  const cancelUpdateCheck = useUpdaterStore((s) => s.cancelUpdateCheck);
  const installed = getInstalledVersionInfo();
  const mountedRef = useRef(true);
  const userInitiatedRef = useRef(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (userInitiatedRef.current) {
        cancelUpdateCheck();
      }
    };
  }, [cancelUpdateCheck]);

  const handleCheck = async () => {
    userInitiatedRef.current = true;
    const result = await checkForUpdates({ force: true });
    userInitiatedRef.current = false;
    if (!mountedRef.current) return;

    const state = useUpdaterStore.getState();
    if (state.checkOutcome === 'idle') {
      return;
    }
    if (state.offlineNotice) {
      showToast({ message: state.offlineNotice, variant: 'info' });
      return;
    }
    if (state.errorMessage) {
      showToast({ message: state.errorMessage, variant: 'warning' });
      return;
    }
    if (state.otaReadyToReload) {
      showToast({
        message: 'A quick update was downloaded — restart Lumen to apply it.',
        variant: 'success',
      });
      return;
    }
    if (result === 'up_to_date') {
      showToast({ message: `Lumen v${installed.version} is up to date`, variant: 'success' });
    } else if (state.manifest) {
      showToast({
        message: `Lumen v${state.manifest.version} is available to download`,
        variant: 'info',
      });
    }
  };

  const hasError = Boolean(errorMessage);
  const btnState: AppButtonState = checking
    ? 'loading'
    : hasError
      ? 'error'
      : checkOutcome === 'up_to_date'
        ? 'success'
        : 'idle';

  const buttonLabel = hasError || offlineNotice ? 'Retry update check' : 'Check for updates';

  const statusText = checking
    ? 'Checking GitHub Releases and Expo OTA…'
    : offlineNotice
      ? offlineNotice
      : hasError
        ? errorMessage
        : otaReadyToReload
          ? 'OTA update downloaded. Restart Lumen to apply it.'
          : checkOutcome === 'apk_available' && manifest
            ? `Update v${manifest.version} (${status === 'forced_update' ? 'required' : 'available'}) ready in prompt.`
            : checkOutcome === 'up_to_date'
              ? `No update available · Lumen v${installed.version} is up to date.`
              : null;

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

      {statusText ? (
        <View
          style={[
            styles.statusBox,
            {
              backgroundColor: hasError
                ? theme.colors.coralSoft
                : theme.colors.surfaceSecondary,
              borderColor: hasError ? theme.colors.coral : theme.colors.border,
            },
          ]}
        >
          {hasError ? (
            <AlertCircle color={theme.colors.coral} size={16} strokeWidth={1.75} />
          ) : checkOutcome === 'up_to_date' || otaReadyToReload ? (
            <CheckCircle2 color={theme.colors.primary} size={16} strokeWidth={1.75} />
          ) : null}
          <View style={styles.statusCopyWrap}>
            <Text
              maxFontSizeMultiplier={2}
              style={[
                styles.statusText,
                {
                  color: hasError ? theme.colors.coral : theme.colors.textPrimary,
                  fontFamily: theme.fontFamilies.uiMedium,
                },
              ]}
            >
              {statusText}
            </Text>
            {apkErrorMessage && otaErrorMessage ? null : hasError ? (
              <Text
                maxFontSizeMultiplier={2}
                style={[
                  styles.statusSubText,
                  { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular },
                ]}
              >
                {apkErrorMessage
                  ? Updates.isEnabled
                    ? 'Expo OTA check completed separately.'
                    : 'OTA updates disabled on this build.'
                  : 'GitHub Releases APK check succeeded.'}
              </Text>
            ) : null}
          </View>
        </View>
      ) : null}

      <View style={styles.actions}>
        <AppButton
          accessibilityLabel={buttonLabel}
          disabled={checking}
          fullWidth
          icon={<RefreshCw color={theme.colors.textPrimary} size={16} strokeWidth={1.75} />}
          label={buttonLabel}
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
  statusBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    borderWidth: 1,
    borderRadius: 12,
    padding: 10,
    marginBottom: 12,
  },
  statusCopyWrap: { flex: 1, gap: 2 },
  statusText: { fontSize: 13, lineHeight: 18 },
  statusSubText: { fontSize: 12, lineHeight: 16 },
  actions: { gap: 10 },
});
