import { useState } from 'react';
import { Alert } from 'react-native';

import { useSession } from './session-context';

function confirmDiscard(unsent: number): Promise<boolean> {
  const items = unsent === 1 ? '1 item has' : `${unsent} items have`;
  return new Promise((resolve) => {
    Alert.alert(
      'Discard unsent items?',
      `${items} not been sent yet. Signing out deletes them from this phone.`,
      [
        { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
        { text: 'Discard and sign out', style: 'destructive', onPress: () => resolve(true) },
      ],
      { cancelable: true, onDismiss: () => resolve(false) },
    );
  });
}

/** Signs out, asking first when items on this phone have not reached the server. */
export function useSignOut(): { readonly busy: boolean; readonly signOut: () => Promise<void> } {
  const { controller } = useSession();
  const [busy, setBusy] = useState(false);

  const signOut = async () => {
    setBusy(true);
    try {
      const result = await controller.signOut({ discardUnsent: false });
      if (!result.done && (await confirmDiscard(result.unsent))) {
        await controller.signOut({ discardUnsent: true });
      }
    } catch {
      Alert.alert('Could not sign out', 'Something went wrong. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return { busy, signOut };
}
