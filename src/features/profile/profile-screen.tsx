import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { Screen } from '@/components/screen';
import { useSession } from '@/features/auth/session-context';
import { useSignOut } from '@/features/auth/use-sign-out';

export function ProfileScreen() {
  const { state } = useSession();
  const { busy, signOut } = useSignOut();
  if (state.status !== 'authenticated') return null;

  const { name, email } = state.user;
  return (
    <Screen>
      <AppText variant="title">{name ?? 'Your profile'}</AppText>
      {email !== null && <AppText color="textMuted">{email}</AppText>}
      <Button label="Sign out" variant="secondary" busy={busy} onPress={() => void signOut()} />
    </Screen>
  );
}
