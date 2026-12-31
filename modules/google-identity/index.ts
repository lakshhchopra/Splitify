import { requireOptionalNativeModule } from 'expo';

interface GoogleIdentityModule {
  /** Shows the Google account sheet and resolves with an ID token bound to the hashed nonce. */
  requestIdToken(serverClientId: string, hashedNonce: string): Promise<string>;
  clearCredentialState(): Promise<void>;
}

/** Null on platforms without the native module, such as iOS, which is not supported yet. */
export default requireOptionalNativeModule<GoogleIdentityModule>('GoogleIdentity');
