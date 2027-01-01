import { useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { ActivityIndicator, TouchableRipple } from 'react-native-paper';

import { AppText } from '@/components/app-text';
import { IconBadge, type IconName } from '@/components/icon';
import { Notice } from '@/components/layout';
import { Screen } from '@/components/screen';
import { Failure } from '@/components/state-views';
import { GoogleSignInError, type GoogleSignInFailure } from '@/platform/google-identity';
import { radius, spacing } from '@/theme/tokens';
import { usePalette } from '@/theme/use-palette';

import { GoogleLogo } from './google-logo';
import { useSession } from './session-context';

const FAILURE_MESSAGES: Record<GoogleSignInFailure, string> = {
  // Google also answers "cancelled" when it does not know this app, so silence would hide a fault.
  cancelled:
    'Sign-in was not completed. If you did not cancel it, this app or your account is not approved in Google Cloud yet.',
  no_account: 'Add a Google account in your phone settings, then try again.',
  unavailable: 'Google Play services is not available on this phone, so you cannot sign in.',
  failed: 'Google sign-in did not work. Please try again.',
};

interface Failed {
  readonly message: string;
  /** What Google or the server said, to help find the cause. */
  readonly detail: string;
}

function describeFailure(error: unknown): Failed {
  if (error instanceof GoogleSignInError) {
    return { message: FAILURE_MESSAGES[error.reason], detail: error.detail };
  }
  return {
    message: 'We could not sign you in. Check your connection and try again.',
    detail: error instanceof Error ? error.message : '',
  };
}

const FEATURES: readonly { icon: IconName; title: string; text: string }[] = [
  {
    icon: 'account-check-outline',
    title: 'Fair splits',
    text: 'Only the people who were there pay',
  },
  {
    icon: 'scale-balance',
    title: 'Clear balances',
    text: 'See who owes whom, and settle up',
  },
  {
    icon: 'lock-outline',
    title: 'Private',
    text: 'No ads, and encrypted on your phone',
  },
];

export function SignInScreen() {
  const { state, controller } = useSession();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<Failed | null>(null);

  const signIn = async () => {
    setBusy(true);
    setFailure(null);
    try {
      await controller.signIn();
    } catch (error) {
      setFailure(describeFailure(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen centered>
      <View style={styles.brand}>
        <Image
          source={require('../../../assets/logo.png')}
          style={styles.logo}
          accessibilityIgnoresInvertColors
        />
        <AppText variant="display">Splitify</AppText>
        <AppText color="textMuted" style={styles.center}>
          Split daily bills with the people you live with.
        </AppText>
      </View>
      <View style={styles.features}>
        {FEATURES.map(({ icon, title, text }) => (
          <View key={title} style={styles.feature}>
            <IconBadge name={icon} />
            <View style={styles.fill}>
              <AppText variant="label">{title}</AppText>
              <AppText variant="caption" color="textMuted">
                {text}
              </AppText>
            </View>
          </View>
        ))}
      </View>
      {state.status === 'expired' && (
        <Notice icon="account-clock-outline">
          {`Your session has ended. Sign in as ${state.user.email ?? 'the same person'} to keep the data on this phone. Signing in as someone else deletes it.`}
        </Notice>
      )}
      <Failure message={failure?.message ?? null} />
      {failure !== null && failure.detail !== '' && (
        <AppText variant="caption" color="textMuted" selectable>
          {`Details: ${failure.detail}`}
        </AppText>
      )}
      <GoogleButton busy={busy} onPress={() => void signIn()} />
      <AppText variant="caption" color="textMuted" style={styles.center}>
        Your account is created the first time you sign in.
      </AppText>
    </Screen>
  );
}

interface GoogleButtonProps {
  readonly busy: boolean;
  readonly onPress: () => void;
}

function GoogleButton({ busy, onPress }: GoogleButtonProps) {
  const palette = usePalette();
  return (
    <TouchableRipple
      borderless
      disabled={busy}
      accessibilityRole="button"
      accessibilityState={{ busy, disabled: busy }}
      accessibilityLabel="Continue with Google"
      onPress={onPress}
      style={[styles.google, { backgroundColor: palette.surface, borderColor: palette.border }]}
    >
      <View style={styles.googleContent}>
        {busy ? <ActivityIndicator size={20} /> : <GoogleLogo />}
        <AppText variant="label">Continue with Google</AppText>
      </View>
    </TouchableRipple>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  center: { textAlign: 'center' },
  brand: { alignItems: 'center', gap: spacing.sm },
  logo: { width: 88, height: 88, marginBottom: spacing.sm },
  features: { gap: spacing.md, paddingVertical: spacing.lg },
  feature: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  google: { borderRadius: radius.full, borderWidth: 1 },
  googleContent: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.md,
  },
});
