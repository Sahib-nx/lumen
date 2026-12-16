import { ScrollView, StyleSheet, Text, View } from 'react-native';
import Constants from 'expo-constants';
import { useRouter } from 'expo-router';
import { Moon, Palette, Smartphone, Sun } from 'lucide-react-native';

import {
  AppButton,
  Card,
  Chip,
  ErrorBoundary,
  GlassHeader,
  OfflinePill,
} from '@/components';
import { useTheme, type ThemeMode } from '@/theme';

const THEME_OPTIONS: readonly { mode: ThemeMode; label: string }[] = [
  { mode: 'system', label: 'System' },
  { mode: 'dark', label: 'Dark' },
  { mode: 'light', label: 'Light' },
];

function SettingsTabContent() {
  const { theme, mode, setMode } = useTheme();
  const router = useRouter();
  const appVersion = Constants.expoConfig?.version ?? '1.0.0';

  return (
    <View style={styles.flex}>
      <GlassHeader subtitle="Preferences & Appearance" title="Settings" />
      <OfflinePill />

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        <Card>
          <View style={styles.cardHeader}>
            <Palette size={20} color={theme.colors.accent} strokeWidth={1.75} />
            <Text
              style={[
                styles.cardTitle,
                { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiSemiBold },
              ]}
            >
              Theme Mode
            </Text>
          </View>
          <Text
            style={[
              styles.cardSub,
              { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular },
            ]}
          >
            Saved instantly to local MMKV storage.
          </Text>

          <View style={styles.chipRow}>
            {THEME_OPTIONS.map((option) => {
              const Icon =
                option.mode === 'dark' ? Moon : option.mode === 'light' ? Sun : Smartphone;
              return (
                <Chip
                  key={option.mode}
                  icon={<Icon size={15} color={theme.colors.textPrimary} strokeWidth={1.75} />}
                  label={option.label}
                  onPress={() => setMode(option.mode)}
                  selected={mode === option.mode}
                />
              );
            })}
          </View>
        </Card>

        <Card>
          <Text
            style={[
              styles.cardTitle,
              { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiSemiBold },
            ]}
          >
            Developer Tools
          </Text>
          <Text
            style={[
              styles.cardSub,
              { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular },
            ]}
          >
            Inspect every Midnight Aurora Glass component in all interactive states.
          </Text>
          <AppButton
            label="Open /dev/gallery"
            onPress={() => router.push('/dev/gallery')}
            variant="secondary"
          />
        </Card>

        <Text
          style={[
            styles.versionText,
            { color: theme.colors.textMuted, fontFamily: theme.fontFamilies.uiMedium },
          ]}
        >
          Lumen v{appVersion}
        </Text>
      </ScrollView>
    </View>
  );
}

export default function SettingsTab() {
  return (
    <ErrorBoundary routeName="Settings">
      <SettingsTabContent />
    </ErrorBoundary>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
  },
  scrollContent: {
    padding: 16,
    gap: 16,
    paddingBottom: 32,
    maxWidth: 760,
    width: '100%',
    alignSelf: 'center',
  },
  cardHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 6,
  },
  cardTitle: {
    fontSize: 16,
    marginBottom: 4,
  },
  cardSub: {
    fontSize: 14,
    lineHeight: 20,
    marginBottom: 14,
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  versionText: {
    fontSize: 12,
    textAlign: 'center',
    marginTop: 8,
  },
});
