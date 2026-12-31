import { notInArray } from 'drizzle-orm';
import { drizzle, type ExpoSQLiteDatabase } from 'drizzle-orm/expo-sqlite';
import { deleteDatabaseAsync, openDatabaseAsync, type SQLiteDatabase } from 'expo-sqlite';

import type { KeyValueStore } from '@/platform/secure-storage';

import { migrate } from './migrations';
import * as schema from './schema';

export type Database = ExpoSQLiteDatabase<typeof schema>;

interface Connection {
  readonly userId: string;
  readonly client: SQLiteDatabase;
  readonly db: Database;
}

const KEY_BYTES = 32;
const VALID_KEY = /^[0-9a-f]{64}$/;
const VALID_USER_ID = /^[0-9a-f-]{36}$/;

const databaseName = (userId: string): string => `splitify-${userId}.db`;
const keyName = (userId: string): string => `splitify.db-key.${userId}`;

async function deleteDatabaseIfPresent(name: string): Promise<void> {
  try {
    await deleteDatabaseAsync(name);
  } catch (error) {
    const missing =
      error instanceof Error && 'code' in error && error.code === 'ERR_DATABASE_NOT_FOUND';
    if (!missing) throw error;
  }
}

/** Owns the encrypted database file of the signed-in user (specification 4.8). */
export class LocalDatabase {
  private connection: Connection | null = null;
  private lastTask: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly keys: KeyValueStore,
    private readonly randomHex: (byteCount: number) => string,
  ) {}

  open(userId: string): Promise<Database> {
    return this.enqueue(async () => {
      if (this.connection?.userId !== userId) {
        await this.closeConnection();
        this.connection = await this.connect(userId);
      }
      return this.connection.db;
    });
  }

  /** Items that would be lost if this user's local data were deleted now. */
  async countUnsent(userId: string): Promise<number> {
    const db = await this.open(userId);
    return db.$count(schema.outbox, notInArray(schema.outbox.state, ['acked', 'discarded']));
  }

  /** Deletes the file before the key: a key without a file is harmless. Safe to repeat. */
  wipe(userId: string): Promise<void> {
    return this.enqueue(async () => {
      await this.closeConnection();
      await deleteDatabaseIfPresent(databaseName(userId));
      await this.keys.removeItem(keyName(userId));
    });
  }

  /** Runs one task at a time, so that opening and deleting a file can never overlap. */
  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const result = this.lastTask.then(task);
    this.lastTask = result.catch(() => undefined);
    return result;
  }

  private async closeConnection(): Promise<void> {
    const connection = this.connection;
    this.connection = null;
    await connection?.client.closeAsync();
  }

  private async connect(userId: string): Promise<Connection> {
    if (!VALID_USER_ID.test(userId)) throw new Error('Invalid user ID');
    const key = await this.loadOrCreateKey(userId);
    const client = await openDatabaseAsync(databaseName(userId));
    try {
      // The key must be the first statement on the connection.
      await client.execAsync(`PRAGMA key = "x'${key}'"`);
      const cipher = await client.getFirstAsync<{ cipher_version: string }>(
        'PRAGMA cipher_version',
      );
      // Plain SQLite ignores PRAGMA key, so without this check data would be stored unencrypted.
      if (!cipher?.cipher_version) throw new Error('SQLCipher is not available');

      await client.execAsync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
      await migrate(client);
      return { userId, client, db: drizzle(client, { schema }) };
    } catch (error) {
      await client.closeAsync();
      throw error;
    }
  }

  private async loadOrCreateKey(userId: string): Promise<string> {
    const stored = await this.keys.getItem(keyName(userId));
    if (stored !== null) {
      if (!VALID_KEY.test(stored)) throw new Error('The stored database key is invalid');
      return stored;
    }
    // Without its key an old file can never be read again. The server has all synced data.
    await deleteDatabaseIfPresent(databaseName(userId));
    const key = this.randomHex(KEY_BYTES);
    await this.keys.setItem(keyName(userId), key);
    return key;
  }
}
