import { createHash, createHmac } from 'node:crypto';

import {
  bypass,
  nextDueDate,
  toIsoDate,
  type CommandPayload,
  type FinalStatement,
  type Group,
  type Invitation,
  type Ledger,
  type Member,
  type Role,
  type Settlement,
  type Template,
  type Transfer,
  type UserGroup,
} from '@domain';

import {
  CommandError,
  audit,
  collection,
  groupRef,
  inGroup,
  limitRate,
  load,
  loadLedger,
  loadMembers,
  openGroup,
  saveLedger,
  touch,
  type Ctx,
  type GroupAccess,
} from '../context';

export const MAX_MEMBERS = 50;
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

const memberRef = (ctx: Ctx, groupId: string, personId: string) =>
  inGroup<Member>(ctx.db, groupId, 'members').doc(personId);
const myGroupRef = (ctx: Ctx, personId: string, groupId: string) =>
  collection<UserGroup>(ctx.db, `users/${personId}/groups`).doc(groupId);
const invitations = (db: Ctx['db']) => collection<Invitation>(db, 'invitations');

export async function createGroup(ctx: Ctx, payload: CommandPayload<'createGroup'>) {
  const groupId = ctx.opId;
  ctx.tx.create(groupRef(ctx.db, groupId), {
    ...payload,
    requireApproval: false,
    simplify: false,
    status: 'active',
    ownerId: ctx.uid,
    memberCount: 1,
    version: 1,
    seq: 1,
    createdAt: ctx.now,
    updatedAt: ctx.now,
  });
  ctx.tx.create(memberRef(ctx, groupId, ctx.uid), {
    displayName: ctx.displayName,
    role: 'owner',
    status: 'active',
    joinedAt: ctx.now,
    endedAt: null,
  });
  ctx.tx.create(myGroupRef(ctx, ctx.uid, groupId), {
    name: payload.name,
    role: 'owner',
    status: 'active',
  });
  audit(ctx, groupId, 'group.created', groupId);
  return { groupId };
}

export async function updateGroup(ctx: Ctx, payload: CommandPayload<'updateGroup'>) {
  const { groupId, expectedVersion, ...settings } = payload;
  const access = await openGroup(ctx, groupId, 'A12');
  if (access.group.version !== expectedVersion) throw new CommandError('VERSION_CONFLICT');
  const people =
    settings.name === access.group.name
      ? []
      : (await ctx.tx.get(inGroup<Member>(ctx.db, groupId, 'members'))).docs;
  touch(ctx, access, { ...settings, version: expectedVersion + 1 });
  for (const person of people) {
    ctx.tx.set(
      myGroupRef(ctx, person.id, groupId),
      { name: settings.name, role: person.data().role, status: person.data().status },
      { merge: true },
    );
  }
  audit(ctx, groupId, 'group.changed', groupId);
  return {};
}

export async function setGroupArchived(ctx: Ctx, payload: CommandPayload<'setGroupArchived'>) {
  const access = await openGroup(ctx, payload.groupId, 'A13');
  const status = payload.archived ? 'archived' : 'active';
  if (access.group.status === status) return {};
  const bills = payload.archived
    ? []
    : (
        await ctx.tx.get(
          inGroup<Template>(ctx.db, access.id, 'templates').where('state', '==', 'active'),
        )
      ).docs;
  const today = toIsoDate(ctx.now);
  for (const bill of bills) {
    // Nobody was billed while the group was archived.
    const generateFrom = bill.data().generateFrom > today ? bill.data().generateFrom : today;
    const nextDueOn = nextDueDate({ ...bill.data(), generateFrom });
    ctx.tx.update(bill.ref, { generateFrom, nextDueOn });
  }
  touch(ctx, access, { status });
  audit(ctx, access.id, payload.archived ? 'group.archived' : 'group.unarchived', access.id);
  return {};
}

// ---- Invitations -----------------------------------------------------------------------------

export const hashToken = (token: string): string =>
  createHash('sha256').update(token).digest('hex');

/** A keyed hash, so that nobody can test which addresses were invited. */
export const hashEmail = (email: string): string =>
  createHmac('sha256', process.env.INVITE_HMAC_KEY ?? 'local-development-only')
    .update(email.trim().toLowerCase())
    .digest('hex');

export async function createInvitation(ctx: Ctx, payload: CommandPayload<'createInvitation'>) {
  const access = await openGroup(ctx, payload.groupId, 'A14');
  const count = await limitRate(ctx, 'invite', 20, DAY);
  count();
  const link = payload.kind === 'link';
  ctx.tx.create(invitations(ctx.db).doc(ctx.opId), {
    groupId: access.id,
    kind: payload.kind,
    tokenHash: link ? payload.tokenHash : null,
    emailHash: link ? null : hashEmail(payload.email),
    expiresAt: ctx.now + payload.days * DAY,
    maxUses: link ? payload.maxUses : 1,
    uses: 0,
    revokedAt: null,
    createdBy: ctx.uid,
    createdAt: ctx.now,
  });
  audit(ctx, access.id, 'invitation.created', ctx.opId);
  return { invitationId: ctx.opId };
}

export async function revokeInvitation(ctx: Ctx, payload: CommandPayload<'revokeInvitation'>) {
  const reference = invitations(ctx.db).doc(payload.invitationId);
  const invitation = await load(ctx.tx, reference);
  const access = await openGroup(ctx, invitation.groupId, 'A14');
  ctx.tx.update(reference, { revokedAt: ctx.now });
  audit(ctx, access.id, 'invitation.revoked', payload.invitationId);
  return {};
}

const isOpen = (invitation: Invitation, now: number): boolean =>
  invitation.revokedAt === null &&
  invitation.expiresAt > now &&
  invitation.uses < invitation.maxUses;

/** Finds an invitation that this person may use. Every failure looks the same. */
async function findInvitation(
  ctx: Pick<Ctx, 'db' | 'tx' | 'email'>,
  payload: CommandPayload<'redeemInvitation'>,
) {
  if ('token' in payload) {
    const query = invitations(ctx.db).where('tokenHash', '==', hashToken(payload.token)).limit(1);
    return (await ctx.tx.get(query)).docs[0];
  }
  const snapshot = await ctx.tx.get(invitations(ctx.db).doc(payload.invitationId));
  const forMe = ctx.email !== null && snapshot.data()?.emailHash === hashEmail(ctx.email);
  return forMe ? snapshot : undefined;
}

export async function redeemInvitation(ctx: Ctx, payload: CommandPayload<'redeemInvitation'>) {
  const found = await findInvitation(ctx, payload);
  const invitation = found?.data();
  if (!found || !invitation) throw new CommandError('INVITATION_INVALID');
  const { groupId } = invitation;
  const [groupSnapshot, memberSnapshot] = await Promise.all([
    ctx.tx.get(groupRef(ctx.db, groupId)),
    ctx.tx.get(memberRef(ctx, groupId, ctx.uid)),
  ]);
  const [group, member] = [groupSnapshot.data(), memberSnapshot.data()];
  if (member?.status === 'active' || member?.status === 'pending') {
    return { groupId, status: member.status };
  }
  if (!isOpen(invitation, ctx.now) || group?.status !== 'active') {
    throw new CommandError('INVITATION_INVALID');
  }
  const count = await limitRate(ctx, 'join', 20, HOUR);
  if (group.memberCount >= MAX_MEMBERS) {
    throw new CommandError('QUOTA_EXCEEDED', `A group can have ${MAX_MEMBERS} people.`);
  }
  const status = group.requireApproval ? 'pending' : 'active';
  count();
  ctx.tx.update(found.ref, { uses: invitation.uses + 1 });
  ctx.tx.update(groupRef(ctx.db, groupId), {
    memberCount: group.memberCount + (status === 'active' ? 1 : 0),
    seq: group.seq + 1,
    updatedAt: ctx.now,
  });
  ctx.tx.set(memberRef(ctx, groupId, ctx.uid), {
    displayName: ctx.displayName,
    role: 'member',
    status,
    joinedAt: ctx.now,
    endedAt: null,
  });
  ctx.tx.set(myGroupRef(ctx, ctx.uid, groupId), { name: group.name, role: 'member', status });
  audit(ctx, groupId, status === 'active' ? 'member.joined' : 'member.asked', ctx.uid);
  return { groupId, status };
}

export async function previewInvitation(ctx: Ctx, token: string) {
  const count = await limitRate(ctx, 'preview', 30, HOUR);
  const invitation = (await findInvitation(ctx, { token }))?.data();
  if (!invitation) throw new CommandError('INVITATION_INVALID');
  const [group, member] = await Promise.all([
    ctx.tx.get(groupRef(ctx.db, invitation.groupId)),
    ctx.tx.get(memberRef(ctx, invitation.groupId, ctx.uid)),
  ]);
  const data = group.data();
  const status = member.data()?.status ?? null;
  const inside = status === 'active' || status === 'pending';
  if (!data || (!inside && (!isOpen(invitation, ctx.now) || data.status !== 'active'))) {
    throw new CommandError('INVITATION_INVALID');
  }
  count();
  return {
    groupId: invitation.groupId,
    groupName: data.name,
    memberCount: data.memberCount,
    requireApproval: data.requireApproval,
    myStatus: inside ? status : null,
  };
}

export async function listMyInvitations(ctx: Ctx) {
  if (ctx.email === null) return { invitations: [] };
  const query = invitations(ctx.db).where('emailHash', '==', hashEmail(ctx.email)).limit(20);
  const open = (await ctx.tx.get(query)).docs.filter((row) => isOpen(row.data(), ctx.now));
  const result = await Promise.all(
    open.map(async (row) => {
      const { groupId, createdBy } = row.data();
      const [group, me, inviter] = await Promise.all([
        ctx.tx.get(groupRef(ctx.db, groupId)),
        ctx.tx.get(memberRef(ctx, groupId, ctx.uid)),
        ctx.tx.get(memberRef(ctx, groupId, createdBy)),
      ]);
      const status = me.data()?.status;
      if (group.data()?.status !== 'active' || status === 'active' || status === 'pending') {
        return [];
      }
      return [
        {
          invitationId: row.id,
          groupName: group.data()?.name ?? '',
          invitedBy: inviter.data()?.displayName ?? '',
        },
      ];
    }),
  );
  return { invitations: result.flat() };
}

// ---- People ----------------------------------------------------------------------------------

async function openPerson(ctx: Ctx, groupId: string, personId: string, status: Member['status']) {
  const person = (await loadMembers(ctx, groupId, [personId])).get(personId);
  if (person?.status !== status) throw new CommandError('NOT_FOUND');
  return person;
}

function setRole(ctx: Ctx, groupId: string, personId: string, role: Role): void {
  ctx.tx.update(memberRef(ctx, groupId, personId), { role });
  ctx.tx.update(myGroupRef(ctx, personId, groupId), { role });
}

export async function decideJoin(ctx: Ctx, payload: CommandPayload<'decideJoin'>) {
  const { groupId, personId, accept } = payload;
  const access = await openGroup(ctx, groupId, 'A15');
  await openPerson(ctx, groupId, personId, 'pending');
  if (accept && access.group.memberCount >= MAX_MEMBERS) throw new CommandError('QUOTA_EXCEEDED');
  const status = accept ? 'active' : 'removed';
  ctx.tx.update(memberRef(ctx, groupId, personId), {
    status,
    ...(accept ? { joinedAt: ctx.now } : { endedAt: ctx.now }),
  });
  ctx.tx.update(myGroupRef(ctx, personId, groupId), { status });
  touch(ctx, access, { memberCount: access.group.memberCount + (accept ? 1 : 0) });
  audit(ctx, groupId, accept ? 'member.accepted' : 'member.declined', personId);
  return {};
}

export async function changeRole(ctx: Ctx, payload: CommandPayload<'changeRole'>) {
  const { groupId, personId, role } = payload;
  const access = await openGroup(ctx, groupId, role === 'admin' ? 'A18' : 'A19');
  const person = await openPerson(ctx, groupId, personId, 'active');
  if (person.role === 'owner') throw new CommandError('OWNER_MUST_TRANSFER');
  setRole(ctx, groupId, personId, role);
  touch(ctx, access);
  audit(ctx, groupId, `role.${role}`, personId);
  return {};
}

export async function transferOwnership(ctx: Ctx, payload: CommandPayload<'transferOwnership'>) {
  const { groupId, personId, groupName } = payload;
  const access = await openGroup(ctx, groupId, 'A20');
  if (groupName.trim() !== access.group.name) {
    throw new CommandError('VALIDATION', 'Type the exact name of the group to confirm.');
  }
  const person = await openPerson(ctx, groupId, personId, 'active');
  if (person.role === 'owner') throw new CommandError('VALIDATION');
  setRole(ctx, groupId, ctx.uid, 'admin');
  setRole(ctx, groupId, personId, 'owner');
  touch(ctx, access, { ownerId: personId });
  audit(ctx, groupId, 'owner.changed', personId);
  return {};
}

/** Ends a membership and keeps a statement of what was open. All reads must be done before. */
function endMembership(
  ctx: Ctx,
  access: GroupAccess,
  personId: string,
  status: 'left' | 'removed',
  ledger: Ledger,
  names: ReadonlyMap<string, Member>,
): number {
  ctx.tx.update(memberRef(ctx, access.id, personId), { status, endedAt: ctx.now });
  ctx.tx.update(myGroupRef(ctx, personId, access.id), { status });
  ctx.tx.create(collection<FinalStatement>(ctx.db, 'finalStatements').doc(ctx.opId), {
    personId,
    groupId: access.id,
    groupName: access.group.name,
    createdAt: ctx.now,
    lines: [...ledger.debtsOf(personId)].map(([id, amount]) => ({
      name: names.get(id)?.displayName ?? '',
      amount,
    })),
  });
  return touch(ctx, access, { memberCount: access.group.memberCount - 1 });
}

export async function removeMember(ctx: Ctx, payload: CommandPayload<'removeMember'>) {
  const { groupId, personId, reason } = payload;
  const access = await openGroup(ctx, groupId, 'A16');
  const person = await openPerson(ctx, groupId, personId, 'active');
  if (person.role === 'owner') throw new CommandError('OWNER_MUST_TRANSFER');
  if (person.role === 'admin' && access.me.role !== 'owner') {
    throw new CommandError('ROLE_INSUFFICIENT');
  }
  const ledger = await loadLedger(ctx, groupId);
  const names = await loadMembers(ctx, groupId, ledger.debtsOf(personId).keys());
  endMembership(ctx, access, personId, 'removed', ledger, names);
  audit(ctx, groupId, 'member.removed', personId, reason);
  return {};
}

/** With simplified debts only the total counts, because the others can pay each other. */
export const isSettled = (ledger: Ledger, personId: string, group: Group): boolean =>
  ledger.debtsOf(personId).size === 0 || (group.simplify && ledger.position(personId) === 0);

/** Records the debts that moved to others when someone left with a total of zero. */
export function writeNetting(
  ctx: Ctx,
  groupId: string,
  ledger: Ledger,
  transfers: Transfer[],
  seq: number,
): void {
  if (transfers.length === 0) return;
  saveLedger(ctx, groupId, ledger, seq);
  ctx.tx.create(inGroup<Settlement>(ctx.db, groupId, 'settlements').doc(`${ctx.opId}_${ctx.uid}`), {
    kind: 'netting',
    sign: 1,
    reversesId: null,
    payerId: ctx.uid,
    payeeId: ctx.uid,
    amount: 0,
    transfers,
    method: 'other',
    reference: '',
    note: '',
    occurredOn: toIsoDate(ctx.now),
    reason: null,
    createdBy: ctx.uid,
    createdAt: ctx.now,
    seq,
  });
}

export async function leaveGroup(ctx: Ctx, payload: CommandPayload<'leaveGroup'>) {
  const access = await openGroup(ctx, payload.groupId, 'A21');
  if (access.me.role === 'owner') throw new CommandError('OWNER_MUST_TRANSFER');
  const ledger = await loadLedger(ctx, access.id);
  if (!isSettled(ledger, ctx.uid, access.group)) throw new CommandError('BALANCE_NOT_ZERO');
  const moved = bypass(ledger, ctx.uid);
  const seq = endMembership(ctx, access, ctx.uid, 'left', ledger, new Map());
  writeNetting(ctx, access.id, ledger, moved, seq);
  audit(ctx, access.id, 'member.left', ctx.uid);
  return {};
}
