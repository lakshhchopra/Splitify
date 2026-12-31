import { DatabaseSync } from 'node:sqlite';

import { getTableConfig } from 'drizzle-orm/sqlite-core';

import { AppOutdatedError, migrate, MIGRATIONS, type SqlConnection } from '../migrations';
import { outbox } from '../schema';

function openMemory(): { database: DatabaseSync; connection: SqlConnection } {
  const database = new DatabaseSync(':memory:');
  return {
    database,
    connection: {
      execAsync: async (sql) => database.exec(sql),
      getFirstAsync: async <T>(sql: string) => (database.prepare(sql).get() as T) ?? null,
    },
  };
}

const version = (database: DatabaseSync) =>
  database.prepare('PRAGMA user_version').get()?.user_version;

test('migrates a new database once', async () => {
  const { database, connection } = openMemory();
  await migrate(connection);
  await migrate(connection);
  expect(version(database)).toBe(MIGRATIONS.length);
});

test('the migrated tables match the Drizzle schema', async () => {
  const { database, connection } = openMemory();
  await migrate(connection);
  const { name, columns } = getTableConfig(outbox);
  const actual = database.prepare(`PRAGMA table_info(${name})`).all();
  expect(actual.map((column) => [column.name, column.type, column.notnull, column.pk])).toEqual(
    columns.map((column) => [
      column.name,
      column.getSQLType().toUpperCase(),
      Number(column.notNull),
      Number(column.primary),
    ]),
  );
});

test('rolls back a failed migration completely', async () => {
  const { database, connection } = openMemory();
  const broken = ['CREATE TABLE a (id INTEGER)', 'CREATE TABLE b (id INTEGER); NOT SQL;'];
  await expect(migrate(connection, broken)).rejects.toThrow();
  expect(version(database)).toBe(1);
  const tables = database.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all();
  expect(tables.map((table) => table.name)).toEqual(['a']);
});

test('refuses a database written by a newer app', async () => {
  const { database, connection } = openMemory();
  database.exec(`PRAGMA user_version = ${MIGRATIONS.length + 1}`);
  await expect(migrate(connection)).rejects.toBeInstanceOf(AppOutdatedError);
});
