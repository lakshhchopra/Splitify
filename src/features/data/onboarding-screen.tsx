import { useState } from 'react';

import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { TextField, Toggle } from '@/components/form';
import { Screen } from '@/components/screen';
import { Failure } from '@/components/state-views';
import { useSession } from '@/features/auth/session-context';
import { PrivacyText } from '@/features/profile/privacy-text';

import { useAction } from './use-command';

interface OnboardingScreenProps {
  readonly onAccept: (name: string) => Promise<void>;
  readonly onSignOut: () => void;
}

/** Shown once. The account does not exist until the person has agreed. */
export function OnboardingScreen({ onAccept, onSignOut }: OnboardingScreenProps) {
  const { state } = useSession();
  const googleName = state.status === 'authenticated' ? state.user.name : null;
  const [name, setName] = useState(googleName?.slice(0, 60) ?? '');
  const [agreed, setAgreed] = useState(false);
  const { busy, failure, setFailure, perform } = useAction();

  const accept = () => {
    if (name.trim() === '') return setFailure('Enter your name.');
    if (!agreed) return setFailure('Please confirm before you continue.');
    void perform(() => onAccept(name.trim()));
  };

  return (
    <Screen>
      <AppText variant="title">Welcome to Splitify</AppText>
      <AppText color="textMuted">Please read this before your account is created.</AppText>
      <PrivacyText />
      <TextField
        icon="account-outline"
        label="Your name, as your groups will see it"
        value={name}
        onChangeText={setName}
        maxLength={60}
      />
      <Toggle
        label="I am 18 or older, and I agree that my data is used as described"
        value={agreed}
        onChange={setAgreed}
      />
      <Failure message={failure} />
      <Button icon="check" label="Create my account" busy={busy} onPress={accept} />
      <Button label="Sign out" variant="secondary" onPress={onSignOut} />
    </Screen>
  );
}
