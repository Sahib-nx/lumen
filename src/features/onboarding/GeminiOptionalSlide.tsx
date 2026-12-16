import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { CheckCircle2, KeyRound, Sparkles } from 'lucide-react-native';

import { AppButton, Card } from '@/components';
import { useGeminiKeyStore } from '@/lib/ai';
import { useTheme } from '@/theme';

export interface GeminiOptionalSlideProps {
  width: number;
  saveState: 'idle' | 'loading' | 'success' | 'error';
  error?: string;
  onFinish: () => void;
}

export function GeminiOptionalSlide({ width, saveState, error, onFinish }: GeminiOptionalSlideProps) {
  const { theme } = useTheme();
  const router = useRouter();
  const hasKey = useGeminiKeyStore((state) => state.hasKey);
  const maskedKey = useGeminiKeyStore((state) => state.maskedKey);

  return (
    <ScrollView
      contentContainerStyle={styles.slideScroll}
      showsVerticalScrollIndicator={false}
      style={{ width }}
    >
      <View style={styles.slideInner}>
        <Text style={[styles.title, { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiBold }]}>
          Connect Luma AI (Optional)
        </Text>
        <Text style={[styles.subtitle, { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular }]}>
          Lumen works offline and manually with zero keys. Bring your free Google AI Studio key to unlock natural-language logging, voice, receipt scanning, and Luma Coach.
        </Text>

        <Card variant="ai">
          <View style={styles.row}>
            <View style={[styles.aiDot, { backgroundColor: theme.colors.aiYellow }]}>
              {hasKey ? (
                <CheckCircle2 size={14} color="#14302E" strokeWidth={2} />
              ) : (
                <Sparkles size={14} color="#14302E" strokeWidth={2} />
              )}
            </View>
            <Text style={[styles.cardTitle, { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiBold }]}>
              {hasKey ? `Gemini connected (${maskedKey ?? '••••'})` : 'Bring Your Own Key (Free Tier)'}
            </Text>
          </View>
          <Text style={[styles.cardCopy, { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular }]}>
            Your key stays encrypted inside Android SecureStore on this device. You can add, change, or remove it later in Settings.
          </Text>
          <AppButton
            fullWidth
            icon={<KeyRound size={16} color={theme.colors.textPrimary} strokeWidth={1.75} />}
            label={hasKey ? 'Manage Gemini Key' : 'Connect Gemini Key'}
            onPress={() => router.push('/connect-gemini')}
            variant="secondary"
          />
        </Card>

        <AppButton
          errorMessage={error}
          fullWidth
          label={hasKey ? 'Start Using Lumen' : 'Skip for Now & Start'}
          onPress={onFinish}
          state={saveState}
          successLabel="Ready"
          variant="primary"
        />
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  slideScroll: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: 20, paddingVertical: 20 },
  slideInner: { width: '100%', maxWidth: 560, alignSelf: 'center', gap: 16 },
  title: { fontSize: 30, letterSpacing: -0.5 },
  subtitle: { fontSize: 15, lineHeight: 22 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 },
  aiDot: { width: 24, height: 24, borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  cardTitle: { fontSize: 16, flex: 1 },
  cardCopy: { fontSize: 13, lineHeight: 19, marginBottom: 14 },
});
