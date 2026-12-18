import { Download, ShieldAlert, Settings2 } from 'lucide-react-native';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppButton, type AppButtonState, BottomSheet, Card } from '@/components';
import {
  launchApkInstaller,
  openUnknownSourcesPermissionSettings,
} from '@/features/updater/apkInstaller';
import { getInstalledVersionInfo } from '@/features/updater/updateManifest';
import { useUpdaterStore } from '@/features/updater/updaterStore';
import { useTheme } from '@/theme';

function UpdatePanelBody({ forced }: { forced: boolean }) {
  const { theme } = useTheme();
  const manifest = useUpdaterStore((s) => s.manifest);
  const phase = useUpdaterStore((s) => s.phase);
  const progress = useUpdaterStore((s) => s.progress);
  const apkDownloadErrorMessage = useUpdaterStore((s) => s.apkDownloadErrorMessage);
  const downloadAndInstall = useUpdaterStore((s) => s.downloadAndInstall);
  const dismissOptional = useUpdaterStore((s) => s.dismissOptional);
  const installed = getInstalledVersionInfo();

  if (!manifest) return null;

  const pct = Math.round(progress * 100);
  const btnState: AppButtonState =
    phase === 'downloading'
      ? 'loading'
      : phase === 'ready'
        ? 'success'
        : phase === 'error'
          ? 'error'
          : 'idle';

  const buttonLabel =
    phase === 'downloading'
      ? `Downloading ${pct}%`
      : phase === 'ready'
        ? 'Ready to install'
        : phase === 'permission_needed'
          ? 'Retry Installer'
          : phase === 'error'
            ? 'Retry download'
            : 'Update now';

  const handlePrimary = () => {
    if (phase === 'permission_needed' || phase === 'ready') {
      void launchApkInstaller();
      return;
    }
    void downloadAndInstall();
  };

  return (
    <View style={styles.bodyStack}>
      <View style={styles.versionRow}>
        <Text
          maxFontSizeMultiplier={2}
          style={[
            styles.versionBadge,
            {
              backgroundColor: theme.colors.primarySoft,
              color: theme.colors.primary,
              fontFamily: theme.fontFamilies.uiBold,
            },
          ]}
        >
          v{installed.version} → v{manifest.version}
        </Text>
      </View>

      <ScrollView style={styles.notesScroll}>
        <Text
          maxFontSizeMultiplier={2}
          style={[
            styles.notesText,
            { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular },
          ]}
        >
          {manifest.notes}
        </Text>
      </ScrollView>

      {phase === 'downloading' ? (
        <View style={styles.progressWrap}>
          <View style={[styles.track, { backgroundColor: theme.colors.surfaceSecondary }]}>
            <View
              style={[
                styles.fill,
                { width: `${pct}%`, backgroundColor: theme.colors.primary },
              ]}
            />
          </View>
          <Text
            maxFontSizeMultiplier={2}
            style={[
              styles.progressLabel,
              { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiMedium },
            ]}
          >
            Downloading APK… {pct}%
          </Text>
        </View>
      ) : null}

      {phase === 'permission_needed' ? (
        <View
          style={[
            styles.permBox,
            { backgroundColor: theme.colors.surfaceSecondary, borderColor: theme.colors.border },
          ]}
        >
          <Text
            maxFontSizeMultiplier={2}
            style={[
              styles.permTitle,
              { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiSemiBold },
            ]}
          >
            Allow APK installation for Lumen
          </Text>
          <Text
            maxFontSizeMultiplier={2}
            style={[
              styles.permStep,
              { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular },
            ]}
          >
            {"1. Tap Open Settings below\n2. Turn on \"Allow from this source\"\n3. Return here and tap Retry Installer"}
          </Text>
          <AppButton
            fullWidth
            icon={<Settings2 color={theme.colors.textPrimary} size={16} strokeWidth={1.75} />}
            label="Open Settings"
            onPress={() => void openUnknownSourcesPermissionSettings()}
            variant="secondary"
          />
        </View>
      ) : null}

      <AppButton
        errorMessage={phase === 'error' ? (apkDownloadErrorMessage ?? 'APK download failed.') : undefined}
        fullWidth
        icon={<Download color={theme.colors.onPrimary} size={16} strokeWidth={1.75} />}
        label={buttonLabel}
        onPress={handlePrimary}
        state={btnState}
        successLabel="Ready to install"
        variant="primary"
      />

      {!forced ? (
        <AppButton
          fullWidth
          label="Later"
          onPress={dismissOptional}
          variant="ghost"
        />
      ) : null}
    </View>
  );
}

export function InAppUpdatePrompt() {
  const { theme } = useTheme();
  const status = useUpdaterStore((s) => s.status);
  const manifest = useUpdaterStore((s) => s.manifest);
  const dismissedOptional = useUpdaterStore((s) => s.dismissedOptional);
  const dismissOptional = useUpdaterStore((s) => s.dismissOptional);

  if (!manifest || status === 'up_to_date') {
    return null;
  }

  if (status === 'forced_update') {
    return (
      <SafeAreaView
        accessibilityViewIsModal
        style={[StyleSheet.absoluteFill, styles.forcedOverlay, { backgroundColor: theme.colors.bg }]}
      >
        <View style={styles.forcedCardWrap}>
          <Card>
            <View style={styles.forcedHeader}>
              <ShieldAlert color={theme.colors.primary} size={22} strokeWidth={1.75} />
              <Text
                maxFontSizeMultiplier={2}
                style={[
                  styles.forcedTitle,
                  { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiBold },
                ]}
              >
                Update required
              </Text>
            </View>
            <UpdatePanelBody forced />
          </Card>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <BottomSheet
      onClose={dismissOptional}
      title="Update available"
      visible={!dismissedOptional}
    >
      <UpdatePanelBody forced={false} />
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  bodyStack: { gap: 12 },
  versionRow: { flexDirection: 'row' },
  versionBadge: {
    fontSize: 13,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
    overflow: 'hidden',
    fontVariant: ['tabular-nums'],
  },
  notesScroll: { maxHeight: 160 },
  notesText: { fontSize: 13, lineHeight: 20 },
  progressWrap: { gap: 6 },
  track: { height: 8, borderRadius: 999, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: 999 },
  progressLabel: { fontSize: 12, fontVariant: ['tabular-nums'] },
  permBox: { borderWidth: 1, borderRadius: 12, padding: 12, gap: 8 },
  permTitle: { fontSize: 14 },
  permStep: { fontSize: 13, lineHeight: 19 },
  forcedOverlay: { zIndex: 110, justifyContent: 'center', alignItems: 'center', padding: 24 },
  forcedCardWrap: { width: '100%', maxWidth: 420 },
  forcedHeader: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 10 },
  forcedTitle: { fontSize: 18 },
});
