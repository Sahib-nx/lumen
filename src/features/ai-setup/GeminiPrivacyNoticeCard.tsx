import { StyleSheet, Text, View } from 'react-native';
import * as WebBrowser from 'expo-web-browser';
import { CheckCircle2, ExternalLink, ShieldAlert } from 'lucide-react-native';

import { AppButton, Card, PressableScale } from '@/components';
import {
  acknowledgeGeminiPrivacy,
  GEMINI_API_TERMS_URL,
  GEMINI_PRIVACY_NOTICE_TEXT,
  useGeminiKeyStore,
} from '@/lib/ai';
import { hapticLight, hapticSuccess } from '@/lib/haptics';
import { useTheme } from '@/theme';

export interface GeminiPrivacyNoticeCardProps {
  title?: string;
}

export function GeminiPrivacyNoticeCard({
  title = 'Gemini Free Tier Privacy Notice',
}: GeminiPrivacyNoticeCardProps) {
  const { theme } = useTheme();
  const privacyAck = useGeminiKeyStore((state) => state.privacyAck);

  const handleOpenTerms = () => {
    void hapticLight();
    void WebBrowser.openBrowserAsync(GEMINI_API_TERMS_URL);
  };

  const handleAcknowledge = () => {
    void hapticSuccess();
    acknowledgeGeminiPrivacy();
  };

  return (
    <Card variant="ai">
      <View style={styles.headerRow}>
        <ShieldAlert size={18} color={theme.colors.aiText} strokeWidth={1.85} />
        <Text
          style={[
            styles.title,
            { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiBold },
          ]}
        >
          {title}
        </Text>
      </View>

      <Text
        style={[
          styles.body,
          { color: theme.colors.textSecondary, fontFamily: theme.fontFamilies.uiRegular },
        ]}
      >
        {GEMINI_PRIVACY_NOTICE_TEXT}
      </Text>

      <PressableScale
        accessibilityLabel="Read Gemini API Terms"
        accessibilityRole="link"
        onPress={handleOpenTerms}
        style={styles.linkRow}
      >
        <ExternalLink size={14} color={theme.colors.primary} strokeWidth={1.75} />
        <Text
          style={[
            styles.linkText,
            { color: theme.colors.primary, fontFamily: theme.fontFamilies.uiSemiBold },
          ]}
        >
          Read Gemini API Terms
        </Text>
      </PressableScale>

      {privacyAck ? (
        <View
          style={[
            styles.ackBadge,
            { backgroundColor: theme.colors.primarySoft, borderColor: theme.colors.primary },
          ]}
        >
          <CheckCircle2 size={15} color={theme.colors.primary} strokeWidth={1.85} />
          <Text
            style={[
              styles.ackText,
              { color: theme.colors.primary, fontFamily: theme.fontFamilies.uiSemiBold },
            ]}
          >
            I understand — confirmed
          </Text>
        </View>
      ) : (
        <AppButton
          fullWidth
          label="I understand"
          onPress={handleAcknowledge}
          variant="primary"
        />
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6 },
  title: { fontSize: 15, flex: 1 },
  body: { fontSize: 13, lineHeight: 19, marginBottom: 10 },
  linkRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 12, minHeight: 32 },
  linkText: { fontSize: 13, textDecorationLine: 'underline' },
  ackBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  ackText: { fontSize: 13 },
});
