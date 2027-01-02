import {
  settle,
  type CommandPayload,
  type Debt,
  type DebtEntry,
  type Group,
  type Member,
  type Settlement,
  type UserGroup,
} from '@domain';

import {
  CommandError,
  audit,
  collection,
  demand,
  groupRef,
  inGroup,
  load,
  loadLedger,
  loadMembers,
  openGroup,
  saveLedger,
  touch,
  type Ctx,
} from '../context';

export async function recordSettlement(ctx: Ctx, payload: CommandPayload<'recordSettlement'>) {
  const { groupId, ...payment } = payload;
  const access = await openGroup(ctx, groupId, 'A3');
  if (ctx.uid !== payment.payerId && ctx.uid !== payment.payeeId) {
    throw new CommandError('ROLE_INSUFFICIENT', 'You can record only payments to or from you.');
  }
  // Someone who has left can still settle what was open.
  const members = await loadMembers(ctx, groupId, [payment.payerId, payment.payeeId]);
  for (const id of [payment.payerId, payment.payeeId]) {
    const status = members.get(id)?.status;
    if (status === undefined || status === 'pending') throw new CommandError('NOT_FOUND');
  }
  const ledger = await loadLedger(ctx, groupId);
  const transfers = settle(
    ledger,
    payment.payerId,
    payment.payeeId,
    payment.amount,
    access.group.simplify,
  );
  const seq = touch(ctx, access);
  saveLedger(ctx, groupId, ledger, seq);
  ctx.tx.create(inGroup<Settlement>(ctx.db, groupId, 'settlements').doc(ctx.opId), {
    ...payment,
    transfers,
    kind: 'payment',
    sign: 1,
    reversesId: null,
    reason: null,
    createdBy: ctx.uid,
    createdAt: ctx.now,
    seq,
  });
  audit(ctx, groupId, 'payment.recorded', ctx.opId);
  return { settlementId: ctx.opId };
}

export async function deleteSettlement(ctx: Ctx, payload: CommandPayload<'deleteSettlement'>) {
  const { groupId, settlementId, reason } = payload;
  const access = await openGroup(ctx, groupId, 'A3');
  const settlements = inGroup<Settlement>(ctx.db, groupId, 'settlements');
  const reversal = settlements.doc(`rev_${settlementId}`);
  const payment = await load(ctx.tx, settlements.doc(settlementId));
  const party = [payment.payerId, payment.payeeId, payment.createdBy].includes(ctx.uid);
  demand(access, party ? 'A9' : 'A8');
  if (payment.kind !== 'payment' || payment.sign !== 1 || (await ctx.tx.get(reversal)).exists) {
    throw new CommandError('REVERSAL_IS_FINAL');
  }
  const ledger = await loadLedger(ctx, groupId);
  ledger.apply(payment.transfers, 1);
  const seq = touch(ctx, access);
  saveLedger(ctx, groupId, ledger, seq);
  ctx.tx.create(reversal, {
    ...payment,
    sign: -1,
    reversesId: settlementId,
    reason,
    createdBy: ctx.uid,
    createdAt: ctx.now,
    seq,
  });
  audit(ctx, groupId, 'payment.deleted', settlementId, reason);
  return {};
}

const debts = (ctx: Ctx) => collection<Debt>(ctx.db, 'personalDebts');
const debtEntries = (ctx: Ctx, debtId: string) =>
  collection<DebtEntry>(ctx.db, `personalDebts/${debtId}/entries`);

async function openDebt(ctx: Ctx, debtId: string): Promise<Debt> {
  const debt = (await ctx.tx.get(debts(ctx).doc(debtId))).data();
  if (debt === undefined || !debt.parties.includes(ctx.uid)) throw new CommandError('NOT_FOUND');
  if (debt.status === 'cancelled') throw new CommandError('REVERSAL_IS_FINAL');
  return debt;
}

/** The name of someone in one of my active groups. */
async function findRoommate(ctx: Ctx, personId: string): Promise<string> {
  const mine = await ctx.tx.get(
    collection<UserGroup>(ctx.db, `users/${ctx.uid}/groups`).where('status', '==', 'active'),
  );
  if (personId !== ctx.uid && !mine.empty) {
    const ids = mine.docs.map((row) => row.id);
    const [groups, members] = await Promise.all([
      ctx.tx.getAll(...ids.map((id) => groupRef(ctx.db, id))),
      ctx.tx.getAll(...ids.map((id) => inGroup<Member>(ctx.db, id, 'members').doc(personId))),
    ]);
    for (const [index, snapshot] of members.entries()) {
      const member = snapshot.data();
      const group = groups[index]?.data() as Group | undefined;
      if (member?.status === 'active' && group?.status === 'active') return member.displayName;
    }
  }
  throw new CommandError(
    'VALIDATION',
    'You can record debts only with people you share an active group with.',
  );
}

export async function createDebt(ctx: Ctx, payload: CommandPayload<'createDebt'>) {
  const name = await findRoommate(ctx, payload.personId);
  ctx.tx.create(debts(ctx).doc(ctx.opId), {
    parties: [ctx.uid, payload.personId],
    names: { [ctx.uid]: ctx.displayName, [payload.personId]: name },
    lenderId: payload.iOwe ? payload.personId : ctx.uid,
    borrowerId: payload.iOwe ? ctx.uid : payload.personId,
    principal: payload.amount,
    repaid: 0,
    kind: payload.kind,
    description: payload.description,
    category: payload.category,
    occurredOn: payload.occurredOn,
    status: 'open',
    createdBy: ctx.uid,
    createdAt: ctx.now,
    updatedAt: ctx.now,
  });
  return { debtId: ctx.opId };
}

const afterRepaid = (ctx: Ctx, debt: Debt, repaid: number) => ({
  repaid,
  status: repaid === debt.principal ? ('settled' as const) : ('open' as const),
  updatedAt: ctx.now,
});

export async function recordRepayment(ctx: Ctx, payload: CommandPayload<'recordRepayment'>) {
  const debt = await openDebt(ctx, payload.debtId);
  if (payload.amount > debt.principal - debt.repaid) throw new CommandError('OVER_SETTLEMENT');
  ctx.tx.create(debtEntries(ctx, payload.debtId).doc(ctx.opId), {
    parties: debt.parties,
    kind: 'repayment',
    sign: 1,
    reversesId: null,
    amount: payload.amount,
    method: payload.method,
    occurredOn: payload.occurredOn,
    reason: null,
    createdBy: ctx.uid,
    createdAt: ctx.now,
  });
  ctx.tx.update(
    debts(ctx).doc(payload.debtId),
    afterRepaid(ctx, debt, debt.repaid + payload.amount),
  );
  return { entryId: ctx.opId };
}

export async function deleteRepayment(ctx: Ctx, payload: CommandPayload<'deleteRepayment'>) {
  const debt = await openDebt(ctx, payload.debtId);
  const rows = debtEntries(ctx, payload.debtId);
  const reversal = rows.doc(`rev_${payload.entryId}`);
  const repayment = await load(ctx.tx, rows.doc(payload.entryId));
  if (repayment.kind !== 'repayment' || (await ctx.tx.get(reversal)).exists) {
    throw new CommandError('REVERSAL_IS_FINAL');
  }
  ctx.tx.create(reversal, {
    ...repayment,
    kind: 'reversal',
    sign: -1,
    reversesId: payload.entryId,
    reason: payload.reason,
    createdBy: ctx.uid,
    createdAt: ctx.now,
  });
  ctx.tx.update(
    debts(ctx).doc(payload.debtId),
    afterRepaid(ctx, debt, debt.repaid - repayment.amount),
  );
  return {};
}

export async function cancelDebt(ctx: Ctx, payload: CommandPayload<'cancelDebt'>) {
  const debt = await openDebt(ctx, payload.debtId);
  if (debt.createdBy !== ctx.uid) throw new CommandError('ROLE_INSUFFICIENT');
  if (debt.repaid > 0) throw new CommandError('HAS_REPAYMENTS');
  ctx.tx.create(debtEntries(ctx, payload.debtId).doc(ctx.opId), {
    parties: debt.parties,
    kind: 'cancellation',
    sign: -1,
    reversesId: null,
    amount: debt.principal,
    method: null,
    occurredOn: debt.occurredOn,
    reason: payload.reason,
    createdBy: ctx.uid,
    createdAt: ctx.now,
  });
  ctx.tx.update(debts(ctx).doc(payload.debtId), { status: 'cancelled', updatedAt: ctx.now });
  return {};
}
