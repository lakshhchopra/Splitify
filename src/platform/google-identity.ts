import * as Crypto from 'expo-crypto';

import GoogleIdentity from '../../modules/google-identity';

export type GoogleSignInFailure = 'cancelled' | 'no_account' | 'unavailable' | 'failed';

export class GoogleSignInError extends Error {
  readonly reason: GoogleSignInFailure;
  /** Google's own words, which name the cause of a wrong setup. */
  readonly detail: string;

  constructor(reason: GoogleSignInFailure, options?: ErrorOptions) {
    super(`Google sign-in: ${reason}`, options);
    this.detail = options?.cause instanceof Error ? options.cause.message : '';
    this.name = 'GoogleSignInError';
    this.reason = reason;
  }
}

export interface GoogleIdentityToken {
  readonly idToken: string;
  /** Supabase hashes this value and compares it with the nonce inside the token. */
  readonly rawNonce: string;
}

const REASONS: Record<string, GoogleSignInFailure> = {
  ERR_CANCELLED: 'cancelled',
  ERR_NO_ACCOUNT: 'no_account',
  ERR_UNAVAILABLE: 'unavailable',
};

const toHex = (bytes: Uint8Array): string =>
  Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');

export function randomHex(byteCount: number): string {
  return toHex(Crypto.getRandomBytes(byteCount));
}

export async function requestGoogleIdToken(webClientId: string): Promise<GoogleIdentityToken> {
  if (GoogleIdentity === null) throw new GoogleSignInError('unavailable');

  const rawNonce = randomHex(32);
  const hashedNonce = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, rawNonce);
  try {
    return { idToken: await GoogleIdentity.requestIdToken(webClientId, hashedNonce), rawNonce };
  } catch (error) {
    const code = error instanceof Error && 'code' in error ? String(error.code) : '';
    throw new GoogleSignInError(REASONS[code] ?? 'failed', { cause: error });
  }
}

/** Makes the next sign-in ask which account to use. */
export async function clearGoogleCredentialState(): Promise<void> {
  await GoogleIdentity?.clearCredentialState();
}

export function newId(): string {
  return Crypto.randomUUID();
}
