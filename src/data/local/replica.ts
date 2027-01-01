import {
  groupChangesSchema,
  overviewSchema,
  type GroupChanges,
  type OutboxItem,
  type Overview,
  type Snapshot,
} from '@/domain/records';

/** The part of expo-sqlite that the app uses. Tests provide the same methods with Node's SQLite. */
export interface SqlDatabase {
  execAsync(sql: string): Promise<void>;
  runAsync(sql: string, params: (string | number | null)[]): Promise<unknown>;
  getAllAsync<T>(sql: string): Promise<T[]>;
  getFirstAsync<T>(sql: string): Promise<T | null>;
}

const COLLECTIONS = [
  'members',
  'expenses',
  'settlements',
  'comments',
  'attachments',
  'templates',
  'occurrences',
] as const;

const EMPTY_OVERVIEW: Overview = {
  me: null,
  min_version_code: 0,
  groups: [],
  people: [],
  invitations: [],
  sent_invitations: [],
  debts: [],
  repayments: [],
  statements: [],
};

interface OutboxRow {
  op_id: string;
  op_type: string;
  group_id: string | null;
  payload_json: string;
  state: string;
  last_error_code: string | null;
  last_error_detail: string | null;
  created_at: number;
}

export interface LoadedReplica {
  readonly snapshot: Snapshot;
  readonly lastSyncedAt: number | null;
}

/** The copy of the server's rows on this phone, and the writes that wait to be sent. */
export class Replica {
  private lastWrite: Promise<unknown> = Promise.resolve();

  constructor(private readonly db: SqlDatabase) {}

  async load(): Promise<LoadedReplica> {
    await this.lastWrite.catch(() => undefined);
    const [records, settings, outbox] = await Promise.all([
      this.db.getAllAsync<{ kind: string; body: string }>('SELECT kind, body FROM records'),
      this.db.getAllAsync<{ key: string; value: string }>('SELECT key, value FROM settings'),
      this.db.getAllAsync<OutboxRow>('SELECT * FROM outbox ORDER BY created_at, rowid'),
    ]);
    const bodies = (kind: string) =>
      records.filter((record) => record.kind === kind).map(({ body }) => JSON.parse(body));
    const shape = groupChangesSchema.shape;
    const setting = new Map(settings.map(({ key, value }) => [key, value]));
    const overview = setting.get('overview');
    const syncedAt = setting.get('last_synced_at');

    return {
      lastSyncedAt: syncedAt === undefined ? null : Number(syncedAt),
      snapshot: {
        ...(overview === undefined ? EMPTY_OVERVIEW : overviewSchema.parse(JSON.parse(overview))),
        groups: bodies('group').map((body) => shape.group.parse(body)),
        members: shape.members.parse(bodies('members')),
        expenses: shape.expenses.parse(bodies('expenses')),
        settlements: shape.settlements.parse(bodies('settlements')),
        comments: shape.comments.parse(bodies('comments')),
        attachments: shape.attachments.parse(bodies('attachments')),
        templates: shape.templates.parse(bodies('templates')),
        occurrences: shape.occurrences.parse(bodies('occurrences')),
        outbox: outbox.map((row): OutboxItem => ({
          opId: row.op_id,
          type: row.op_type,
          groupId: row.group_id,
          payload: JSON.parse(row.payload_json) as Record<string, unknown>,
          state: row.state === 'acked' || row.state === 'rejected' ? row.state : 'pending',
          errorCode: row.last_error_code,
          errorDetail: row.last_error_detail,
          createdAt: row.created_at,
        })),
      },
    };
  }

  enqueue(item: Pick<OutboxItem, 'opId' | 'type' | 'groupId' | 'payload'>, me: string) {
    return this.transaction(() =>
      this.db.runAsync(
        `INSERT INTO outbox (op_id, op_type, group_id, person_id, payload_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [item.opId, item.type, item.groupId, me, JSON.stringify(item.payload), Date.now()],
      ),
    );
  }

  setOutboxState(
    opId: string,
    state: 'acked' | 'rejected',
    error?: { readonly code: string; readonly detail: string },
  ) {
    return this.transaction(() =>
      this.db.runAsync(
        'UPDATE outbox SET state = ?, last_error_code = ?, last_error_detail = ? WHERE op_id = ?',
        [state, error?.code ?? null, error?.detail ?? null, opId],
      ),
    );
  }

  discard(opId: string) {
    return this.transaction(() => this.db.runAsync('DELETE FROM outbox WHERE op_id = ?', [opId]));
  }

  /** Adds changed rows. With `replace`, the group's old rows are removed first. */
  applyGroup(changes: GroupChanges, replace: boolean) {
    const groupId = changes.group.id;
    return this.transaction(async () => {
      if (replace) await this.db.runAsync('DELETE FROM records WHERE group_id = ?', [groupId]);
      const save = (kind: string, id: string, row: object) =>
        this.db.runAsync(
          'INSERT OR REPLACE INTO records (kind, id, group_id, body) VALUES (?, ?, ?, ?)',
          [kind, id, groupId, JSON.stringify(row)],
        );
      for (const collection of COLLECTIONS) {
        for (const row of changes[collection]) {
          const id = 'id' in row ? row.id : `${row.group_id}/${row.person_id}`;
          await save(collection, id, row);
        }
      }
      // Saved last: its change number says how far this copy has come.
      await save('group', groupId, changes.group);
    });
  }

  /** Removes a group that this person can no longer see, with everything waiting for it. */
  purgeGroup(groupId: string) {
    return this.transaction(async () => {
      await this.db.runAsync('DELETE FROM records WHERE group_id = ?', [groupId]);
      await this.db.runAsync('DELETE FROM outbox WHERE group_id = ?', [groupId]);
    });
  }

  saveOverview(overview: Overview) {
    return this.saveSetting('overview', JSON.stringify(overview));
  }

  /** Ends a sync. Confirmed writes are dropped now, because the server's rows have arrived. */
  finishSync(time: number, confirmed: readonly string[]) {
    return this.transaction(async () => {
      for (const opId of confirmed) {
        await this.db.runAsync(`DELETE FROM outbox WHERE op_id = ? AND state = 'acked'`, [opId]);
      }
      await this.db.runAsync('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', [
        'last_synced_at',
        String(time),
      ]);
    });
  }

  private saveSetting(key: string, value: string) {
    return this.transaction(() =>
      this.db.runAsync('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', [key, value]),
    );
  }

  /** One write at a time: all of them share one connection, and so would share a transaction. */
  private transaction(task: () => Promise<unknown>): Promise<void> {
    const result = this.lastWrite
      .catch(() => undefined)
      .then(async () => {
        await this.db.execAsync('BEGIN IMMEDIATE');
        try {
          await task();
          await this.db.execAsync('COMMIT');
        } catch (error) {
          await this.db.execAsync('ROLLBACK');
          throw error;
        }
      });
    this.lastWrite = result;
    return result;
  }
}
