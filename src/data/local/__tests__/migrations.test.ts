import { DatabaseSync } from 'node:sqlite';

import { AppOutdatedError, migrate, MIGRATIONS, type SqlConnection } from '../migrations';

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

test('upgrades the first released version and keeps unsent items', async () => {
  const { database, connection } = openMemory();
  await migrate(connection, MIGRATIONS.slice(0, 1));
  database.exec(`INSERT INTO outbox (op_id, op_type, person_id, payload_json, payload_hash, created_at)
    VALUES ('1', 'create_expense', 'me', '{}', 'hash', 1)`);
  await migrate(connection);
  expect(database.prepare('SELECT op_id, last_error_detail FROM outbox').all()).toEqual([
    { op_id: '1', last_error_detail: null },
  ]);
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
