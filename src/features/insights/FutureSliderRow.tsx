import { useMemo, useState } from 'react';
import { Minus, Plus } from 'lucide-react-native';
import { StyleSheet, Text, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { runOnJS } from 'react-native-reanimated';

import { PressableScale } from '@/components';
import { useTheme } from '@/theme';

export function FutureSliderRow({
  label,
  valueLabel,
  ratio,
  onStep,
  onScrubRatio,
}: {
  label: string;
  valueLabel: string;
  ratio: number;
  onStep: (delta: -1 | 1) => void;
  onScrubRatio: (nextRatio: number) => void;
}) {
  const { theme } = useTheme();
  const [trackWidth, setTrackWidth] = useState(200);
  const clamped = Math.max(0, Math.min(1, ratio));

  const pan = useMemo(
    () =>
      Gesture.Pan()
        .onUpdate((evt) => {
          const next = Math.max(0, Math.min(1, evt.x / Math.max(1, trackWidth)));
          runOnJS(onScrubRatio)(next);
        })
        .onEnd((evt) => {
          const next = Math.max(0, Math.min(1, evt.x / Math.max(1, trackWidth)));
          runOnJS(onScrubRatio)(next);
        }),
    [onScrubRatio, trackWidth]
  );

  return (
    <View style={styles.sliderBlock}>
      <View style={styles.sliderHeader}>
        <Text
          style={[
            styles.sliderLabel,
            { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.uiMedium },
          ]}
        >
          {label}
        </Text>
        <Text
          style={[
            styles.sliderValue,
            { color: theme.colors.primary, fontFamily: theme.fontFamilies.displayBold },
          ]}
        >
          {valueLabel}
        </Text>
      </View>

      <View style={styles.sliderControls}>
        <PressableScale
          accessibilityLabel={`Decrease ${label}`}
          haptic="selection"
          onPress={() => onStep(-1)}
          style={[
            styles.stepBtn,
            { borderColor: theme.colors.border, backgroundColor: theme.colors.surfaceSecondary },
          ]}
        >
          <Minus color={theme.colors.textPrimary} size={15} strokeWidth={1.75} />
        </PressableScale>

        <GestureDetector gesture={pan}>
          <View
            onLayout={(e) => setTrackWidth(e.nativeEvent.layout.width)}
            style={[styles.track, { backgroundColor: theme.colors.surfaceSecondary }]}
          >
            <View
              style={[
                styles.trackFill,
                { width: `${clamped * 100}%`, backgroundColor: theme.colors.primary },
              ]}
            />
            <View
              style={[
                styles.thumb,
                {
                  left: `${Math.min(92, Math.max(0, clamped * 100 - 4))}%`,
                  backgroundColor: theme.colors.surface,
                  borderColor: theme.colors.primary,
                },
              ]}
            />
          </View>
        </GestureDetector>

        <PressableScale
          accessibilityLabel={`Increase ${label}`}
          haptic="selection"
          onPress={() => onStep(1)}
          style={[
            styles.stepBtn,
            { borderColor: theme.colors.border, backgroundColor: theme.colors.surfaceSecondary },
          ]}
        >
          <Plus color={theme.colors.textPrimary} size={15} strokeWidth={1.75} />
        </PressableScale>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  sliderBlock: { marginBottom: 12 },
  sliderHeader: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 8 },
  sliderLabel: { fontSize: 13 },
  sliderValue: { fontSize: 14, fontVariant: ['tabular-nums'] },
  sliderControls: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  stepBtn: {
    width: 48,
    height: 48,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  track: {
    flex: 1,
    height: 10,
    borderRadius: 999,
    justifyContent: 'center',
    position: 'relative',
  },
  trackFill: { height: 10, borderRadius: 999 },
  thumb: { position: 'absolute', width: 20, height: 20, borderRadius: 10, borderWidth: 2 },
});
