import { memo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { RotateCcw, Sparkles } from 'lucide-react-native';

import { PressableScale } from '@/components';
import { useTheme } from '@/theme';

import type { CoachMessage } from './coachStore';
import { MarkdownMessage } from './MarkdownMessage';
import { TypingDots } from './TypingDots';

export interface CoachMessageRowProps {
  message: CoachMessage;
  onRetry?: (messageId: string) => void;
}

function CoachMessageRowComponent({ message, onRetry }: CoachMessageRowProps) {
  const { theme } = useTheme();
  const isUser = message.role === 'user';

  if (isUser) {
    return (
      <View style={styles.userRow}>
        <View style={[styles.userBubble, { backgroundColor: theme.colors.primary }]}>
          <Text
            maxFontSizeMultiplier={2}
            selectable
            style={[styles.userText, { color: theme.colors.onPrimary, fontFamily: theme.fontFamilies.uiMedium }]}
          >
            {message.text}
          </Text>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.coachRow}>
      <View
        style={[
          styles.coachBubble,
          {
            backgroundColor: theme.colors.surface,
            borderColor: message.errorMessage ? theme.colors.coral : theme.colors.aiBorder,
          },
        ]}
      >
        <View style={styles.coachLabelRow}>
          <View style={[styles.aiDot, { backgroundColor: theme.colors.aiYellow }]}>
            <Sparkles size={11} color="#14302E" strokeWidth={2} />
          </View>
          <Text
            style={[
              styles.coachLabel,
              { color: theme.colors.aiText, fontFamily: theme.fontFamilies.uiBold },
            ]}
          >
            LUMA COACH
          </Text>
        </View>

        {message.errorMessage ? (
          <View style={styles.errorBox}>
            <Text
              maxFontSizeMultiplier={2}
              style={{ color: theme.colors.coral, fontFamily: theme.fontFamilies.uiMedium, fontSize: 13, lineHeight: 19 }}
            >
              {message.errorMessage}
            </Text>
            {onRetry ? (
              <PressableScale
                accessibilityLabel="Retry coach prompt"
                onPress={() => onRetry(message.id)}
                style={[styles.retryBtn, { backgroundColor: theme.colors.surfaceSecondary }]}
              >
                <RotateCcw size={13} color={theme.colors.textPrimary} strokeWidth={1.75} />
                <Text style={{ color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiSemiBold, fontSize: 12 }}>
                  Retry
                </Text>
              </PressableScale>
            ) : null}
          </View>
        ) : message.streaming && !message.text ? (
          <TypingDots />
        ) : (
          <MarkdownMessage text={message.text} />
        )}
      </View>
    </View>
  );
}

export const CoachMessageRow = memo(CoachMessageRowComponent);

const styles = StyleSheet.create({
  userRow: { alignItems: 'flex-end', marginBottom: 12 },
  userBubble: {
    maxWidth: '84%',
    minWidth: 0,
    flexShrink: 1,
    borderRadius: 16,
    borderBottomRightRadius: 4,
    paddingHorizontal: 16,
    paddingVertical: 11,
  },
  userText: { fontSize: 14, lineHeight: 20 },
  coachRow: { alignItems: 'flex-start', marginBottom: 12 },
  coachBubble: {
    maxWidth: '92%',
    minWidth: 0,
    flexShrink: 1,
    borderRadius: 16,
    borderBottomLeftRadius: 4,
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 8,
  },
  coachLabelRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  aiDot: { width: 18, height: 18, borderRadius: 5, alignItems: 'center', justifyContent: 'center' },
  coachLabel: { fontSize: 11, letterSpacing: 0.6 },
  errorBox: { gap: 8 },
  retryBtn: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: 99,
    paddingHorizontal: 14,
    minHeight: 48,
  },
});
