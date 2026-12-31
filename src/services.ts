import { LocalDatabase } from '@/data/local/local-database';
import { createAuthGateway } from '@/data/remote/auth-gateway';
import { SessionController } from '@/features/auth/session-controller';
import { loadConfig, type AppConfig } from '@/platform/config';
import {
  clearGoogleCredentialState,
  randomHex,
  requestGoogleIdToken,
} from '@/platform/google-identity';
import { secureStorage } from '@/platform/secure-storage';

export interface Services {
  readonly session: SessionController;
  readonly localDatabase: LocalDatabase;
}

function createServices(config: AppConfig): Services {
  const localDatabase = new LocalDatabase(secureStorage, randomHex);
  const session = new SessionController({
    auth: createAuthGateway(config, secureStorage),
    localData: localDatabase,
    storage: secureStorage,
    requestIdToken: () => requestGoogleIdToken(config.googleWebClientId),
    clearCredentialState: clearGoogleCredentialState,
  });
  return { session, localDatabase };
}

const config = loadConfig();

/** The one place where the parts of the app are connected. Null when the build has no valid setup. */
export const services: Services | null = config.ok ? createServices(config.config) : null;
export const invalidSettings: readonly string[] = config.ok ? [] : config.invalid;
