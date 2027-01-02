import {
  GoogleAuthProvider,
  browserSessionPersistence,
  indexedDBLocalPersistence,
  onAuthStateChanged,
  reauthenticateWithPopup,
  setPersistence,
  signInWithCredential,
  signInWithPopup,
  signInWithRedirect,
  signOut as firebaseSignOut,
  type User,
} from 'firebase/auth';
import { useSyncExternalStore } from 'react';

import { auth, deleteDatabase, openDatabase } from './firebase';
import { stopAll } from './live';
import { clearOutbox } from './outbox';
import { settings } from './settings';

export type Session =
  | { readonly status: 'loading' }
  | { readonly status: 'signedOut' }
  | { readonly status: 'signedIn'; readonly user: User };

let session: Session = { status: 'loading' };
const listeners = new Set<() => void>();
function update(next: Session): void {
  session = next;
  listeners.forEach((notify) => notify());
}

const channel = new BroadcastChannel('splitify-session');
channel.onmessage = () => {
  // Another tab signed out. This one must let go of the data before it can be deleted.
  stopAll();
  void deleteDatabase().finally(() => location.replace('/'));
};

onAuthStateChanged(auth, (user) => {
  if (user === null) return update({ status: 'signedOut' });
  void openDatabase(user.uid).then(() => update({ status: 'signedIn', user }));
});

export function useSession(): Session {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => session,
  );
}

const provider = new GoogleAuthProvider();
provider.setCustomParameters({ prompt: 'select_account' });

const errorCode = (error: unknown): string =>
  error instanceof Error && 'code' in error ? String(error.code) : '';

const SIGN_IN_MESSAGES: Record<string, string> = {
  'auth/popup-closed-by-user': 'Sign-in was not completed.',
  'auth/cancelled-popup-request': 'Sign-in was not completed.',
  'auth/network-request-failed': 'No connection. Check it and try again.',
  'auth/unauthorized-domain': 'This address is not allowed to sign in yet.',
  'auth/operation-not-allowed': 'Google sign-in is not switched on for this project yet.',
  'auth/user-disabled': 'This account is blocked.',
};

/** Chosen before the button is pressed, so that the browser lets Google's window open at once. */
export async function chooseDevice(trusted: boolean): Promise<void> {
  settings.trusted = trusted;
  await setPersistence(auth, trusted ? indexedDBLocalPersistence : browserSessionPersistence);
}

/** Shows Google's own page. Throws an error with a message for the person. */
export async function signIn(): Promise<void> {
  try {
    await signInWithPopup(auth, provider);
  } catch (error) {
    const code = errorCode(error);
    if (
      code === 'auth/popup-blocked' ||
      code === 'auth/operation-not-supported-in-this-environment'
    ) {
      await signInWithRedirect(auth, provider);
      return;
    }
    const known = SIGN_IN_MESSAGES[code];
    throw new Error(known ?? `Google sign-in did not work. Please try again. (${code})`, {
      cause: error,
    });
  }
}

/** Deleting an account needs a fresh sign-in. */
export async function confirmIdentity(): Promise<void> {
  const user = auth.currentUser;
  if (user === null) throw new Error('Please sign in again.');
  await reauthenticateWithPopup(user, provider);
  await user.getIdToken(true);
}

/** Signs out and removes everything about this person from the browser. */
export async function signOut(): Promise<void> {
  channel.postMessage('signed-out');
  await clearOutbox();
  stopAll();
  await deleteDatabase();
  settings.lastUser = null;
  settings.lastGroup = null;
  settings.trusted = false;
  await firebaseSignOut(auth);
  location.replace('/');
}

if (import.meta.env.MODE === 'e2e') {
  // The tests cannot use Google's page. This code is not in a real release, and a check makes sure.
  Object.assign(window, {
    e2eSignIn: async (email: string, name: string, trusted: boolean) => {
      settings.trusted = trusted;
      await setPersistence(auth, trusted ? indexedDBLocalPersistence : browserSessionPersistence);
      const token = JSON.stringify({ sub: email, email, name, email_verified: true });
      await signInWithCredential(auth, GoogleAuthProvider.credential(token));
    },
  });
}
