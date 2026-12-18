import { Fragment } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { useTheme } from '@/theme';

function renderInlineSegments(
  line: string,
  keyPrefix: string,
  accentColor: string,
  codeBg: string,
  uiBold: string,
  monoFont: string
) {
  const tokens = line.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return tokens.map((token, idx) => {
    const key = `${keyPrefix}_${idx}`;
    if (token.startsWith('**') && token.endsWith('**') && token.length > 4) {
      return (
        <Text key={key} style={{ fontFamily: uiBold }}>
          {token.slice(2, -2)}
        </Text>
      );
    }
    if (token.startsWith('`') && token.endsWith('`') && token.length > 2) {
      return (
        <Text
          key={key}
          style={{
            fontFamily: monoFont,
            backgroundColor: codeBg,
            color: accentColor,
          }}
        >
          {` ${token.slice(1, -1)} `}
        </Text>
      );
    }
    return <Fragment key={key}>{token}</Fragment>;
  });
}

export interface MarkdownMessageProps {
  text: string;
}

export function MarkdownMessage({ text }: MarkdownMessageProps) {
  const { theme } = useTheme();
  const lines = text.split('\n');

  return (
    <View style={styles.container}>
      {lines.map((rawLine, lineIdx) => {
        const line = rawLine.trimEnd();
        if (!line.trim()) {
          return <View key={lineIdx} style={styles.spacer} />;
        }

        if (line.trim().startsWith('```')) {
          return null;
        }

        const headingMatch = /^(#{1,3})\s+(.+)$/.exec(line);
        if (headingMatch) {
          const level = headingMatch[1]?.length ?? 2;
          const content = headingMatch[2] ?? '';
          return (
            <Text
              key={lineIdx}
              maxFontSizeMultiplier={2}
              style={[
                styles.heading,
                {
                  color: theme.colors.textPrimary,
                  fontFamily: theme.fontFamilies.displayBold,
                  fontSize: level === 1 ? 18 : 16,
                },
              ]}
            >
              {renderInlineSegments(
                content,
                `h_${lineIdx}`,
                theme.colors.accent,
                theme.colors.surfaceSecondary,
                theme.fontFamilies.uiBold,
                theme.fontFamilies.displayMedium
              )}
            </Text>
          );
        }

        const numberedMatch = /^\s*(\d+\.)\s+(.+)$/.exec(line);
        if (numberedMatch) {
          return (
            <View key={lineIdx} style={styles.bulletRow}>
              <Text
                maxFontSizeMultiplier={2}
                style={[
                  styles.numberedIndex,
                  { color: theme.colors.accent, fontFamily: theme.fontFamilies.uiSemiBold },
                ]}
              >
                {numberedMatch[1]}
              </Text>
              <Text
                maxFontSizeMultiplier={2}
                style={[
                  styles.bulletBody,
                  { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiRegular },
                ]}
              >
                {renderInlineSegments(
                  numberedMatch[2] ?? '',
                  `n_${lineIdx}`,
                  theme.colors.accent,
                  theme.colors.surfaceSecondary,
                  theme.fontFamilies.uiSemiBold,
                  theme.fontFamilies.displayMedium
                )}
              </Text>
            </View>
          );
        }

        const bulletMatch = /^\s*[-*•]\s+(.+)$/.exec(line);
        if (bulletMatch) {
          return (
            <View key={lineIdx} style={styles.bulletRow}>
              <Text maxFontSizeMultiplier={2} style={[styles.bulletDot, { color: theme.colors.accent }]}>
                •
              </Text>
              <Text
                maxFontSizeMultiplier={2}
                style={[
                  styles.bulletBody,
                  { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiRegular },
                ]}
              >
                {renderInlineSegments(
                  bulletMatch[1] ?? '',
                  `b_${lineIdx}`,
                  theme.colors.accent,
                  theme.colors.surfaceSecondary,
                  theme.fontFamilies.uiSemiBold,
                  theme.fontFamilies.displayMedium
                )}
              </Text>
            </View>
          );
        }

        return (
          <Text
            key={lineIdx}
            maxFontSizeMultiplier={2}
            style={[
              styles.paragraphBody,
              { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiRegular },
            ]}
          >
            {renderInlineSegments(
              line,
              `p_${lineIdx}`,
              theme.colors.accent,
              theme.colors.surfaceSecondary,
              theme.fontFamilies.uiSemiBold,
              theme.fontFamilies.displayMedium
            )}
          </Text>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { gap: 5, minWidth: 0 },
  spacer: { height: 4 },
  heading: { marginTop: 2, marginBottom: 2, letterSpacing: -0.3, flexShrink: 1 },
  bulletRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, paddingLeft: 2, minWidth: 0 },
  bulletDot: { fontSize: 15, lineHeight: 21, flexShrink: 0 },
  numberedIndex: { fontSize: 14, lineHeight: 21, flexShrink: 0, fontVariant: ['tabular-nums'] },
  bulletBody: { flex: 1, minWidth: 0, fontSize: 14, lineHeight: 21 },
  paragraphBody: { fontSize: 14, lineHeight: 21, flexShrink: 1 },
});
