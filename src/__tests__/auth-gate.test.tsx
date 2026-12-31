import { act, renderRouter, screen } from 'expo-router/testing-library';

import type { SessionState } from '@/features/auth/session-controller';

let mockState: SessionState;
const mockListeners = new Set<() => void>();
const mockOpen = jest.fn(async () => ({}));

jest.mock('@/services', () => ({
  invalidSettings: [],
  services: {
    localDatabase: { open: mockOpen },
    session: {
      getState: () => mockState,
      subscribe: (listener: () => void) => {
        mockListeners.add(listener);
        return () => mockListeners.delete(listener);
      },
      start: async () => undefined,
    },
  },
}));

const USER = { id: '1', email: 'asha@example.com', name: 'Asha' };

async function setState(state: SessionState) {
  await act(async () => {
    mockState = state;
    mockListeners.forEach((listener) => listener());
  });
}

beforeEach(() => {
  mockState = { status: 'loading' };
  mockOpen.mockClear();
});

test.each(['/', '/groups', '/profile'])(
  'a signed-out person who opens %s sees only the sign-in screen',
  async (initialUrl) => {
    await renderRouter('./app', { initialUrl });
    expect(screen.queryByText('Continue with Google')).toBeNull();
    await setState({ status: 'signed_out' });
    expect(screen.getByText('Continue with Google')).toBeTruthy();
    expect(screen.queryByText('Groups')).toBeNull();
    expect(mockOpen).not.toHaveBeenCalled();
  },
);

test('signing in opens the tabs, and an ended session closes them', async () => {
  await renderRouter('./app', { initialUrl: '/' });
  await setState({ status: 'signed_out' });
  await setState({ status: 'authenticated', user: USER });
  expect(mockOpen).toHaveBeenCalledWith('1');
  expect(await screen.findByText('Nothing to show yet')).toBeTruthy();

  await setState({ status: 'expired', user: USER });
  expect(screen.queryByText('Nothing to show yet')).toBeNull();
  expect(screen.getByText(/Your session has ended/)).toBeTruthy();
});
