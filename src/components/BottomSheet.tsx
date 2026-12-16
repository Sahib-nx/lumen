import { useCallback, useEffect, useState, type ReactNode } from 'react';
import {
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { BlurView } from 'expo-blur';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { hapticLight } from '@/lib/haptics';
import { useTheme } from '@/theme';
import { useBlurTarget } from './BlurTargetContext';

export interface BottomSheetProps {
  visible: boolean;
  onClose: () => void;
  title?: string;
  children: ReactNode;
}

const SHEET_SPRING = {
  damping: 24,
  stiffness: 280,
  mass: 0.85,
};

export function BottomSheet({ visible, onClose, title, children }: BottomSheetProps) {
  const { theme } = useTheme();
  const insets = useSafeAreaInsets();
  const { height: screenHeight } = useWindowDimensions();
  const reducedMotion = useReducedMotion();
  const blurTarget = useBlurTarget();
  const [rendered, setRendered] = useState(visible);

  if (visible && !rendered) {
    setRendered(true);
  }

  const translateY = useSharedValue(screenHeight);
  const backdropOpacity = useSharedValue(0);

  useEffect(() => {
    if (visible) {
      void hapticLight();
      if (reducedMotion) {
        translateY.set(0);
        backdropOpacity.set(1);
      } else {
        translateY.set(withSpring(0, SHEET_SPRING));
        backdropOpacity.set(withTiming(1, { duration: 220 }));
      }
      return undefined;
    }

    if (rendered) {
      if (reducedMotion) {
        translateY.set(screenHeight);
        backdropOpacity.set(0);
        const timer = setTimeout(() => setRendered(false), 0);
        return () => clearTimeout(timer);
      }
      backdropOpacity.set(withTiming(0, { duration: 180 }));
      translateY.set(
        withTiming(screenHeight, { duration: 200 }, (finished) => {
          if (finished) {
            runOnJS(setRendered)(false);
          }
        })
      );
    }
    return undefined;
  }, [backdropOpacity, reducedMotion, rendered, screenHeight, translateY, visible]);

  const dismiss = useCallback(() => {
    onClose();
  }, [onClose]);

  const panGesture = Gesture.Pan()
    .onUpdate((event) => {
      if (event.translationY > 0) {
        translateY.set(event.translationY);
      }
    })
    .onEnd((event) => {
      if (event.translationY > 90 || event.velocityY > 700) {
        runOnJS(dismiss)();
      } else {
        translateY.set(withSpring(0, SHEET_SPRING));
      }
    });

  const sheetStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: translateY.value }],
  }));

  const backdropStyle = useAnimatedStyle(() => ({
    opacity: backdropOpacity.value,
  }));

  if (!rendered) {
    return null;
  }

  const useAndroidBlur = Platform.OS === 'android' && Boolean(blurTarget?.current);

  return (
    <Modal transparent visible={rendered} animationType="none" onRequestClose={dismiss} statusBarTranslucent>
      <GestureHandlerRootView style={styles.root}>
        <Animated.View style={[styles.backdrop, backdropStyle]}>
          <Pressable style={StyleSheet.absoluteFill} onPress={dismiss} />
        </Animated.View>

        <GestureDetector gesture={panGesture}>
          <Animated.View
            style={[
              styles.sheet,
              sheetStyle,
              {
                paddingBottom: Math.max(insets.bottom, 20) + 12,
                backgroundColor: theme.colors.sheetBg,
                borderColor: theme.colors.glassBorder,
              },
            ]}
          >
            <BlurView
              blurTarget={blurTarget ?? undefined}
              blurMethod={useAndroidBlur ? 'dimezisBlurViewSdk31Plus' : 'none'}
              intensity={45}
              tint={theme.colors.blurTint}
              style={StyleSheet.absoluteFill}
            />
            <View style={styles.handleWrap}>
              <View style={[styles.handle, { backgroundColor: theme.colors.textMuted }]} />
            </View>
            {title ? (
              <Text
                style={[
                  styles.title,
                  { color: theme.colors.textPrimary, fontFamily: theme.fontFamilies.displayBold },
                ]}
              >
                {title}
              </Text>
            ) : null}
            <View style={styles.content}>{children}</View>
          </Animated.View>
        </GestureDetector>
      </GestureHandlerRootView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    justifyContent: 'flex-end',
    alignItems: 'center',
  },
  backdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(5, 3, 18, 0.6)',
  },
  sheet: {
    width: '100%',
    maxWidth: 640,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderWidth: 1,
    borderBottomWidth: 0,
    overflow: 'hidden',
    paddingHorizontal: 20,
    paddingTop: 10,
  },
  handleWrap: {
    alignItems: 'center',
    paddingVertical: 8,
  },
  handle: {
    width: 40,
    height: 4,
    borderRadius: 999,
    opacity: 0.65,
  },
  title: {
    fontSize: 20,
    letterSpacing: -0.4,
    marginTop: 4,
    marginBottom: 14,
  },
  content: {
    gap: 12,
  },
});
