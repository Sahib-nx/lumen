import { useEffect, useState } from 'react';
import { ShieldCheck } from 'lucide-react-native';
import { StyleSheet, Text, View } from 'react-native';

import { Card, Chip } from '@/components';
import {
  checkBiometricAvailability,
  promptDeviceUnlock,
  useAppLockStore,
} from '@/features/security/appLock';
import { showToast } from '@/lib/toastStore';
import { useTheme } from '@/theme';

export function AppLockSettingsCard() {
  const { theme } = useTheme();
  const enabled = useAppLockStore((s) => s.enabled);
  const setEnabled = useAppLockStore((s) => s.setEnabled);
  const [supported, setSupported] = useState(true);

  useEffect(() => {
    void checkBiometricAvailability().then((status) => {
      setSupported(status.hasHardware || status.isEnrolled);
    });
  }, []);

  const handleToggle = async (next: boolean) => {
    if (!next) {
      setEnabled(false);
      showToast({ message: 'App Lock turned off', variant: 'info' });
      return;
    }
    const verified = await promptDeviceUnlock('Confirm biometrics or PIN to enable App Lock');
    if (verified) {
      setEnabled(true);
      showToast({ message: 'App Lock enabled', variant: 'success' });
    } else {
      showToast({ message: 'Verification canceled — App Lock stays off', variant: 'warning' });
    }
  };

  return (
    <Card>
      <View style={styles.header}>
        <ShieldCheck color={theme.colors.primary} size={20} strokeWidth={1.75} />
        <Text
          maxFontSizeMultiplier={2}
          style={[
            styles.title,
            { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiSemiBold },
          ]}
        >
          App Lock
        </Text>
      </View>
      <Text
        maxFontSizeMultiplier={2}
        style={[
          styles.subtitle,
          { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular },
        ]}
      >
        {supported
          ? 'Require fingerprint, face, or device PIN whenever you reopen Lumen.'
          : 'Uses your Android device PIN or screen lock when enabled.'}
      </Text>

      <View style={styles.row}>
        <Chip
          label="Biometric / PIN On"
          onPress={() => void handleToggle(true)}
          selected={enabled}
        />
        <Chip
          label="Off"
          onPress={() => void handleToggle(false)}
          selected={!enabled}
        />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 6 },
  title: { fontSize: 16 },
  subtitle: { fontSize: 13, lineHeight: 19, marginBottom: 12 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
