import { DatabaseSync } from 'node:sqlite';

import { migrate } from '@/data/local/migrations';
import type { SqlDatabase } from '@/data/local/replica';

/** The app's local database, with Node's SQLite instead of the encrypted one. */
export async function openPhoneDatabase(): Promise<SqlDatabase> {
  const database = new DatabaseSync(':memory:');
  const db: SqlDatabase = {
    execAsync: async (sql) => database.exec(sql),
    runAsync: async (sql, params) => database.prepare(sql).run(...params),
    getAllAsync: async <T>(sql: string) => database.prepare(sql).all() as T[],
    getFirstAsync: async <T>(sql: string) => (database.prepare(sql).get() as T) ?? null,
  };
  await migrate(db);
  return db;
}
