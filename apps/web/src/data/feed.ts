import type { Debt } from '@domain';

import { watchEntries, watchSettlements, type GroupView } from './groups';
import { useLiveAll, type WithId } from './live';

export type FeedKind =
  'added' | 'changed' | 'deleted' | 'refunded' | 'restored' | 'payment' | 'debt';

export interface FeedEvent {
  readonly id: string;
  readonly at: number;
  readonly to: string;
  readonly title: string;
  readonly detail: string;
  readonly amount: number;
  readonly kind: FeedKind;
}

/** Everything that happened in these groups and personal debts, newest first. */
export function useFeed(
  uid: string,
  groups: readonly GroupView[],
  debts: readonly WithId<Debt>[],
  max: number,
): { readonly events: readonly FeedEvent[]; readonly loading: boolean; readonly more: boolean } {
  const entries = useLiveAll(groups.map(({ id }) => watchEntries(id, max)));
  const settlements = useLiveAll(groups.map(({ id }) => watchSettlements(id)));
  const events: FeedEvent[] = [];

  groups.forEach((view, index) => {
    const rows = entries[index]?.data ?? [];
    // A change is stored as "take the old one back" and "add the new one". Show only the change.
    const changes = new Set(rows.filter((row) => row.kind === 'revision').map((row) => row.seq));
    for (const row of rows) {
      if (row.kind === 'reversal' && changes.has(row.seq)) continue;
      const [kind, verb]: [FeedKind, string] =
        row.kind === 'expense'
          ? ['added', 'added this']
          : row.kind === 'revision'
            ? ['changed', 'changed this']
            : row.kind === 'refund'
              ? ['refunded', 'recorded a refund']
              : row.sign === 1
                ? ['restored', 'undid a refund']
                : ['deleted', 'deleted this'];
      events.push({
        id: `${view.id}/${row.id}`,
        at: row.createdAt,
        to: `/groups/${view.id}/records/${row.recordId}`,
        title: row.description,
        detail: `${view.nameOf(row.createdBy)} ${verb} · ${view.group.name}`,
        amount: row.total,
        kind,
      });
    }
    for (const row of settlements[index]?.data ?? []) {
      if (row.kind !== 'payment') continue;
      const payee = row.payeeId === uid ? 'you' : view.fullName(row.payeeId);
      events.push({
        id: `${view.id}/${row.id}`,
        at: row.createdAt,
        to: `/groups/${view.id}`,
        title: `${view.nameOf(row.payerId)} paid ${payee}`,
        detail: `${row.sign === 1 ? 'Payment' : 'Payment deleted'} · ${view.group.name}`,
        amount: row.amount,
        kind: 'payment',
      });
    }
  });

  for (const debt of debts) {
    const other = debt.names[debt.parties.find((id) => id !== uid) ?? ''] ?? 'Former member';
    events.push({
      id: debt.id,
      at: debt.createdAt,
      to: `/debts/${debt.id}`,
      title: debt.description,
      detail: debt.lenderId === uid ? `${other} owes you` : `You owe ${other}`,
      amount: debt.principal,
      kind: 'debt',
    });
  }

  events.sort((a, b) => b.at - a.at);
  return {
    events: events.slice(0, max),
    loading: entries.some(({ data, error }) => data === undefined && !error),
    more: events.length > max || entries.some(({ data }) => data?.length === max),
  };
}
