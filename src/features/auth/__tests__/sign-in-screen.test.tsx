import { fireEvent, render, screen } from '@testing-library/react-native';

import { GoogleSignInError } from '@/platform/google-identity';

import { SessionProvider } from '../session-context';
import type { SessionController, SessionState } from '../session-controller';
import { SignInScreen } from '../sign-in-screen';

jest.mock(
  'react-native-safe-area-context',
  () => jest.requireActual('react-native-safe-area-context/jest/mock').default,
);

async function renderScreen(state: SessionState, signIn = jest.fn(async () => undefined)) {
  const controller = {
    getState: () => state,
    subscribe: () => () => undefined,
    start: async () => undefined,
    signIn,
  } as unknown as SessionController;
  await render(
    <SessionProvider controller={controller}>
      <SignInScreen />
    </SessionProvider>,
  );
  return signIn;
}

const press = () => fireEvent.press(screen.getByRole('button', { name: 'Continue with Google' }));

test('starts Google sign-in', async () => {
  const signIn = await renderScreen({ status: 'signed_out' });
  await press();
  expect(signIn).toHaveBeenCalledTimes(1);
});

test('explains a failure', async () => {
  const signIn = jest.fn().mockRejectedValue(new GoogleSignInError('unavailable'));
  await renderScreen({ status: 'signed_out' }, signIn);
  await press();
  expect(await screen.findByText(/Google Play services is not available/)).toBeTruthy();
});

test('explains that a cancelled sign-in can also be a setup fault, and shows the cause', async () => {
  const signIn = jest
    .fn()
    .mockRejectedValue(new GoogleSignInError('cancelled', { cause: new Error('Type: [28444]') }));
  await renderScreen({ status: 'signed_out' }, signIn);
  await press();
  expect(await screen.findByText(/not approved in Google Cloud/)).toBeTruthy();
  expect(screen.getByText(/\[28444\]/)).toBeTruthy();
});

test('warns that another account deletes the data on the phone', async () => {
  const user = { id: '1', email: 'asha@example.com', name: null };
  await renderScreen({ status: 'expired', user });
  expect(screen.getByText(/Sign in as asha@example.com/)).toBeTruthy();
});
