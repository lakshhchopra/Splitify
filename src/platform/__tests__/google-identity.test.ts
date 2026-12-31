import { createHash } from 'node:crypto';

import GoogleIdentity from '../../../modules/google-identity';
import { requestGoogleIdToken } from '../google-identity';

jest.mock('../../../modules/google-identity', () => ({
  __esModule: true,
  default: { requestIdToken: jest.fn(), clearCredentialState: jest.fn() },
}));
jest.mock('expo-crypto', () => {
  const crypto = jest.requireActual<typeof import('node:crypto')>('node:crypto');
  return {
    CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
    getRandomBytes: (count: number) => new Uint8Array(crypto.randomBytes(count)),
    digestStringAsync: async (_algorithm: string, data: string) =>
      crypto.createHash('sha256').update(data).digest('hex'),
  };
});

const requestIdToken = jest.mocked(GoogleIdentity!.requestIdToken);

test('sends Google only the hash of a new random nonce', async () => {
  requestIdToken.mockResolvedValue('token');
  const first = await requestGoogleIdToken('client');
  const second = await requestGoogleIdToken('client');

  expect(first.idToken).toBe('token');
  expect(first.rawNonce).toMatch(/^[0-9a-f]{64}$/);
  expect(first.rawNonce).not.toBe(second.rawNonce);
  const hash = createHash('sha256').update(first.rawNonce).digest('hex');
  expect(requestIdToken).toHaveBeenNthCalledWith(1, 'client', hash);
});

test.each([
  ['ERR_CANCELLED', 'cancelled'],
  ['ERR_NO_ACCOUNT', 'no_account'],
  ['ERR_UNAVAILABLE', 'unavailable'],
  ['ERR_OTHER', 'failed'],
])('maps %s to %s', async (code, reason) => {
  requestIdToken.mockRejectedValue(Object.assign(new Error('native'), { code }));
  await expect(requestGoogleIdToken('client')).rejects.toMatchObject({ reason });
});
