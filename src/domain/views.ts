import { PairBalances, type Amounts, type LedgerRow, type Paise, type Split } from './accounting';
import type { ActorState } from './policies/matrix';
import type {
  Attachment,
  Comment,
  Debt,
  Expense,
  Settlement,
  Snapshot,
  SplitMethod,
} from './records';

/** Read-only calculations over the snapshot. Waiting items never change a balance. */

export const toAmounts = (values: Readonly<Record<string, number>>): Amounts =>
  new Map(Object.entries(values));

export function toSplit(method: SplitMethod, values: Amounts): Split {
  switch (method) {
    case 'equal':
      return { method, participants: [...values.keys()] };
    case 'exact':
      return { method, amounts: values };
    case 'percentage':
      return { method, basisPoints: values };
    case 'shares':
      return { method, weights: values };
    case 'custom':
      return { method, adjustments: values };
  }
}

export function personName(snapshot: Snapshot, personId: string): string {
  if (personId === snapshot.me) return 'You';
  return fullName(snapshot, personId);
}

/** The real name, also for myself. Avatars use it. */
export function fullName(snapshot: Snapshot, personId: string): string {
  return snapshot.people.find(({ id }) => id === personId)?.name ?? 'Former member';
}

export function activeMembers(snapshot: Snapshot, groupId: string): string[] {
  return snapshot.members
    .filter((m) => m.group_id === groupId && m.status === 'active')
    .map((m) => m.person_id)
    .sort((a, b) => personName(snapshot, a).localeCompare(personName(snapshot, b)));
}

export function myState(snapshot: Snapshot, groupId: string): ActorState {
  const member = snapshot.members.find(
    (m) => m.group_id === groupId && m.person_id === snapshot.me,
  );
  if (member === undefined) return 'non_member';
  if (member.status === 'active') return member.role;
  return member.status === 'pending_approval' ? 'pending' : 'former';
}

export function groupBalances(snapshot: Snapshot, groupId: string): PairBalances {
  const expenses = snapshot.expenses.filter((e) => e.group_id === groupId);
  const settlements = snapshot.settlements.filter((s) => s.group_id === groupId);
  return PairBalances.fromRows([
    ...expenses.map((e): LedgerRow => ({
      type: 'expense',
      sign: e.sign,
      paid: toAmounts(e.paid),
      shares: toAmounts(e.shares),
    })),
    ...settlements.map((s): LedgerRow => ({
      type: 'settlement',
      sign: s.sign,
      payer: s.payer_id,
      payee: s.payee_id,
      amount: s.amount_minor,
    })),
  ]);
}

/** An expense with its edits, refunds and reversal. */
export interface ExpenseView {
  readonly rootId: string;
  /** The latest version. */
  readonly head: Expense;
  readonly deleted: boolean;
  readonly refunds: readonly Expense[];
  /** What the expense costs now, after refunds. */
  readonly total: Paise;
  /** My share after refunds. */
  readonly myShare: Paise;
  readonly history: readonly Expense[];
}

const byNewest = (a: { created_at: string }, b: { created_at: string }) =>
  b.created_at.localeCompare(a.created_at);

export function expenseViews(snapshot: Snapshot, groupId: string): ExpenseView[] {
  const chains = new Map<string, Expense[]>();
  for (const row of snapshot.expenses) {
    if (row.group_id !== groupId) continue;
    chains.set(row.root_id, [...(chains.get(row.root_id) ?? []), row]);
  }
  const views = [...chains].flatMap(([rootId, rows]): ExpenseView[] => {
    const replaced = new Set(
      rows.filter((r) => r.entry_kind === 'revision').map((r) => r.target_id),
    );
    const reversed = new Set(
      rows.filter((r) => r.entry_kind === 'reversal').map((r) => r.target_id),
    );
    const head = rows.find(
      (r) => (r.entry_kind === 'expense' || r.entry_kind === 'revision') && !replaced.has(r.id),
    );
    if (head === undefined) return [];
    const refunds = rows.filter((r) => r.entry_kind === 'refund' && !reversed.has(r.id));
    const sum = (pick: (row: Expense) => number) =>
      rows.reduce((total, row) => total + row.sign * pick(row), 0);
    return [
      {
        rootId,
        head,
        deleted: reversed.has(head.id),
        refunds,
        total: sum((row) => row.total_minor),
        myShare: sum((row) => row.shares[snapshot.me ?? ''] ?? 0),
        history: [...rows].sort(byNewest),
      },
    ];
  });
  return views.sort(
    (a, b) => b.head.occurred_on.localeCompare(a.head.occurred_on) || byNewest(a.head, b.head),
  );
}

export function findExpense(snapshot: Snapshot, rootId: string): ExpenseView | undefined {
  const root = snapshot.expenses.find((e) => e.id === rootId);
  return root && expenseViews(snapshot, root.group_id).find((view) => view.rootId === rootId);
}

/** Payments that count, without reversed ones and without the reversals themselves. */
export function activeSettlements<T extends Settlement>(settlements: readonly T[]): T[] {
  const reversed = new Set(settlements.map((s) => s.reverses_id));
  return settlements.filter((s) => s.sign === 1 && !reversed.has(s.id)).sort(byNewest);
}

/** A later correction to an expense between these two people. The payment itself is unchanged. */
export function isAffectedByEdit(snapshot: Snapshot, settlement: Settlement): boolean {
  return snapshot.expenses.some(
    (e) =>
      e.group_id === settlement.group_id &&
      e.entry_kind === 'reversal' &&
      e.created_at > settlement.created_at &&
      [settlement.payer_id, settlement.payee_id].every((p) => p in e.paid || p in e.shares) &&
      (snapshot.expenses.find((row) => row.id === e.target_id)?.created_at ?? '') <
        settlement.created_at,
  );
}

export function debtOutstanding(snapshot: Snapshot, debt: Debt): Paise {
  if (debt.cancelled) return 0;
  return snapshot.repayments
    .filter((r) => r.debt_id === debt.id)
    .reduce((left, r) => left - r.sign * r.amount_minor, debt.principal_minor);
}

export interface PersonBalance {
  readonly personId: string;
  /** Positive means they owe me. */
  readonly inGroups: readonly { readonly groupId: string; readonly amount: Paise }[];
  readonly personal: Paise;
  readonly total: Paise;
}

/** Group and personal amounts stay separate; only the total combines them. */
export function peopleBalances(snapshot: Snapshot): PersonBalance[] {
  const me = snapshot.me ?? '';
  const ledgers = snapshot.groups.map(({ id }) => ({ id, balances: groupBalances(snapshot, id) }));
  return snapshot.people
    .filter(({ id }) => id !== me)
    .map(({ id }): PersonBalance => {
      const inGroups = ledgers
        .map(({ id: groupId, balances }) => ({ groupId, amount: balances.owes(id, me) }))
        .filter(({ amount }) => amount !== 0);
      const personal = snapshot.debts
        .filter((d) => d.lender_id === id || d.borrower_id === id)
        .reduce(
          (sum, d) => sum + (d.borrower_id === id ? 1 : -1) * debtOutstanding(snapshot, d),
          0,
        );
      const total = inGroups.reduce((sum, { amount }) => sum + amount, personal);
      return { personId: id, inGroups, personal, total };
    });
}

/** My own consumption per category in one month (`YYYY-MM`). Payments and loans do not count. */
export function monthlySpending(snapshot: Snapshot, month: string): Map<string, Paise> {
  const me = snapshot.me ?? '';
  const spending = new Map<string, Paise>();
  const add = (category: string, amount: Paise) => {
    if (amount !== 0) spending.set(category, (spending.get(category) ?? 0) + amount);
  };
  for (const { id } of snapshot.groups) {
    for (const view of expenseViews(snapshot, id)) {
      if (view.head.occurred_on.startsWith(month)) add(view.head.category, view.myShare);
    }
  }
  for (const debt of snapshot.debts) {
    if (debt.kind === 'on_behalf' && debt.borrower_id === me && !debt.cancelled) {
      if (debt.occurred_on.startsWith(month)) add(debt.category, debt.principal_minor);
    }
  }
  return new Map([...spending].sort(([, a], [, b]) => b - a));
}

export type Activity = { readonly key: string; readonly at: string } & (
  | { readonly type: 'expense'; readonly row: Expense }
  | { readonly type: 'payment'; readonly row: Settlement }
  | { readonly type: 'comment'; readonly row: Comment }
  | { readonly type: 'receipt'; readonly row: Attachment }
  | { readonly type: 'debt'; readonly row: Debt }
);

/** Everything that happened, newest first. An edit writes two rows, and only the new one is shown. */
export function activityFeed(snapshot: Snapshot): Activity[] {
  const revised = new Set(
    snapshot.expenses.filter((e) => e.entry_kind === 'revision').map((e) => e.target_id),
  );
  const entry = <T extends { id: string; created_at: string }>(row: T) => ({
    key: row.id,
    at: row.created_at,
    row,
  });
  return [
    ...snapshot.expenses
      .filter((e) => !(e.entry_kind === 'reversal' && revised.has(e.target_id)))
      .map((row) => ({ type: 'expense' as const, ...entry(row) })),
    ...[...snapshot.settlements, ...snapshot.repayments].map((row) => ({
      type: 'payment' as const,
      ...entry(row),
    })),
    ...snapshot.comments
      .filter((c) => c.deleted_at === null)
      .map((row) => ({ type: 'comment' as const, ...entry(row) })),
    ...snapshot.attachments
      .filter((a) => a.status === 'uploaded')
      .map((row) => ({ type: 'receipt' as const, ...entry(row) })),
    ...snapshot.debts.map((row) => ({ type: 'debt' as const, ...entry(row) })),
  ].sort((a, b) => b.at.localeCompare(a.at));
}

/** What needs an answer from this person, outside the balances. */
export function attentionItems(snapshot: Snapshot) {
  const manages = new Set(
    snapshot.groups
      .filter(({ id, status }) => {
        const state = myState(snapshot, id);
        return status === 'active' && (state === 'owner' || state === 'admin');
      })
      .map(({ id }) => id),
  );
  const active = new Set(snapshot.groups.filter((g) => g.status === 'active').map((g) => g.id));
  return {
    rejected: snapshot.outbox.filter((item) => item.state === 'rejected'),
    waiting: snapshot.outbox.filter((item) => item.state === 'pending'),
    joinRequests: snapshot.members.filter(
      (m) => m.status === 'pending_approval' && manages.has(m.group_id),
    ),
    bills: snapshot.occurrences.filter(
      (o) =>
        active.has(o.group_id) &&
        (o.state === 'pending_amount' || (o.state === 'needs_review' && manages.has(o.group_id))),
    ),
  };
}
