import { useCallback, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Eye, EyeOff, LogIn, Mail } from 'lucide-react-native';

import { AppButton, type AppButtonState, Card, Chip, PressableScale, TextField } from '@/components';
import {
  sendPasswordReset,
  signInWithEmail,
  signInWithGoogle,
  signUpWithEmail,
} from '@/features/auth/api';
import { AuthCancelledError } from '@/features/auth/authErrors';
import { showToast } from '@/lib/toastStore';
import { useTheme } from '@/theme';

export function SignInFormCard({ isTablet }: { isTablet: boolean }) {
  const { theme } = useTheme();
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [emailBtnState, setEmailBtnState] = useState<AppButtonState>('idle');
  const [emailError, setEmailError] = useState<string | undefined>(undefined);
  const [googleBtnState, setGoogleBtnState] = useState<AppButtonState>('idle');
  const [googleError, setGoogleError] = useState<string | undefined>(undefined);

  const handleEmailSubmit = useCallback(async () => {
    setEmailError(undefined);
    if (mode === 'signup' && name.trim().length < 2) {
      setEmailError('Please enter your name so Lumen can greet you.');
      setEmailBtnState('error');
      return;
    }
    if (!email.trim().includes('@')) {
      setEmailError('Enter a valid email address.');
      setEmailBtnState('error');
      return;
    }
    if (password.length < 6) {
      setEmailError('Password must be at least 6 characters.');
      setEmailBtnState('error');
      return;
    }

    setEmailBtnState('loading');
    try {
      if (mode === 'signin') {
        await signInWithEmail(email, password);
      } else {
        await signUpWithEmail(name, email, password);
      }
      setEmailBtnState('success');
    } catch (error: unknown) {
      setEmailError(error instanceof Error ? error.message : 'Unable to sign in.');
      setEmailBtnState('error');
    }
  }, [email, mode, name, password]);

  const handleForgotPassword = useCallback(async () => {
    if (!email.trim().includes('@')) {
      showToast({ message: 'Enter your email address first, then tap Forgot password.', variant: 'warning' });
      return;
    }
    try {
      await sendPasswordReset(email);
      showToast({ message: `Reset link sent to ${email.trim()}`, variant: 'success' });
    } catch (error: unknown) {
      showToast({
        message: error instanceof Error ? error.message : 'Could not send reset email.',
        variant: 'danger',
      });
    }
  }, [email]);

  const handleGoogleSignIn = useCallback(async () => {
    setGoogleError(undefined);
    setGoogleBtnState('loading');
    try {
      await signInWithGoogle();
      setGoogleBtnState('success');
    } catch (error: unknown) {
      if (error instanceof AuthCancelledError) {
        setGoogleBtnState('idle');
        return;
      }
      setGoogleError(error instanceof Error ? error.message : 'Google sign-in failed.');
      setGoogleBtnState('error');
    }
  }, []);

  return (
    <Card style={[styles.formCard, isTablet ? styles.tabletFormCard : undefined]} variant="default">
      <View style={styles.modeRow}>
        <Chip
          label="Sign In"
          onPress={() => {
            setMode('signin');
            setEmailError(undefined);
            setEmailBtnState('idle');
          }}
          selected={mode === 'signin'}
        />
        <Chip
          label="Create Account"
          onPress={() => {
            setMode('signup');
            setEmailError(undefined);
            setEmailBtnState('idle');
          }}
          selected={mode === 'signup'}
        />
      </View>

      <View style={styles.fields}>
        {mode === 'signup' ? (
          <TextField autoCapitalize="words" label="Your name" onChangeText={setName} value={name} />
        ) : null}
        <TextField
          autoCapitalize="none"
          autoComplete="email"
          keyboardType="email-address"
          label="Email address"
          onChangeText={setEmail}
          value={email}
        />
        <TextField
          autoCapitalize="none"
          label="Password"
          onChangeText={setPassword}
          rightSlot={
            <PressableScale
              accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}
              onPress={() => setShowPassword((prev) => !prev)}
              style={styles.eyeBtn}
            >
              {showPassword ? (
                <EyeOff size={18} color={theme.colors.textSecondary} strokeWidth={1.75} />
              ) : (
                <Eye size={18} color={theme.colors.textSecondary} strokeWidth={1.75} />
              )}
            </PressableScale>
          }
          secureTextEntry={!showPassword}
          value={password}
        />
      </View>

      {mode === 'signin' ? (
        <PressableScale onPress={handleForgotPassword} style={styles.forgotBtn}>
          <Text style={{ color: theme.colors.primary, fontFamily: theme.fontFamilies.uiSemiBold, fontSize: 13 }}>
            Forgot password?
          </Text>
        </PressableScale>
      ) : null}

      <AppButton
        errorMessage={emailError}
        fullWidth
        icon={<Mail size={16} color={theme.colors.onPrimary} strokeWidth={1.75} />}
        label={mode === 'signin' ? 'Sign In' : 'Create Account'}
        onPress={handleEmailSubmit}
        onResetState={() => setEmailBtnState('idle')}
        state={emailBtnState}
        successLabel="Signed in"
        variant="primary"
      />

      <View style={styles.dividerRow}>
        <View style={[styles.dividerLine, { backgroundColor: theme.colors.divider }]} />
        <Text style={{ color: theme.colors.textMuted, fontFamily: theme.fontFamilies.uiMedium, fontSize: 12 }}>
          OR
        </Text>
        <View style={[styles.dividerLine, { backgroundColor: theme.colors.divider }]} />
      </View>

      <AppButton
        errorMessage={googleError}
        fullWidth
        icon={<LogIn size={16} color={theme.colors.textPrimary} strokeWidth={1.75} />}
        label="Continue with Google"
        onPress={handleGoogleSignIn}
        onResetState={() => setGoogleBtnState('idle')}
        state={googleBtnState}
        successLabel="Connected"
        variant="secondary"
      />
    </Card>
  );
}

const styles = StyleSheet.create({
  formCard: { width: '100%' },
  tabletFormCard: { flex: 1, maxWidth: 460 },
  modeRow: { flexDirection: 'row', gap: 10, marginBottom: 16 },
  fields: { gap: 12, marginBottom: 8 },
  eyeBtn: { minHeight: 48, minWidth: 48, alignItems: 'center', justifyContent: 'center' },
  forgotBtn: { alignSelf: 'flex-end', justifyContent: 'center', marginBottom: 12 },
  dividerRow: { flexDirection: 'row', alignItems: 'center', gap: 12, marginVertical: 14 },
  dividerLine: { flex: 1, height: 1 },
});
