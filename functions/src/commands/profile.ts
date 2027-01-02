import {
  Ledger,
  bypass,
  type Balances,
  type CommandPayload,
  type Debt,
  type Group,
  type Member,
  type UserGroup,
  type UserProfile,
} from '@domain';

import { isSettled, writeNetting } from './groups';
import { CommandError, collection, groupRef, inGroup, type Ctx } from '../context';

const CONSENT_VERSION = 1;
const RECENT_SIGN_IN_MS = 5 * 60_000;
const FORMER = 'Former member';

const profiles = (ctx: Ctx) => collection<UserProfile>(ctx.db, 'users');
const myGroups = (ctx: Ctx) => collection<UserGroup>(ctx.db, `users/${ctx.uid}/groups`);
const myDebts = (ctx: Ctx) =>
  collection<Debt>(ctx.db, 'personalDebts').where('parties', 'array-contains', ctx.uid);

export async function completeOnboarding(ctx: Ctx, payload: CommandPayload<'completeOnboarding'>) {
  const reference = profiles(ctx).doc(ctx.uid);
  if ((await ctx.tx.get(reference)).exists) return {};
  ctx.tx.create(reference, {
    displayName: payload.displayName,
    email: ctx.email ?? '',
    status: 'active',
    consentVersion: CONSENT_VERSION,
    consentAt: ctx.now,
    createdAt: ctx.now,
  });
  return {};
}

export async function updateProfile(ctx: Ctx, payload: CommandPayload<'updateProfile'>) {
  const [groups, debts] = await Promise.all([ctx.tx.get(myGroups(ctx)), ctx.tx.get(myDebts(ctx))]);
  const { displayName } = payload;
  ctx.tx.update(profiles(ctx).doc(ctx.uid), { displayName });
  for (const group of groups.docs) {
    ctx.tx.update(inGroup<Member>(ctx.db, group.id, 'members').doc(ctx.uid), { displayName });
  }
  for (const debt of debts.docs) ctx.tx.update(debt.ref, `names.${ctx.uid}`, displayName);
  return {};
}

/** Removes the person. What others need for their own balances stays, without a name. */
export async function deleteAccount(ctx: Ctx, _payload: CommandPayload<'deleteAccount'>) {
  if (ctx.now - ctx.authTime > RECENT_SIGN_IN_MS) throw new CommandError('REAUTH_REQUIRED');
  const [mine, debts] = await Promise.all([ctx.tx.get(myGroups(ctx)), ctx.tx.get(myDebts(ctx))]);

  const blocked: string[] = [];
  const details = await Promise.all(
    mine.docs.map(async (row) => ({
      id: row.id,
      mine: row.data(),
      group: (await ctx.tx.get(groupRef(ctx.db, row.id))).data() as Group,
      balances: (
        await ctx.tx.get(inGroup<Balances>(ctx.db, row.id, 'state').doc('balances'))
      ).data(),
    })),
  );
  for (const { mine: membership, group, balances } of details) {
    if (!isSettled(new Ledger(balances?.pairs), ctx.uid, group)) {
      blocked.push(`Settle up in ${group.name}.`);
    }
    const alone = group.memberCount <= 1;
    if (membership.status === 'active' && group.ownerId === ctx.uid) {
      if (group.status === 'active' && !alone) {
        blocked.push(`Make someone else the owner of ${group.name}.`);
      }
    }
  }
  if (debts.docs.some((debt) => debt.data().status === 'open')) {
    blocked.push('Settle your personal debts.');
  }
  if (blocked.length > 0) throw new CommandError('ACCOUNT_DELETE_BLOCKED', blocked.join(' '));

  for (const { id, mine: membership, group, balances } of details) {
    const ledger = new Ledger(balances?.pairs);
    writeNetting(ctx, id, ledger, bypass(ledger, ctx.uid), group.seq + 1);
    const active = membership.status === 'active';
    ctx.tx.update(inGroup<Member>(ctx.db, id, 'members').doc(ctx.uid), {
      displayName: FORMER,
      ...(active || membership.status === 'pending' ? { status: 'left', endedAt: ctx.now } : {}),
    });
    if (active) {
      ctx.tx.update(groupRef(ctx.db, id), {
        memberCount: group.memberCount - 1,
        seq: group.seq + 1,
        updatedAt: ctx.now,
        ...(group.memberCount <= 1 ? { status: 'archived' } : {}),
      });
    }
    ctx.tx.delete(myGroups(ctx).doc(id));
  }
  for (const debt of debts.docs) ctx.tx.update(debt.ref, `names.${ctx.uid}`, FORMER);
  ctx.tx.update(profiles(ctx).doc(ctx.uid), {
    displayName: FORMER,
    email: '',
    status: 'deleted',
  });
  ctx.after(async () => {
    const { getAuth } = await import('firebase-admin/auth');
    await getAuth().deleteUser(ctx.uid);
  });
  return {};
}
