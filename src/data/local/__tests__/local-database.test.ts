import * as SQLite from 'expo-sqlite';

import { LocalDatabase } from '../local-database';

jest.mock('expo-sqlite', () => ({ openDatabaseAsync: jest.fn(), deleteDatabaseAsync: jest.fn() }));

const USER = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const KEY = 'ab'.repeat(32);
const open = jest.mocked(SQLite.openDatabaseAsync);
const remove = jest.mocked(SQLite.deleteDatabaseAsync);

function setUp(cipherVersion: string | null = '4.6.1') {
  const items = new Map<string, string>();
  const client = {
    execAsync: jest.fn(async (_sql: string) => undefined),
    getFirstAsync: jest.fn(async (sql: string) => {
      if (sql === 'PRAGMA cipher_version') {
        return cipherVersion === null ? null : { cipher_version: cipherVersion };
      }
      return { user_version: 0 };
    }),
    closeAsync: jest.fn(async () => undefined),
  };
  open.mockResolvedValue(client as unknown as SQLite.SQLiteDatabase);
  const keys = {
    getItem: async (key: string) => items.get(key) ?? null,
    setItem: async (key: string, value: string) => void items.set(key, value),
    removeItem: async (key: string) => void items.delete(key),
  };
  return { items, client, database: new LocalDatabase(keys, () => KEY) };
}

beforeEach(() => {
  jest.resetAllMocks();
  remove.mockRejectedValue(
    Object.assign(new Error("Database 'splitify.db' not found"), { code: 'ERR_A' }),
  );
});

test('sets the key before any other statement, and opens the file once', async () => {
  const { client, database } = setUp();
  await Promise.all([database.open(USER), database.open(USER)]);
  expect(client.execAsync.mock.calls[0]?.[0]).toBe(`PRAGMA key = "x'${KEY}'"`);
  expect(open).toHaveBeenCalledTimes(1);
});

test('fails closed when the database would not be encrypted', async () => {
  const { client, database } = setUp(null);
  await expect(database.open(USER)).rejects.toThrow('SQLCipher');
  expect(client.closeAsync).toHaveBeenCalled();
  expect(client.execAsync).toHaveBeenCalledTimes(1);
});

test('tries again after a failure', async () => {
  const { database } = setUp();
  open.mockRejectedValueOnce(new Error('disk'));
  await expect(database.open(USER)).rejects.toThrow('disk');
  await expect(database.open(USER)).resolves.toBeDefined();
});

test('a wipe closes the connection, then deletes the file, then the key', async () => {
  const { items, client, database } = setUp();
  await database.open(USER);
  expect(items.size).toBe(1);
  remove.mockImplementation(async () => {
    expect(client.closeAsync).toHaveBeenCalled();
    expect(items.size).toBe(1);
  });
  await database.wipe(USER);
  expect(items.size).toBe(0);
});

test('opening during a wipe waits, then starts with a new file', async () => {
  const { client, database } = setUp();
  await database.open(USER);
  let finishDelete = () => undefined as void;
  remove.mockReturnValueOnce(new Promise((resolve) => (finishDelete = resolve)));
  const wiped = database.wipe(USER);
  const reopened = database.open(USER);
  await new Promise(setImmediate);
  expect(client.closeAsync).toHaveBeenCalledTimes(1);
  expect(open).toHaveBeenCalledTimes(1);
  finishDelete();
  await Promise.all([wiped, reopened]);
  expect(open).toHaveBeenCalledTimes(2);
});

test('keeps the key when the file could not be deleted', async () => {
  const { items, database } = setUp();
  await database.open(USER);
  remove.mockRejectedValue(new Error('busy'));
  await expect(database.wipe(USER)).rejects.toThrow('busy');
  expect(items.size).toBe(1);
});

test('uses a separate file and key for each person', async () => {
  const { items, client, database } = setUp();
  await database.open(USER);
  await database.open(OTHER);
  expect(client.closeAsync).toHaveBeenCalledTimes(1);
  expect(open.mock.calls.map(([name]) => name)).toEqual([
    `splitify-${USER}.db`,
    `splitify-${OTHER}.db`,
  ]);
  expect(items.size).toBe(2);
});

test('rejects a user ID that could change the file path', async () => {
  const { database } = setUp();
  await expect(database.open('../other')).rejects.toThrow('Invalid user ID');
});
