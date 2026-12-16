import { memo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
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
        <LinearGradient
          colors={[theme.colors.gradient[0], theme.colors.gradient[1]]}
          end={{ x: 1, y: 1 }}
          start={{ x: 0, y: 0 }}
          style={styles.userBubble}
        >
          <Text style={[styles.userText, { fontFamily: theme.fontFamilies.uiMedium }]}>
            {message.text}
          </Text>
        </LinearGradient>
      </View>
    );
  }

  return (
    <View style={styles.coachRow}>
      <View
        style={[
          styles.coachBubble,
          {
            backgroundColor: theme.colors.glass,
            borderColor: message.errorMessage
              ? 'rgba(248, 113, 113, 0.35)'
              : theme.colors.glassBorder,
          },
        ]}
      >
        <View style={styles.coachLabelRow}>
          <Sparkles size={13} color={theme.colors.accent} strokeWidth={1.75} />
          <Text
            style={[
              styles.coachLabel,
              { color: theme.colors.accent, fontFamily: theme.fontFamilies.uiSemiBold },
            ]}
          >
            Lumen Coach
          </Text>
        </View>

        {message.errorMessage ? (
          <View style={styles.errorBox}>
            <Text
              style={{
                color: theme.colors.danger,
                fontFamily: theme.fontFamilies.uiMedium,
                fontSize: 13,
              }}
            >
              {message.errorMessage}
            </Text>
            {onRetry ? (
              <PressableScale
                accessibilityLabel="Retry coach prompt"
                onPress={() => onRetry(message.id)}
                style={[styles.retryBtn, { backgroundColor: theme.colors.glassElevated }]}
              >
                <RotateCcw size={13} color={theme.colors.textPrimary} strokeWidth={1.75} />
                <Text
                  style={{
                    color: theme.colors.textPrimary,
                    fontFamily: theme.fontFamilies.uiSemiBold,
                    fontSize: 12,
                  }}
                >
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
    maxWidth: '82%',
    borderRadius: 20,
    borderBottomRightRadius: 6,
    paddingHorizontal: 16,
    paddingVertical: 11,
  },
  userText: { color: '#F5F7FF', fontSize: 14, lineHeight: 20 },
  coachRow: { alignItems: 'flex-start', marginBottom: 12 },
  coachBubble: {
    maxWidth: '90%',
    borderRadius: 22,
    borderBottomLeftRadius: 6,
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 6,
  },
  coachLabelRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  coachLabel: { fontSize: 11, letterSpacing: 0.3 },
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
