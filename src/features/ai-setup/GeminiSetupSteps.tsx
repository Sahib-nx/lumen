import { StyleSheet, Text, View } from 'react-native';
import * as WebBrowser from 'expo-web-browser';
import { ExternalLink, ShieldCheck } from 'lucide-react-native';

import { AppButton, Card } from '@/components';
import { hapticLight } from '@/lib/haptics';
import { useTheme } from '@/theme';

const AI_STUDIO_URL = 'https://aistudio.google.com/apikey';

const STEPS = [
  'Open Google AI Studio using the button below.',
  'Sign in with your Google account (accept terms if it is your first visit).',
  'Tap "Create API key" (choose or create a project if prompted).',
  'Copy the generated key.',
  'Come back here and paste it below.',
] as const;

const SAFETY_NOTES = [
  'Your key stays on this phone, encrypted. Lumen never sends it to our servers.',
  'Free usage has daily limits set by Google. If you hit them, AI pauses and manual tracking still works.',
  'Do not share screenshots that show your key.',
] as const;

export function GeminiSetupSteps() {
  const { theme } = useTheme();

  const handleOpenAiStudio = () => {
    void hapticLight();
    void WebBrowser.openBrowserAsync(AI_STUDIO_URL);
  };

  return (
    <View style={styles.stack}>
      <Card variant="default">
        <Text style={[styles.sectionTitle, { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiBold }]}>
          Get your free Gemini key
        </Text>
        <View style={styles.stepsList}>
          {STEPS.map((text, idx) => (
            <View key={idx} style={styles.stepRow}>
              <View style={[styles.numBadge, { backgroundColor: theme.colors.surfaceSecondary, borderColor: theme.colors.border }]}>
                <Text style={[styles.numText, { color: theme.colors.primary, fontFamily: theme.fontFamilies.uiBold }]}>
                  {idx + 1}
                </Text>
              </View>
              <Text style={[styles.stepText, { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiMedium }]}>
                {text}
              </Text>
            </View>
          ))}
        </View>
        <AppButton
          fullWidth
          icon={<ExternalLink size={16} color={theme.colors.textPrimary} strokeWidth={1.75} />}
          label="Open Google AI Studio"
          onPress={handleOpenAiStudio}
          variant="secondary"
        />
      </Card>

      <Card variant="elevated">
        <View style={styles.notesHeader}>
          <ShieldCheck size={17} color={theme.colors.primary} strokeWidth={1.75} />
          <Text style={[styles.notesTitle, { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiSemiBold }]}>
            Key privacy & limits
          </Text>
        </View>
        <View style={styles.notesList}>
          {SAFETY_NOTES.map((note) => (
            <Text key={note} style={[styles.noteText, { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular }]}>
              • {note}
            </Text>
          ))}
        </View>
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  stack: { gap: 14 },
  sectionTitle: { fontSize: 17, marginBottom: 14 },
  stepsList: { gap: 12, marginBottom: 16 },
  stepRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  numBadge: { width: 28, height: 28, borderRadius: 8, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  numText: { fontSize: 13 },
  stepText: { flex: 1, fontSize: 15, lineHeight: 22 },
  notesHeader: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 },
  notesTitle: { fontSize: 14 },
  notesList: { gap: 6 },
  noteText: { fontSize: 13, lineHeight: 19 },
});
