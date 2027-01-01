export interface SqlConnection {
  execAsync(sql: string): Promise<void>;
  getFirstAsync<T>(sql: string): Promise<T | null>;
}

/**
 * Forward-only migrations; the array position plus one is the schema version. Never edit or remove
 * a released entry.
 */
export const MIGRATIONS: readonly string[] = [
  `CREATE TABLE outbox (
    op_id TEXT PRIMARY KEY NOT NULL,
    op_type TEXT NOT NULL,
    group_id TEXT,
    person_id TEXT NOT NULL,
    payload_json TEXT NOT NULL,
    payload_hash TEXT NOT NULL,
    state TEXT NOT NULL DEFAULT 'pending' CHECK (
      state IN ('pending', 'in_flight', 'acked', 'retry_wait', 'rejected', 'failed', 'discarded')
    ),
    attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
    next_attempt_at INTEGER,
    last_error_code TEXT,
    created_at INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX outbox_state_created_idx ON outbox (state, created_at);`,

  // `records` is a copy of server rows. `kind` names the server collection.
  `CREATE TABLE records (
    kind TEXT NOT NULL,
    id TEXT NOT NULL,
    group_id TEXT NOT NULL,
    body TEXT NOT NULL,
    PRIMARY KEY (kind, id)
  ) STRICT;
  CREATE INDEX records_group_idx ON records (group_id);
  CREATE TABLE settings (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL) STRICT;
  ALTER TABLE outbox DROP COLUMN payload_hash;
  ALTER TABLE outbox ADD COLUMN last_error_detail TEXT;`,
];

/** The database was written by a newer version of the app, so this version must not touch it. */
export class AppOutdatedError extends Error {
  constructor() {
    super('The local database needs a newer version of the app');
    this.name = 'AppOutdatedError';
  }
}

export async function migrate(
  connection: SqlConnection,
  migrations: readonly string[] = MIGRATIONS,
): Promise<void> {
  const row = await connection.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
  const current = row?.user_version ?? 0;
  if (current > migrations.length) throw new AppOutdatedError();

  for (const [index, sql] of migrations.entries()) {
    const version = index + 1;
    if (version <= current) continue;
    await connection.execAsync('BEGIN IMMEDIATE');
    try {
      await connection.execAsync(sql);
      await connection.execAsync(`PRAGMA user_version = ${version}`);
      await connection.execAsync('COMMIT');
    } catch (error) {
      await connection.execAsync('ROLLBACK');
      throw error;
    }
  }
}
