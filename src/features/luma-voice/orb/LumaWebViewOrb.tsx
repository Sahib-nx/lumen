import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type ComponentType,
} from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import type { SharedValue } from 'react-native-reanimated';

import { LumaAudioVisualizer } from '../LumaAudioVisualizer';
import type { LumaVisualState } from '../lumaVoiceSessionManager';
import {
  buildOrbInjectScript,
  createOrbLevelThrottle,
  mapSessionToOrbState,
  parseOrbIncomingMessage,
  type LumaOrbState,
} from './lumaOrbBridge';
import { VOICE_CORE_HTML } from './voiceCoreBundle';

interface WebViewInstanceLike {
  injectJavaScript(script: string): void;
}

function loadWebViewComponent(): ComponentType<Record<string, unknown>> | null {
  if (Platform.OS === 'web') {
    return null;
  }
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('react-native-webview') as {
      WebView?: ComponentType<Record<string, unknown>>;
      default?: ComponentType<Record<string, unknown>>;
    };
    const comp = mod.WebView ?? mod.default ?? null;
    return comp;
  } catch {
    return null;
  }
}

export interface LumaWebViewOrbHandle {
  pushInputLevel: (level: number) => void;
  pushOutputLevel: (level: number) => void;
  setPaused: (paused: boolean) => void;
}

export interface LumaWebViewOrbProps {
  visualState: LumaVisualState;
  muted: boolean;
  /** Used only if WebView/WebGL is unavailable and we fall back to LumaAudioVisualizer. */
  inputLevel: SharedValue<number>;
  outputLevel: SharedValue<number>;
}

/**
 * Hosts the supplied Three.js WebGL "Voice Core" orb 100% locally inside an Android
 * WebView with zero external network calls and a typed RN -> JS bridge.
 * Falls back gracefully to the Reanimated orb if WebView or WebGL is unavailable.
 */
export const LumaWebViewOrb = forwardRef<LumaWebViewOrbHandle, LumaWebViewOrbProps>(
  function LumaWebViewOrb({ visualState, muted, inputLevel, outputLevel }, ref) {
    const WebViewComp = useMemo(() => loadWebViewComponent(), []);
    const webViewRef = useRef<WebViewInstanceLike | null>(null);
    const readyRef = useRef(false);
    const orbStateRef = useRef<LumaOrbState>('idle');
    const latestMappedRef = useRef({ state: 'idle' as LumaOrbState, label: 'Idle' });
    const levelThrottleRef = useRef(createOrbLevelThrottle(33, 0.015));
    const [webglFailed, setWebglFailed] = useState(false);

    const mapped = useMemo(
      () => mapSessionToOrbState(visualState, muted),
      [visualState, muted]
    );
    latestMappedRef.current = mapped;

    const source = useMemo(
      () => ({ html: VOICE_CORE_HTML, baseUrl: 'https://localhost' }),
      []
    );

    const injectSafe = useCallback((script: string) => {
      if (!readyRef.current || !webViewRef.current) {
        return;
      }
      try {
        webViewRef.current.injectJavaScript(script);
      } catch {
        // Ignore bridge errors during teardown
      }
    }, []);

    // Sync discrete visual state transitions immediately (never recreates WebView)
    useEffect(() => {
      orbStateRef.current = mapped.state;
      levelThrottleRef.current.reset();
      injectSafe(
        buildOrbInjectScript({ type: 'state', state: mapped.state, label: mapped.label })
      );
      if (mapped.state !== 'listening' && mapped.state !== 'talking') {
        injectSafe(buildOrbInjectScript({ type: 'level', level: 0 }));
      }
    }, [injectSafe, mapped.label, mapped.state]);

    // Cleanly stop the WebGL render loop on unmount
    useEffect(() => {
      const currentWebView = webViewRef;
      return () => {
        try {
          currentWebView.current?.injectJavaScript('window.lumaOrb && window.lumaOrb.dispose(); true;');
        } catch {
          // Ignore teardown errors
        }
        readyRef.current = false;
      };
    }, []);

    useImperativeHandle(
      ref,
      () => ({
        pushInputLevel(level: number) {
          // Only drive listening visuals from real microphone RMS when NOT muted
          if (orbStateRef.current !== 'listening') {
            return;
          }
          const check = levelThrottleRef.current.shouldSend(level, Date.now());
          if (check.send) {
            injectSafe(buildOrbInjectScript({ type: 'level', level: check.value }));
          }
        },
        pushOutputLevel(level: number) {
          // Only drive speaking visuals from real outgoing playback RMS
          if (orbStateRef.current !== 'talking') {
            return;
          }
          const check = levelThrottleRef.current.shouldSend(level, Date.now());
          if (check.send) {
            injectSafe(buildOrbInjectScript({ type: 'level', level: check.value }));
          }
        },
        setPaused(paused: boolean) {
          injectSafe(buildOrbInjectScript({ type: 'pause', paused }));
        },
      }),
      [injectSafe]
    );

    const handleMessage = useCallback(
      (event: { nativeEvent?: { data?: string } }) => {
        const raw = event?.nativeEvent?.data;
        if (typeof raw !== 'string') {
          return;
        }
        const msg = parseOrbIncomingMessage(raw);
        if (!msg) {
          return;
        }
        if (msg.type === 'ready') {
          readyRef.current = true;
          injectSafe(
            buildOrbInjectScript({
              type: 'state',
              state: latestMappedRef.current.state,
              label: latestMappedRef.current.label,
            })
          );
          return;
        }
        if (msg.type === 'webgl_error') {
          if (process.env.NODE_ENV !== 'test') {
            console.warn('[LumaOrb] Falling back to Reanimated orb:', msg.message);
          }
          setWebglFailed(true);
        }
      },
      [injectSafe]
    );

    if (!WebViewComp || webglFailed) {
      return (
        <View style={styles.fallbackStage}>
          <LumaAudioVisualizer
            inputLevel={inputLevel}
            muted={muted}
            outputLevel={outputLevel}
            visualState={visualState}
          />
        </View>
      );
    }

    const NativeWebView = WebViewComp;

    return (
      <NativeWebView
        ref={webViewRef}
        allowsInlineMediaPlayback
        bounces={false}
        domStorageEnabled={false}
        javaScriptEnabled
        mediaPlaybackRequiresUserAction
        mixedContentMode="never"
        onError={() => setWebglFailed(true)}
        onRenderProcessGone={() => setWebglFailed(true)}
        onMessage={handleMessage}
        originWhitelist={['*']}
        overScrollMode="never"
        scrollEnabled={false}
        showsHorizontalScrollIndicator={false}
        showsVerticalScrollIndicator={false}
        source={source}
        style={styles.webview}
      />
    );
  }
);

const styles = StyleSheet.create({
  webview: {
    flex: 1,
    backgroundColor: '#060310',
  },
  fallbackStage: {
    flex: 1,
    backgroundColor: '#060310',
    alignItems: 'center',
    justifyContent: 'center',
  },
});
