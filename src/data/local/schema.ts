import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const OUTBOX_STATES = [
  'pending',
  'in_flight',
  'acked',
  'retry_wait',
  'rejected',
  'failed',
  'discarded',
] as const;

/** Writes made on this device that wait for the server (specification 4.6). */
export const outbox = sqliteTable(
  'outbox',
  {
    opId: text('op_id').primaryKey(),
    opType: text('op_type').notNull(),
    groupId: text('group_id'),
    personId: text('person_id').notNull(),
    payloadJson: text('payload_json').notNull(),
    payloadHash: text('payload_hash').notNull(),
    state: text('state', { enum: OUTBOX_STATES }).notNull().default('pending'),
    attempts: integer('attempts').notNull().default(0),
    nextAttemptAt: integer('next_attempt_at'),
    lastErrorCode: text('last_error_code'),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [index('outbox_state_created_idx').on(table.state, table.createdAt)],
);
