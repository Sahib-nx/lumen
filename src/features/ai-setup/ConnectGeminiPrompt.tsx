import { StyleSheet, Text, View } from 'react-native';
import { Sparkles } from 'lucide-react-native';

import { AppButton, Card } from '@/components';
import { useTheme } from '@/theme';

export interface ConnectGeminiPromptProps {
  featureName: string;
  onConnectPress: () => void;
}

export function ConnectGeminiPrompt({ featureName, onConnectPress }: ConnectGeminiPromptProps) {
  const { theme } = useTheme();

  return (
    <Card variant="ai">
      <View style={styles.headerRow}>
        <View style={[styles.aiDot, { backgroundColor: theme.colors.aiYellow }]}>
          <Sparkles size={13} color="#14302E" strokeWidth={2} />
        </View>
        <Text style={[styles.title, { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiBold }]}>
          Connect Gemini for {featureName}
        </Text>
      </View>
      <Text style={[styles.copy, { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular }]}>
        Add your free Google AI Studio key once on this device to unlock {featureName}. Manual tracking still works anytime without a key.
      </Text>
      <AppButton fullWidth label="Connect Gemini Key" onPress={onConnectPress} variant="primary" />
    </Card>
  );
}

const styles = StyleSheet.create({
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6 },
  aiDot: { width: 24, height: 24, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 16, flex: 1 },
  copy: { fontSize: 13, lineHeight: 19, marginBottom: 12 },
});
