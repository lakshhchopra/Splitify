import { initializeApp } from 'firebase/app';
import {
  browserPopupRedirectResolver,
  browserSessionPersistence,
  connectAuthEmulator,
  indexedDBLocalPersistence,
  initializeAuth,
} from 'firebase/auth';
import {
  clearIndexedDbPersistence,
  connectFirestoreEmulator,
  initializeFirestore,
  memoryLocalCache,
  persistentLocalCache,
  persistentMultipleTabManager,
  terminate,
  type Firestore,
} from 'firebase/firestore';
import { connectFunctionsEmulator, getFunctions } from 'firebase/functions';

import { settings } from './settings';

/** Everything except a real release talks to the emulators on this computer. */
export const emulated = import.meta.env.MODE !== 'production';
const HOST = '127.0.0.1';
const REGION = 'asia-south1';

const env = import.meta.env;
/** These values are public: they only say which project this is. The rules protect the data. */
export const app = initializeApp(
  emulated
    ? {
        apiKey: 'demo',
        projectId: 'demo-splitify',
        authDomain: 'localhost',
        appId: 'demo',
        storageBucket: 'demo-splitify.appspot.com',
      }
    : {
        apiKey: env.VITE_FIREBASE_API_KEY,
        projectId: env.VITE_FIREBASE_PROJECT_ID,
        authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
        appId: env.VITE_FIREBASE_APP_ID,
        storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET,
      },
);

export const auth = initializeAuth(app, {
  persistence: [indexedDBLocalPersistence, browserSessionPersistence],
  popupRedirectResolver: browserPopupRedirectResolver,
});
export const functions = getFunctions(app, REGION);

if (emulated) {
  connectAuthEmulator(auth, `http://${HOST}:9099`, { disableWarnings: true });
  connectFunctionsEmulator(functions, HOST, 5001);
}

if (!emulated && env.VITE_RECAPTCHA_KEY) {
  const { initializeAppCheck, ReCaptchaEnterpriseProvider } = await import('firebase/app-check');
  initializeAppCheck(app, {
    provider: new ReCaptchaEnterpriseProvider(env.VITE_RECAPTCHA_KEY),
    isTokenAutoRefreshEnabled: true,
  });
}

let database: Firestore | null = null;

function create(persistent: boolean): Firestore {
  const db = initializeFirestore(app, {
    localCache: persistent
      ? persistentLocalCache({ tabManager: persistentMultipleTabManager() })
      : memoryLocalCache(),
  });
  if (emulated) connectFirestoreEmulator(db, HOST, 8080);
  return db;
}

/**
 * Opens the database for a person. On a trusted device it keeps a copy for offline use. A copy of
 * someone else, or of a group that this person had to leave, is deleted first.
 */
export async function openDatabase(uid: string): Promise<void> {
  if (database !== null) return;
  const other = settings.lastUser !== null && settings.lastUser !== uid;
  if (settings.trusted && (other || settings.clearCache)) {
    const old = create(true);
    await clearIndexedDbPersistence(old).catch(() => undefined);
    await terminate(old);
  }
  settings.clearCache = false;
  settings.lastUser = uid;
  database = create(settings.trusted);
}

export function db(): Firestore {
  if (database === null) throw new Error('The database is not open');
  return database;
}

/** Stops all listeners and deletes the copy on this device. */
export async function deleteDatabase(): Promise<void> {
  if (database === null) return;
  const old = database;
  database = null;
  await terminate(old);
  await clearIndexedDbPersistence(old).catch(() => undefined);
}
