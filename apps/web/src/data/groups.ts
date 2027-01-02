import { limit, orderBy, query as queryOf, where } from 'firebase/firestore';
import { createContext, useContext, useMemo } from 'react';

import {
  Ledger,
  type Attachment,
  type AuditEvent,
  type Balances,
  type Comment,
  type Debt,
  type DebtEntry,
  type Entry,
  type ExpenseRecord,
  type FinalStatement,
  type Group,
  type Invitation,
  type Member,
  type Occurrence,
  type Settlement,
  type Template,
  type UserGroup,
  type UserProfile,
} from '@domain';

import { useLive, useLiveAll, watchDoc, watchList, type Live, type WithId } from './live';

/** Which data the pages need, and what follows from it. */

export interface Me {
  readonly uid: string;
  readonly profile: UserProfile;
  readonly memberships: readonly WithId<UserGroup>[];
  readonly offline: boolean;
}
export const MeContext = createContext<Me | null>(null);

export function useMe(): Me {
  const me = useContext(MeContext);
  if (me === null) throw new Error('This page needs a signed-in person');
  return me;
}

/** Also says when the answer came from the server: only that proves that there is no profile. */
export const watchProfile = (uid: string) =>
  watchDoc<UserProfile>(`users/${uid}`, { metadata: true });
export const watchMemberships = (uid: string) => watchList<UserGroup>(`users/${uid}/groups`);

export interface GroupView {
  readonly id: string;
  readonly group: Group;
  readonly people: ReadonlyMap<string, WithId<Member>>;
  /** People who are in the group now, me first, then by name. */
  readonly active: readonly WithId<Member>[];
  readonly pending: readonly WithId<Member>[];
  readonly me: WithId<Member>;
  readonly ledger: Ledger;
  /** Positive: the others owe me. */
  readonly position: number;
  readonly nameOf: (personId: string) => string;
  /** The real name, also for me. Avatars use it. */
  readonly fullName: (personId: string) => string;
}

function toView(
  uid: string,
  id: string,
  group: Group,
  members: readonly WithId<Member>[],
  balances: Balances | null,
): GroupView | null {
  const people = new Map(members.map((member) => [member.id, member]));
  const me = people.get(uid);
  if (me === undefined) return null;
  const fullName = (person: string) => people.get(person)?.displayName ?? 'Former member';
  const ledger = new Ledger(balances?.pairs);
  return {
    id,
    group,
    people,
    active: members
      .filter(({ status }) => status === 'active')
      .sort((a, b) =>
        a.id === uid ? -1 : b.id === uid ? 1 : a.displayName.localeCompare(b.displayName),
      ),
    pending: members.filter(({ status }) => status === 'pending'),
    me,
    ledger,
    position: ledger.position(uid),
    nameOf: (person) => (person === uid ? 'You' : fullName(person)),
    fullName,
  };
}

/** All groups that I am in now, with their people and balances. `null` while loading. */
export function useGroups(): readonly GroupView[] | null {
  const { uid, memberships } = useMe();
  const ids = memberships.filter(({ status }) => status === 'active').map(({ id }) => id);
  const groups = useLiveAll(ids.map((id) => watchDoc<Group>(`groups/${id}`)));
  const members = useLiveAll(ids.map((id) => watchList<Member>(`groups/${id}/members`)));
  const balances = useLiveAll(ids.map((id) => watchDoc<Balances>(`groups/${id}/state/balances`)));
  const key = ids.join();
  return useMemo(() => {
    const views: GroupView[] = [];
    for (const [index, id] of key.split(',').filter(Boolean).entries()) {
      const [group, people, pairs] = [groups[index], members[index], balances[index]];
      if (group?.error || people?.error || pairs?.error) continue;
      if (!group?.data || !people?.data || pairs?.data === undefined) return null;
      const view = toView(uid, id, group.data, people.data, pairs.data);
      if (view !== null) views.push(view);
    }
    return views.sort((a, b) => b.group.updatedAt - a.group.updatedAt);
  }, [uid, key, groups, members, balances]);
}

/** One group: `undefined` while loading, `null` when it does not exist for me. */
export function useGroup(groupId: string | undefined): GroupView | null | undefined {
  const { memberships } = useMe();
  const groups = useGroups();
  const mine = memberships.some(({ id, status }) => id === groupId && status === 'active');
  if (!mine) return null;
  return groups === null ? undefined : (groups.find(({ id }) => id === groupId) ?? null);
}

const inGroup = (groupId: string, name: string) => `groups/${groupId}/${name}`;

export const watchRecords = (groupId: string, max: number) =>
  watchList<ExpenseRecord>(inGroup(groupId, 'records'), `recent${max}`, (all) =>
    queryOf(
      all,
      where('status', '==', 'active'),
      orderBy('occurredOn', 'desc'),
      orderBy('createdAt', 'desc'),
      limit(max),
    ),
  );

export const watchRecordsBetween = (groupId: string, from: string, to: string) =>
  watchList<ExpenseRecord>(inGroup(groupId, 'records'), `${from}-${to}`, (all) =>
    queryOf(
      all,
      where('status', '==', 'active'),
      where('occurredOn', '>=', from),
      where('occurredOn', '<=', to),
      orderBy('occurredOn', 'desc'),
      orderBy('createdAt', 'desc'),
    ),
  );

export const watchSettlements = (groupId: string) =>
  watchList<Settlement>(inGroup(groupId, 'settlements'), 'recent', (all) =>
    queryOf(all, orderBy('createdAt', 'desc'), limit(300)),
  );

export const watchEntries = (groupId: string, max: number) =>
  watchList<Entry>(inGroup(groupId, 'entries'), `recent${max}`, (all) =>
    queryOf(all, orderBy('createdAt', 'desc'), limit(max)),
  );

const ofRecord = <T>(groupId: string, name: string, recordId: string) =>
  watchList<T>(inGroup(groupId, name), `of${recordId}`, (all) =>
    queryOf(all, where('recordId', '==', recordId)),
  );

const byTime = <T extends { readonly createdAt: number }>(live: Live<readonly T[]>) =>
  [...(live.data ?? [])].sort((a, b) => a.createdAt - b.createdAt);

export function useExpense(groupId: string, recordId: string) {
  const record = useLive(watchDoc<ExpenseRecord>(inGroup(groupId, `records/${recordId}`)));
  const entries = useLive(ofRecord<Entry>(groupId, 'entries', recordId));
  const comments = useLive(ofRecord<Comment>(groupId, 'comments', recordId));
  const attachments = useLive(ofRecord<Attachment>(groupId, 'attachments', recordId));
  return {
    record,
    entries: byTime(entries),
    comments: byTime(comments).filter(({ deletedAt }) => deletedAt === null),
    attachments: byTime(attachments).filter(({ status }) => status !== 'deleted'),
  };
}

export const useTemplates = (groupId: string) =>
  useLive(watchList<Template>(inGroup(groupId, 'templates')));

const waitingBills = (groupId: string) =>
  watchList<Occurrence>(inGroup(groupId, 'occurrences'), 'waiting', (all) =>
    queryOf(all, where('state', 'in', ['pendingAmount', 'needsReview'])),
  );

export type WaitingBill = WithId<Occurrence> & { readonly groupId: string };

/** Monthly bills that need an amount or a decision. */
export function useWaitingBills(groupIds: readonly string[]): readonly WaitingBill[] {
  const lists = useLiveAll(groupIds.map(waitingBills));
  return lists
    .flatMap(({ data }, index) =>
      (data ?? []).map((bill) => ({ ...bill, groupId: groupIds[index] ?? '' })),
    )
    .sort((a, b) => (a.dueOn < b.dueOn ? -1 : 1));
}

export const useInvitations = (groupId: string | null) =>
  useLive(
    groupId === null
      ? null
      : watchList<Invitation>('invitations', groupId, (all) =>
          queryOf(all, where('groupId', '==', groupId)),
        ),
  );

export const useAudit = (groupId: string | null) =>
  useLive(
    groupId === null
      ? null
      : watchList<AuditEvent>(inGroup(groupId, 'audit'), 'recent', (all) =>
          queryOf(all, orderBy('createdAt', 'desc'), limit(50)),
        ),
  );

export const watchDebts = (uid: string) =>
  watchList<Debt>('personalDebts', uid, (all) =>
    queryOf(all, where('parties', 'array-contains', uid)),
  );

export function useDebts(): readonly WithId<Debt>[] | null {
  const { uid } = useMe();
  const debts = useLive(watchDebts(uid));
  return useMemo(
    () =>
      debts.data === undefined && !debts.error
        ? null
        : [...(debts.data ?? [])].sort((a, b) => b.updatedAt - a.updatedAt),
    [debts],
  );
}

export const useDebtEntries = (debtId: string) => {
  const { uid } = useMe();
  return useLive(
    watchList<DebtEntry>(`personalDebts/${debtId}/entries`, uid, (all) =>
      queryOf(all, where('parties', 'array-contains', uid)),
    ),
  );
};

export const useStatements = () => {
  const { uid } = useMe();
  return useLive(
    watchList<FinalStatement>('finalStatements', uid, (all) =>
      queryOf(all, where('personId', '==', uid)),
    ),
  );
};

/** What I owe on a debt, or what I am owed (positive). */
export const debtPosition = (debt: Debt, uid: string): number => {
  if (debt.status === 'cancelled') return 0;
  const left = debt.principal - debt.repaid;
  return debt.lenderId === uid ? left : -left;
};

export interface PersonView {
  readonly id: string;
  readonly name: string;
  /** Positive: this person owes me. */
  readonly total: number;
  readonly groups: readonly { readonly view: GroupView; readonly amount: number }[];
  readonly debts: readonly WithId<Debt>[];
}

/** Everyone I share something with, with the largest open amounts first. */
export function toPeople(
  uid: string,
  groups: readonly GroupView[],
  debts: readonly WithId<Debt>[],
): PersonView[] {
  const people = new Map<
    string,
    { name: string; groups: PersonView['groups'][number][]; debts: WithId<Debt>[] }
  >();
  const find = (id: string, name: string) => {
    const person = people.get(id) ?? { name, groups: [], debts: [] };
    people.set(id, person);
    return person;
  };
  for (const view of groups) {
    for (const { id, displayName } of view.active) {
      if (id !== uid)
        find(id, displayName).groups.push({ view, amount: view.ledger.owes(id, uid) });
    }
    for (const [id, amount] of view.ledger.debtsOf(uid)) {
      if (view.active.some((member) => member.id === id)) continue;
      find(id, view.fullName(id)).groups.push({ view, amount: -amount });
    }
  }
  for (const debt of debts) {
    const other = debt.parties.find((id) => id !== uid) ?? '';
    find(other, debt.names[other] ?? 'Former member').debts.push(debt);
  }
  return [...people]
    .map(([id, person]) => ({
      id,
      ...person,
      total:
        person.groups.reduce((sum, { amount }) => sum + amount, 0) +
        person.debts.reduce((sum, debt) => sum + debtPosition(debt, uid), 0),
    }))
    .sort((a, b) => Math.abs(b.total) - Math.abs(a.total) || a.name.localeCompare(b.name));
}
