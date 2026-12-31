import { useState } from 'react';

import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { Screen } from '@/components/screen';
import { GoogleSignInError, type GoogleSignInFailure } from '@/platform/google-identity';

import { useSession } from './session-context';

const FAILURE_MESSAGES: Record<GoogleSignInFailure, string | null> = {
  cancelled: null,
  no_account: 'Add a Google account in your phone settings, then try again.',
  unavailable: 'Google Play services is not available on this phone, so you cannot sign in.',
  failed: 'Google sign-in did not work. Please try again.',
};

function describeFailure(error: unknown): string | null {
  if (error instanceof GoogleSignInError) return FAILURE_MESSAGES[error.reason];
  return 'We could not sign you in. Check your connection and try again.';
}

export function SignInScreen() {
  const { state, controller } = useSession();
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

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
      <AppText variant="title">Splitify</AppText>
      <AppText color="textMuted">Split daily bills with the people you live with.</AppText>
      {state.status === 'expired' && (
        <AppText>
          {`Your session has ended. Sign in as ${state.user.email ?? 'the same person'} to keep the data on this phone. Signing in as someone else deletes it.`}
        </AppText>
      )}
      <Button label="Continue with Google" busy={busy} onPress={() => void signIn()} />
      {failure !== null && (
        <AppText accessibilityLiveRegion="polite" color="danger">
          {failure}
        </AppText>
      )}
      <AppText variant="caption" color="textMuted">
        Your account is created the first time you sign in.
      </AppText>
    </Screen>
  );
}
