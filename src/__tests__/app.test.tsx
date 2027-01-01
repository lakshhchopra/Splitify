import { act, fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';

import type { DataState } from '@/data/sync/sync-engine';
import type { Snapshot } from '@/domain/records';
import type { SessionState } from '@/features/auth/session-controller';

import { ME, ROOMMATE, SNAPSHOT } from './snapshot-fixture';

let mockSession: SessionState;
let mockData: DataState;
const mockListeners = new Set<() => void>();
const mockSubscribe = (listener: () => void) => {
  mockListeners.add(listener);
  return () => mockListeners.delete(listener);
};
const mockEngine = {
  getState: () => mockData,
  subscribe: mockSubscribe,
  sync: jest.fn(async () => undefined),
  stop: jest.fn(async () => undefined),
  discard: jest.fn(async () => undefined),
  run: jest.fn(async (_type: string, _payload: object, _opId: string) => ({})),
};
const mockOpen = jest.fn(async () => mockEngine);
const mockAcceptTerms = jest.fn(async () => undefined);

jest.mock('@/services', () => ({
  invalidSettings: [],
  services: {
    openData: mockOpen,
    remote: { onNotice: () => () => undefined, acceptTerms: mockAcceptTerms },
    session: {
      getState: () => mockSession,
      subscribe: mockSubscribe,
      start: async () => undefined,
    },
  },
}));

// The preset's version returns nothing.
jest.mock('expo-crypto', () => ({
  ...jest.requireActual('expo-crypto'),
  randomUUID: jest.requireActual('node:crypto').randomUUID,
}));

// The native date picker does not exist in Jest.
jest.mock('@react-native-community/datetimepicker', () => () => null);

jest.mock('expo-constants', () => ({
  ...jest.requireActual('expo-constants'),
  __esModule: true,
  default: { expoConfig: { version: '1.0.0', android: { versionCode: 5 } } },
}));

const USER = { id: '1', email: 'asha@example.com', name: 'Asha' };

async function setSession(state: SessionState) {
  await act(async () => {
    mockSession = state;
    mockListeners.forEach((listener) => listener());
  });
}

async function open(initialUrl: string, snapshot: Snapshot = SNAPSHOT) {
  mockData = { snapshot, phase: 'idle', lastSyncedAt: 1 };
  await renderRouter('./app', { initialUrl });
  await setSession({ status: 'authenticated', user: USER });
}

beforeEach(() => {
  jest.clearAllMocks();
  mockListeners.clear();
  mockSession = { status: 'loading' };
  mockData = { snapshot: SNAPSHOT, phase: 'idle', lastSyncedAt: 1 };
});

describe('signing in', () => {
  test.each(['/', '/groups', '/profile', '/expense/e1'])(
    'a signed-out person who opens %s sees only the sign-in screen',
    async (initialUrl) => {
      await renderRouter('./app', { initialUrl });
      expect(screen.queryByText('Continue with Google')).toBeNull();
      await setSession({ status: 'signed_out' });
      expect(screen.getByText('Continue with Google')).toBeTruthy();
      expect(screen.queryByText('Groups')).toBeNull();
      expect(mockOpen).not.toHaveBeenCalled();
    },
  );

  test('opens the tabs, and an ended session closes them', async () => {
    await open('/');
    expect(mockOpen).toHaveBeenCalledWith('1');
    expect(await screen.findByText('You are owed')).toBeTruthy();

    await setSession({ status: 'expired', user: USER });
    expect(screen.queryByText('You are owed')).toBeNull();
    expect(screen.getByText(/Your session has ended/)).toBeTruthy();
    expect(mockEngine.stop).toHaveBeenCalled();
  });

  test('a new person must agree before the account is created', async () => {
    await open('/', { ...SNAPSHOT, me: null, groups: [] });
    await fireEvent.press(await screen.findByText('Create my account'));
    expect(screen.getByText('Please confirm before you continue.')).toBeTruthy();
    expect(mockAcceptTerms).not.toHaveBeenCalled();

    await fireEvent(screen.getByLabelText(/I am 18 or older/), 'valueChange', true);
    await fireEvent.press(screen.getByText('Create my account'));
    await waitFor(() => expect(mockAcceptTerms).toHaveBeenCalledWith('Asha'));
  });

  test('an app that is too old asks for an update', async () => {
    await open('/', { ...SNAPSHOT, min_version_code: 6 });
    expect(await screen.findByText('Update needed')).toBeTruthy();
  });
});

describe('screens', () => {
  test.each([
    ['/', 'Ravi'],
    ['/groups', 'Flat 302'],
    ['/add', 'Expense in'],
    ['/activity', /Ravi added Dinner/],
    ['/profile', 'Export'],
    ['/group/new', 'Create group'],
    ['/group/join', 'Check code'],
    ['/group/g1', 'Dinner'],
    ['/group/g1?tab=balances', 'You → Ravi'],
    ['/group/g1?tab=bills', 'Internet'],
    ['/group/g1/settings', 'Invite people'],
    ['/group/g1/expense', 'What was it for?'],
    ['/group/g1/settle?person=ravi', /You owe Ravi ₹450\.00/],
    ['/group/g1/bill?template=t1', 'Pause this bill'],
    ['/expense/e1', 'History'],
    ['/payment/p1', 'Undo payment'],
    ['/debt/new', 'Save debt'],
    ['/debt/d1', /left of ₹200\.00/],
    ['/person/ravi', 'Net across group and personal records'],
    ['/unsent', /Only ₹1\.00 is owed now/],
    ['/spending', 'By category'],
    ['/privacy', /Mumbai/],
    ['/account', 'Confirm with Google and delete'],
    ['/group/unknown', 'Not available'],
    ['/expense/unknown', 'Not available'],
  ])('%s shows its content', async (url, text) => {
    await open(url);
    expect((await screen.findAllByText(text)).length).toBeGreaterThan(0);
  });
});

describe('adding an expense', () => {
  test('a person who was not there does not pay', async () => {
    await open('/group/g1/expense');
    await fireEvent.changeText(await screen.findByLabelText('Amount (₹)'), '900');
    await fireEvent.changeText(screen.getByLabelText('What was it for?'), 'Pizza');
    await fireEvent.press(screen.getByLabelText('Who took part: Meera'));
    expect(screen.getAllByText('₹450.00')).toHaveLength(2);
    await fireEvent.press(screen.getByText('Save'));

    await waitFor(() => expect(mockEngine.run).toHaveBeenCalledTimes(1));
    expect(mockEngine.run.mock.calls[0]?.slice(0, 2)).toEqual([
      'create_expense',
      expect.objectContaining({
        group_id: 'g1',
        total: 90_000,
        description: 'Pizza',
        split_method: 'equal',
        split_values: { [ME]: 1, [ROOMMATE]: 1 },
        paid: { [ME]: 90_000 },
      }),
    ]);
  });

  test('a split that does not add up is not saved', async () => {
    await open('/group/g1/expense');
    await fireEvent.changeText(await screen.findByLabelText('Amount (₹)'), '100');
    await fireEvent.changeText(screen.getByLabelText('What was it for?'), 'Pizza');
    await fireEvent.press(screen.getByLabelText('Split: Exact amounts'));
    await fireEvent.changeText(screen.getByLabelText('You: amount'), '60');
    await fireEvent.press(screen.getByText('Save'));
    expect(screen.getAllByText('₹40.00 is not assigned yet.')).toHaveLength(2);
    expect(mockEngine.run).not.toHaveBeenCalled();
  });

  test('an edit sends the latest version and a reason', async () => {
    await open('/group/g1/expense?edit=e1');
    await fireEvent.press(await screen.findByText('Save change'));
    expect(screen.getByText('Enter a short reason for the change.')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Why are you changing it?'), 'Wrong amount');
    await fireEvent.changeText(screen.getByLabelText('Amount (₹)'), '600');
    await fireEvent.press(screen.getByText('Save change'));
    await waitFor(() =>
      expect(mockEngine.run).toHaveBeenCalledWith(
        'revise_expense',
        expect.objectContaining({ expense_id: 'e1', total: 60_000, reason: 'Wrong amount' }),
        expect.any(String),
      ),
    );
  });
});

test('pressing a failed button again repeats the same operation', async () => {
  mockEngine.run.mockRejectedValueOnce(new Error('lost connection'));
  await open('/group/new');
  await fireEvent.changeText(await screen.findByLabelText('Name'), 'Trip');
  await fireEvent.press(screen.getByText('Create group'));
  expect(await screen.findByText(/Something went wrong/)).toBeTruthy();
  await fireEvent.press(screen.getByText('Create group'));
  await waitFor(() => expect(mockEngine.run).toHaveBeenCalledTimes(2));
  const [first, second] = mockEngine.run.mock.calls;
  expect(first?.[2]).toMatch(/^[0-9a-f-]{36}$/);
  expect(first?.[2]).toBe(second?.[2]);
});

test('a payment larger than the debt is refused before it is sent', async () => {
  await open('/group/g1/settle?person=ravi');
  await fireEvent.changeText(await screen.findByLabelText('Amount (₹)'), '500');
  await fireEvent.press(screen.getByText('Save payment'));
  expect(screen.getByText('Only ₹450.00 is owed.')).toBeTruthy();
  expect(mockEngine.run).not.toHaveBeenCalled();
});
