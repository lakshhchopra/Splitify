import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import { useSyncExternalStore } from 'react';

import type { CommandInput, CommandName } from '@domain';

import { SendError, sendCommand } from './send';
import { settings } from './settings';

/**
 * Changes that were made without a connection, on a trusted device. They are sent in order, each
 * with its own ID, so that sending one twice changes nothing.
 */

export const QUEUEABLE = [
  'createExpense',
  'recordSettlement',
  'createDebt',
  'recordRepayment',
  'confirmOccurrence',
  'addComment',
] as const satisfies readonly CommandName[];
type Queueable = (typeof QUEUEABLE)[number];

export interface Waiting {
  readonly opId: string;
  readonly type: Queueable;
  readonly payload: CommandInput<Queueable>;
  readonly userId: string;
  readonly groupId: string | null;
  /** What the person sees, such as "Dinner". */
  readonly label: string;
  readonly amount: number | null;
  readonly createdAt: number;
  /** Why the server refused it. Such an item waits for a decision. */
  readonly problem: string | null;
}

interface Schema extends DBSchema {
  waiting: { key: string; value: Waiting };
}

const DATABASE = 'splitify-outbox';
let connection: Promise<IDBPDatabase<Schema>> | null = null;
const open = () =>
  (connection ??= openDB<Schema>(DATABASE, 1, {
    upgrade: (db) => void db.createObjectStore('waiting', { keyPath: 'opId' }),
  }));

let items: readonly Waiting[] = [];
const listeners = new Set<() => void>();
const channel = new BroadcastChannel(DATABASE);

async function refresh(): Promise<void> {
  const all = await (await open()).getAll('waiting');
  items = all.sort((a, b) => a.createdAt - b.createdAt);
  listeners.forEach((notify) => notify());
}

async function changed(): Promise<void> {
  await refresh();
  channel.postMessage('changed');
}
channel.onmessage = () => void refresh();

export const canQueue = (type: CommandName): type is Queueable =>
  settings.trusted && (QUEUEABLE as readonly CommandName[]).includes(type);

export async function enqueue(item: Waiting): Promise<void> {
  await (await open()).put('waiting', item);
  await changed();
  void flush();
}

export async function discard(opId: string): Promise<void> {
  await (await open()).delete('waiting', opId);
  await changed();
}

export async function retry(opId: string): Promise<void> {
  const db = await open();
  const item = await db.get('waiting', opId);
  if (item !== undefined) await db.put('waiting', { ...item, problem: null });
  await changed();
  void flush();
}

export async function clearOutbox(): Promise<void> {
  if (!settings.trusted && items.length === 0) return;
  await (await open()).clear('waiting');
  await changed();
}

/** Sends what waits. Only one tab does this at a time. */
export async function flush(): Promise<void> {
  if (!navigator.onLine || items.every(({ problem }) => problem !== null)) return;
  await navigator.locks.request(DATABASE, { ifAvailable: true }, async (lock) => {
    if (lock === null) return;
    const db = await open();
    for (const { opId } of items) {
      const item = await db.get('waiting', opId);
      if (item === undefined || item.problem !== null) continue;
      if (item.userId !== settings.lastUser) continue;
      try {
        await sendCommand(item.opId, item.type, item.payload as CommandInput<'createExpense'>);
        await db.delete('waiting', opId);
      } catch (error) {
        const { code, message } = error as SendError;
        // Everything after this one waits too, so that the order stays the same.
        if (code === 'NETWORK' || code === 'SIGNED_OUT' || code === 'FAULT') return;
        await db.put('waiting', { ...item, problem: message });
      }
      await changed();
    }
  });
}

/** Sends after the connection comes back, and looks again from time to time. */
export function startOutbox(): () => void {
  if (!settings.trusted) return () => undefined;
  const run = () => void flush();
  void refresh().then(run);
  window.addEventListener('online', run);
  const timer = setInterval(run, 20_000);
  return () => {
    window.removeEventListener('online', run);
    clearInterval(timer);
  };
}

export function useOutbox(): readonly Waiting[] {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => items,
  );
}
