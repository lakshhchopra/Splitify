import { z } from 'zod';

import type { GoogleIdentityToken } from '@/platform/google-identity';
import type { KeyValueStore } from '@/platform/secure-storage';

const sessionUserSchema = z.object({
  id: z.string(),
  email: z.string().nullable(),
  name: z.string().nullable(),
});
export type SessionUser = Readonly<z.infer<typeof sessionUserSchema>>;

export type SessionState =
  | { readonly status: 'loading' }
  | { readonly status: 'signed_out' }
  /** The server ended the session. Local data is kept until someone signs in again. */
  | { readonly status: 'expired'; readonly user: SessionUser }
  | { readonly status: 'authenticated'; readonly user: SessionUser };

export type RestoreResult =
  | { readonly kind: 'session'; readonly user: SessionUser }
  /** A session is stored, but it could not be refreshed without a connection. */
  | { readonly kind: 'offline' }
  | { readonly kind: 'none' };

export interface AuthGateway {
  restore(): Promise<RestoreResult>;
  signIn(token: GoogleIdentityToken): Promise<SessionUser>;
  signOut(): Promise<void>;
  /** Reports every end of the session, including one caused by `signOut`. */
  onSignedOut(listener: () => void): () => void;
}

export interface LocalData {
  countUnsent(userId: string): Promise<number>;
  wipe(userId: string): Promise<void>;
}

export interface SessionDependencies {
  readonly auth: AuthGateway;
  readonly localData: LocalData;
  readonly storage: KeyValueStore;
  readonly requestIdToken: () => Promise<GoogleIdentityToken>;
  readonly clearCredentialState: () => Promise<void>;
}

export type SignOutResult =
  { readonly done: true } | { readonly done: false; readonly unsent: number };

/** Someone confirmed a sensitive action with a different Google account. */
export class WrongAccountError extends Error {}

/** The last person who used this device. It outlives the session, so local data can be matched. */
const LAST_USER_KEY = 'splitify.last-user';
/** Set while local data is being deleted, so that an interrupted deletion is finished later. */
const PENDING_WIPE_KEY = 'splitify.pending-wipe';

const LOADING: SessionState = { status: 'loading' };
const SIGNED_OUT: SessionState = { status: 'signed_out' };

/** The session state machine of specification 4.7 and 4.8. It has no user interface code. */
export class SessionController {
  private state: SessionState = LOADING;
  private readonly listeners = new Set<() => void>();
  private started = false;

  constructor(private readonly deps: SessionDependencies) {}

  readonly getState = (): SessionState => this.state;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  async start(): Promise<void> {
    if (this.started) return;
    this.started = true;
    this.deps.auth.onSignedOut(() => this.handleSessionEnded());
    try {
      await this.restore();
    } catch {
      this.setState(SIGNED_OUT);
    }
  }

  async signIn(): Promise<void> {
    const token = await this.deps.requestIdToken();
    const user = await this.deps.auth.signIn(token);
    try {
      await this.adoptUser(user);
    } catch (error) {
      // Never continue while another person's data may still be on the device.
      await this.deps.auth.signOut().catch(() => undefined);
      throw error;
    }
    this.setState({ status: 'authenticated', user });
  }

  /** Signs the same person in again, because sensitive actions need a recent sign-in. */
  async confirmIdentity(): Promise<void> {
    if (this.state.status !== 'authenticated') return;
    const { user } = this.state;
    const confirmed = await this.deps.auth.signIn(await this.deps.requestIdToken());
    if (confirmed.id === user.id) return;
    // Ends the other person's session. The local data stays for its owner.
    await this.deps.auth.signOut();
    throw new WrongAccountError();
  }

  /** Refuses while unsent items exist, unless the person has agreed to discard them. */
  async signOut(options: { readonly discardUnsent: boolean }): Promise<SignOutResult> {
    if (this.state.status !== 'authenticated') return { done: true };
    const { user } = this.state;

    if (!options.discardUnsent) {
      const unsent = await this.deps.localData.countUnsent(user.id);
      if (unsent > 0) return { done: false, unsent };
    }

    // Leaving the authenticated state first unmounts every screen that reads the database.
    this.setState(LOADING);
    try {
      await this.deps.storage.setItem(PENDING_WIPE_KEY, user.id);
      // The marker is kept if the deletion fails, and the next start or sign-in retries it.
      await this.finishPendingWipe().catch(() => undefined);
      await this.deps.auth.signOut();
      await this.deps.clearCredentialState().catch(() => undefined);
    } finally {
      this.setState(SIGNED_OUT);
    }
    return { done: true };
  }

  private async restore(): Promise<void> {
    if (await this.finishPendingWipe()) {
      // The app was closed in the middle of a sign-out, so the session must end as well.
      await this.deps.auth.signOut();
      this.setState(SIGNED_OUT);
      return;
    }

    const lastUser = await this.readLastUser();
    const result = await this.deps.auth.restore();
    if (result.kind === 'session') {
      await this.adoptUser(result.user);
      this.setState({ status: 'authenticated', user: result.user });
    } else if (lastUser === null) {
      this.setState(SIGNED_OUT);
    } else {
      const status = result.kind === 'offline' ? 'authenticated' : 'expired';
      this.setState({ status, user: lastUser });
    }
  }

  private handleSessionEnded(): void {
    if (this.state.status === 'authenticated') {
      this.setState({ status: 'expired', user: this.state.user });
    }
  }

  /** Deletes a previous person's data before the new person's data can be opened. */
  private async adoptUser(user: SessionUser): Promise<void> {
    await this.finishPendingWipe();
    const lastUser = await this.readLastUser();
    if (lastUser !== null && lastUser.id !== user.id) {
      await this.deps.storage.setItem(PENDING_WIPE_KEY, lastUser.id);
      await this.finishPendingWipe();
    }
    await this.deps.storage.setItem(LAST_USER_KEY, JSON.stringify(user));
  }

  private async finishPendingWipe(): Promise<boolean> {
    const userId = await this.deps.storage.getItem(PENDING_WIPE_KEY);
    if (userId === null) return false;
    await this.deps.localData.wipe(userId);
    await this.deps.storage.removeItem(LAST_USER_KEY);
    await this.deps.storage.removeItem(PENDING_WIPE_KEY);
    return true;
  }

  private async readLastUser(): Promise<SessionUser | null> {
    const stored = await this.deps.storage.getItem(LAST_USER_KEY);
    if (stored === null) return null;
    try {
      return sessionUserSchema.parse(JSON.parse(stored));
    } catch {
      return null;
    }
  }

  private setState(state: SessionState): void {
    this.state = state;
    for (const listener of this.listeners) listener();
  }
}
