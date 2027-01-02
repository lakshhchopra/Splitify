import type {
  CollectionReference,
  DocumentReference,
  Firestore,
  Transaction,
} from 'firebase-admin/firestore';

import {
  ERROR_MESSAGES,
  Ledger,
  isAllowed,
  type ActionId,
  type Balances,
  type ErrorCode,
  type Group,
  type Member,
  type Values,
} from '@domain';

/** A refusal that the person should see. Anything else is a fault and is logged. */
export class CommandError extends Error {
  readonly code: ErrorCode;
  constructor(code: ErrorCode, message: string = ERROR_MESSAGES[code]) {
    super(message);
    this.name = 'CommandError';
    this.code = code;
  }
}

/** The verified person behind a request. Never taken from the payload. */
export interface Actor {
  readonly uid: string;
  readonly email: string | null;
  /** When they last entered their Google account, in milliseconds. */
  readonly authTime: number;
}

export interface Ctx extends Actor {
  readonly db: Firestore;
  readonly tx: Transaction;
  readonly now: number;
  /** ID of the operation. New documents use it, so a repeated request cannot create a second one. */
  readonly opId: string;
  readonly displayName: string;
  /** Work for after the commit, such as deleting a file. */
  readonly after: (work: () => Promise<void>) => void;
}

const typed = <T>(reference: CollectionReference): CollectionReference<T> =>
  reference as unknown as CollectionReference<T>;

export const groupRef = (db: Firestore, groupId: string) =>
  typed<Group>(db.collection('groups')).doc(groupId);

/** A subcollection of a group, with the type of its documents. */
export const inGroup = <T>(db: Firestore, groupId: string, name: string) =>
  typed<T>(db.collection('groups').doc(groupId).collection(name));

export const collection = <T>(db: Firestore, path: string) => typed<T>(db.collection(path));

export async function load<T>(tx: Transaction, reference: DocumentReference<T>): Promise<T> {
  const data = (await tx.get(reference)).data();
  if (data === undefined) throw new CommandError('NOT_FOUND');
  return data;
}

export interface GroupAccess {
  readonly id: string;
  readonly group: Group;
  readonly me: Member;
}

/** Loads a group for an active member, and checks the permission matrix. */
export async function openGroup(
  ctx: Ctx,
  groupId: string,
  action: ActionId,
  conditionMet = true,
): Promise<GroupAccess> {
  const [group, me] = await Promise.all([
    ctx.tx.get(groupRef(ctx.db, groupId)),
    ctx.tx.get(inGroup<Member>(ctx.db, groupId, 'members').doc(ctx.uid)),
  ]);
  const [groupData, member] = [group.data(), me.data()];
  // The same answer for a group that does not exist, so that nobody can look for groups.
  if (groupData === undefined || member?.status !== 'active') throw new CommandError('NOT_MEMBER');
  const access = { id: groupId, group: groupData, me: member };
  demand(access, action, conditionMet);
  return access;
}

export function demand(access: GroupAccess, action: ActionId, conditionMet = true): void {
  const check = (archived: boolean) =>
    isAllowed(action, access.me.role, { archived, conditionMet });
  if (check(access.group.status === 'archived')) return;
  throw new CommandError(check(false) ? 'GROUP_ARCHIVED' : 'ROLE_INSUFFICIENT');
}

export async function loadMembers(
  ctx: Ctx,
  groupId: string,
  people: Iterable<string>,
): Promise<Map<string, Member>> {
  const ids = [...new Set(people)];
  if (ids.length === 0) return new Map();
  const members = inGroup<Member>(ctx.db, groupId, 'members');
  const snapshots = await ctx.tx.getAll(...ids.map((id) => members.doc(id)));
  return new Map(
    snapshots.flatMap((snapshot) => {
      const data = snapshot.data();
      return data === undefined ? [] : [[snapshot.id, data] as const];
    }),
  );
}

/** Everyone in a new record must be active. An edit may keep people who have left since. */
export async function requirePeople(
  ctx: Ctx,
  groupId: string,
  people: readonly Values[],
  alreadyThere: readonly Values[] = [],
): Promise<void> {
  const ids = new Set(people.flatMap((values) => Object.keys(values)));
  const known = new Set(alreadyThere.flatMap((values) => Object.keys(values)));
  const members = await loadMembers(ctx, groupId, ids);
  for (const id of ids) {
    if (members.get(id)?.status !== 'active' && !known.has(id)) {
      throw new CommandError('VALIDATION', 'Everyone in the expense must be in the group.');
    }
  }
}

const balancesRef = (db: Firestore, groupId: string) =>
  inGroup<Balances>(db, groupId, 'state').doc('balances');

export async function loadLedger(ctx: Ctx, groupId: string): Promise<Ledger> {
  const balances = (await ctx.tx.get(balancesRef(ctx.db, groupId))).data();
  return new Ledger(balances?.pairs);
}

/** Marks the group as changed. Every change goes through here, so two of them cannot overlap. */
export function touch(ctx: Ctx, access: GroupAccess, change: Partial<Group> = {}): number {
  const seq = access.group.seq + 1;
  ctx.tx.update(groupRef(ctx.db, access.id), { ...change, seq, updatedAt: ctx.now });
  return seq;
}

export function saveLedger(ctx: Ctx, groupId: string, ledger: Ledger, seq: number): void {
  ctx.tx.set(balancesRef(ctx.db, groupId), { pairs: ledger.toValues(), seq });
}

/** Who did what, without amounts or descriptions. */
export function audit(
  ctx: Ctx,
  groupId: string,
  action: string,
  targetId: string | null,
  reason: string | null = null,
): void {
  ctx.tx.create(inGroup(ctx.db, groupId, 'audit').doc(ctx.opId), {
    actorId: ctx.uid,
    action,
    targetId,
    reason,
    createdAt: ctx.now,
  });
}

/** Counts attempts per person. Returns the write that counts this one, for after all reads. */
export async function limitRate(
  ctx: Pick<Ctx, 'db' | 'tx' | 'uid' | 'now'>,
  bucket: string,
  max: number,
  windowMs: number,
): Promise<() => void> {
  const reference = collection<{ windowStart: number; count: number }>(ctx.db, 'rateLimits').doc(
    `${ctx.uid}_${bucket}`,
  );
  const current = (await ctx.tx.get(reference)).data();
  const open = current !== undefined && ctx.now - current.windowStart < windowMs;
  if (open && current.count >= max) throw new CommandError('RATE_LIMITED');
  return () => {
    ctx.tx.set(reference, {
      windowStart: open ? current.windowStart : ctx.now,
      count: (open ? current.count : 0) + 1,
    });
  };
}
