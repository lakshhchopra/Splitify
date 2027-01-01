import { isAuthRetryableFetchError, type SupabaseClient, type User } from '@supabase/supabase-js';
import { AppState } from 'react-native';

import type { AuthGateway, RestoreResult, SessionUser } from '@/features/auth/session-controller';

/** Opening the app without a connection must not wait for the token refresh to give up. */
const RESTORE_TIMEOUT_MS = 4_000;

/** Google controls this metadata and users can change it: use it for display, never for access. */
function toSessionUser(user: User): SessionUser {
  const name: unknown = user.user_metadata.full_name ?? user.user_metadata.name;
  return {
    id: user.id,
    email: user.email ?? null,
    name: typeof name === 'string' && name.trim() !== '' ? name.trim() : null,
  };
}

export function createAuthGateway({ auth }: SupabaseClient): AuthGateway {
  AppState.addEventListener('change', (state) => {
    if (state === 'active') void auth.startAutoRefresh();
    else void auth.stopAutoRefresh();
  });

  return {
    async restore(): Promise<RestoreResult> {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timeout = new Promise<RestoreResult>((resolve) => {
        timer = setTimeout(() => resolve({ kind: 'offline' }), RESTORE_TIMEOUT_MS);
      });
      const session = auth.getSession().then(({ data, error }): RestoreResult => {
        if (data.session) return { kind: 'session', user: toSessionUser(data.session.user) };
        return { kind: isAuthRetryableFetchError(error) ? 'offline' : 'none' };
      });
      try {
        return await Promise.race([session, timeout]);
      } finally {
        clearTimeout(timer);
      }
    },

    async signIn({ idToken, rawNonce }): Promise<SessionUser> {
      // Automated tests cannot use a Google account. This branch is removed from every other build.
      if (process.env.EXPO_PUBLIC_E2E === '1') {
        const test = await auth.signInWithPassword({ email: idToken, password: rawNonce });
        if (test.error) throw test.error;
        return toSessionUser(test.data.user);
      }
      const { data, error } = await auth.signInWithIdToken({
        provider: 'google',
        token: idToken,
        nonce: rawNonce,
      });
      if (error) throw error;
      return toSessionUser(data.user);
    },

    async signOut(): Promise<void> {
      // Local scope removes the session from this device first, even without a connection.
      await auth.signOut({ scope: 'local' });
    },

    onSignedOut(listener): () => void {
      const { data } = auth.onAuthStateChange((event) => {
        if (event === 'SIGNED_OUT') listener();
      });
      return () => data.subscription.unsubscribe();
    },
  };
}
