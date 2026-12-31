import { SessionController, type RestoreResult, type SessionUser } from '../session-controller';

const ASHA: SessionUser = { id: 'asha', email: 'asha@example.com', name: 'Asha' };
const RAVI: SessionUser = { id: 'ravi', email: 'ravi@example.com', name: 'Ravi' };

function setUp(restored: RestoreResult, items = new Map<string, string>()) {
  let endSession = () => undefined as void;
  const calls: string[] = [];
  const auth = {
    restore: jest.fn(async () => restored),
    signIn: jest.fn(async () => ASHA),
    signOut: jest.fn(async () => {
      calls.push('sign out');
      endSession();
    }),
    onSignedOut: (listener: () => void) => {
      endSession = listener;
      return () => undefined;
    },
  };
  const localData = {
    countUnsent: jest.fn(async () => 0),
    wipe: jest.fn(async (userId: string) => void calls.push(`wipe ${userId}`)),
  };
  const controller = new SessionController({
    auth,
    localData,
    storage: {
      getItem: async (key) => items.get(key) ?? null,
      setItem: async (key, value) => void items.set(key, value),
      removeItem: async (key) => void items.delete(key),
    },
    requestIdToken: async () => ({ idToken: 'token', rawNonce: 'nonce' }),
    clearCredentialState: async () => undefined,
  });
  return { auth, calls, controller, items, localData, endSession: () => endSession() };
}

async function signedIn(user = ASHA) {
  const context = setUp({ kind: 'session', user });
  await context.controller.start();
  return context;
}

test('a fresh install is signed out', async () => {
  const { controller } = setUp({ kind: 'none' });
  expect(controller.getState()).toEqual({ status: 'loading' });
  await controller.start();
  expect(controller.getState()).toEqual({ status: 'signed_out' });
});

test('restores a stored session', async () => {
  const { controller } = await signedIn();
  expect(controller.getState()).toEqual({ status: 'authenticated', user: ASHA });
});

test('opens without a connection for the last person only', async () => {
  const { items } = await signedIn();
  const known = setUp({ kind: 'offline' }, items);
  await known.controller.start();
  expect(known.controller.getState()).toEqual({ status: 'authenticated', user: ASHA });

  const unknown = setUp({ kind: 'offline' });
  await unknown.controller.start();
  expect(unknown.controller.getState()).toEqual({ status: 'signed_out' });
});

test('a session ended by the server keeps the local data', async () => {
  const { controller, endSession, localData, items } = await signedIn();
  endSession();
  expect(controller.getState()).toEqual({ status: 'expired', user: ASHA });

  const restarted = setUp({ kind: 'none' }, items);
  await restarted.controller.start();
  expect(restarted.controller.getState()).toEqual({ status: 'expired', user: ASHA });

  await restarted.controller.signIn();
  expect(restarted.controller.getState()).toEqual({ status: 'authenticated', user: ASHA });
  expect(localData.wipe).not.toHaveBeenCalled();
  expect(restarted.localData.wipe).not.toHaveBeenCalled();
});

test("signing in as someone else deletes the previous person's data first", async () => {
  const { controller, endSession, calls } = await signedIn(RAVI);
  endSession();
  await controller.signIn();
  expect(calls).toEqual(['wipe ravi']);
  expect(controller.getState()).toEqual({ status: 'authenticated', user: ASHA });
});

test("does not sign in while the previous person's data cannot be deleted", async () => {
  const { controller, endSession, localData, auth } = await signedIn(RAVI);
  endSession();
  localData.wipe.mockRejectedValue(new Error('busy'));
  await expect(controller.signIn()).rejects.toThrow('busy');
  expect(auth.signOut).toHaveBeenCalled();
  expect(controller.getState()).toEqual({ status: 'expired', user: RAVI });
});

test('sign-out stops when unsent items exist, until discarding is confirmed', async () => {
  const { controller, localData, calls, items } = await signedIn();
  localData.countUnsent.mockResolvedValue(2);
  await expect(controller.signOut({ discardUnsent: false })).resolves.toEqual({
    done: false,
    unsent: 2,
  });
  expect(controller.getState().status).toBe('authenticated');
  expect(calls).toEqual([]);

  await expect(controller.signOut({ discardUnsent: true })).resolves.toEqual({ done: true });
  expect(calls).toEqual(['wipe asha', 'sign out']);
  expect(controller.getState()).toEqual({ status: 'signed_out' });
  expect(items.size).toBe(0);
});

test('an interrupted sign-out is finished at the next start', async () => {
  const { controller, localData, items } = await signedIn();
  localData.wipe.mockRejectedValue(new Error('busy'));
  await controller.signOut({ discardUnsent: true });
  expect(controller.getState()).toEqual({ status: 'signed_out' });

  const restarted = setUp({ kind: 'session', user: ASHA }, items);
  await restarted.controller.start();
  expect(restarted.calls).toEqual(['wipe asha', 'sign out']);
  expect(restarted.controller.getState()).toEqual({ status: 'signed_out' });
  expect(items.size).toBe(0);
});
