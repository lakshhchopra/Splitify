import { LocalDatabase } from '@/data/local/local-database';
import { Replica } from '@/data/local/replica';
import { createAuthGateway } from '@/data/remote/auth-gateway';
import type { RemoteApi } from '@/data/remote/remote-api';
import { createSupabaseClient } from '@/data/remote/supabase-client';
import { createSupabaseRemote } from '@/data/remote/supabase-remote';
import { SyncEngine } from '@/data/sync/sync-engine';
import { SessionController } from '@/features/auth/session-controller';
import { loadConfig, type AppConfig } from '@/platform/config';
import {
  clearGoogleCredentialState,
  newId,
  randomHex,
  requestGoogleIdToken,
  type GoogleIdentityToken,
} from '@/platform/google-identity';
import { secureStorage } from '@/platform/secure-storage';

export interface Services {
  readonly session: SessionController;
  readonly remote: RemoteApi;
  /** Opens the encrypted database of a signed-in person. */
  readonly openData: (userId: string) => Promise<SyncEngine>;
}

function requestIdToken(config: AppConfig): Promise<GoogleIdentityToken> {
  // See the matching branch in the auth gateway.
  if (process.env.EXPO_PUBLIC_E2E === '1') {
    return Promise.resolve({
      idToken: process.env.EXPO_PUBLIC_E2E_EMAIL ?? 'e2e-sign-in',
      rawNonce: process.env.EXPO_PUBLIC_E2E_PASSWORD ?? '',
    });
  }
  return requestGoogleIdToken(config.googleWebClientId);
}

function createServices(config: AppConfig): Services {
  const client = createSupabaseClient(config, secureStorage);
  const remote = createSupabaseRemote(client);
  const localDatabase = new LocalDatabase(secureStorage, randomHex);
  const session = new SessionController({
    auth: createAuthGateway(client),
    localData: localDatabase,
    storage: secureStorage,
    requestIdToken: () => requestIdToken(config),
    clearCredentialState: clearGoogleCredentialState,
  });
  let current: SyncEngine | null = null;
  return {
    session,
    remote,
    async openData(userId) {
      // Two engines must never write to the same database.
      await current?.stop();
      const replica = new Replica(await localDatabase.open(userId));
      const engine = new SyncEngine({ replica, remote, newId });
      await engine.load();
      current = engine;
      return engine;
    },
  };
}

const config = loadConfig();

/** The one place where the parts of the app are connected. Null when the build has no valid setup. */
export const services: Services | null = config.ok ? createServices(config.config) : null;
export const invalidSettings: readonly string[] = config.ok ? [] : config.invalid;
