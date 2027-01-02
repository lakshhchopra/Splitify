import {
  calculateExpense,
  calculateRefund,
  subtract,
  type Attachment,
  type Calculated,
  type CommandPayload,
  type Comment,
  type Entry,
  type ExpenseInput,
  type ExpenseRecord,
  type Member,
  type Transfer,
} from '@domain';

import {
  CommandError,
  audit,
  collection,
  demand,
  inGroup,
  load,
  loadLedger,
  loadMembers,
  openGroup,
  requirePeople,
  saveLedger,
  touch,
  type Ctx,
  type GroupAccess,
} from '../context';

const records = (ctx: Ctx, groupId: string) => inGroup<ExpenseRecord>(ctx.db, groupId, 'records');
const entries = (ctx: Ctx, groupId: string) => inGroup<Entry>(ctx.db, groupId, 'entries');

const toInput = (payload: ExpenseInput): ExpenseInput => ({
  total: payload.total,
  description: payload.description,
  note: payload.note,
  category: payload.category,
  tags: payload.tags,
  occurredOn: payload.occurredOn,
  splitMethod: payload.splitMethod,
  splitInput: payload.splitInput,
  paid: payload.paid,
});

interface NewExpense {
  readonly recordId: string;
  readonly authorId: string;
  readonly templateId: string | null;
}

/** Writes a new expense. All reads must be done before. */
export function writeExpense(
  ctx: Ctx,
  access: GroupAccess,
  ledger: Awaited<ReturnType<typeof loadLedger>>,
  input: ExpenseInput,
  { recordId, authorId, templateId }: NewExpense,
): void {
  const calculated = calculateExpense(input);
  ledger.apply(calculated.transfers, 1);
  const seq = touch(ctx, access);
  saveLedger(ctx, access.id, ledger, seq);
  ctx.tx.create(
    entries(ctx, access.id).doc(recordId),
    entry(ctx, input, calculated, seq, {
      recordId,
      kind: 'expense',
      sign: 1,
      targetId: null,
      reason: null,
    }),
  );
  ctx.tx.create(records(ctx, access.id).doc(recordId), {
    ...input,
    ...calculated,
    headId: recordId,
    status: 'active',
    refunded: 0,
    netPaid: calculated.paid,
    netShares: calculated.shares,
    authorId,
    createdAt: ctx.now,
    revisedAt: null,
    templateId,
  });
}

function entry(
  ctx: Ctx,
  input: Pick<ExpenseInput, 'description' | 'occurredOn'>,
  { paid, shares, transfers }: Calculated,
  seq: number,
  rest: Pick<Entry, 'recordId' | 'kind' | 'sign' | 'targetId' | 'reason'>,
): Entry {
  return {
    ...rest,
    total: Object.values(paid).reduce((sum, amount) => sum + amount, 0),
    description: input.description,
    occurredOn: input.occurredOn,
    paid,
    shares,
    transfers: transfers as Transfer[],
    createdBy: ctx.uid,
    createdAt: ctx.now,
    seq,
  };
}

/** Members change their own records, admins also those of members, and the owner every one. */
export async function demandControl(
  ctx: Ctx,
  access: GroupAccess,
  authorId: string,
  own: 'A5' | 'A6' | 'A10',
  others: 'A7' | 'A11',
): Promise<void> {
  if (authorId === ctx.uid) return demand(access, own);
  const author = (await loadMembers(ctx, access.id, [authorId])).get(authorId) as
    Member | undefined;
  demand(access, others, author?.role === 'member');
}

/** Loads an expense that is about to change, and checks that it is still the version on screen. */
async function openExpense(
  ctx: Ctx,
  payload: { groupId: string; recordId: string; expectedHeadId: string },
  own: 'A5' | 'A6',
) {
  const access = await openGroup(ctx, payload.groupId, 'A3');
  const record = await load(ctx.tx, records(ctx, access.id).doc(payload.recordId));
  await demandControl(ctx, access, record.authorId, own, 'A7');
  if (record.status === 'deleted') throw new CommandError('REVERSAL_IS_FINAL');
  if (record.headId !== payload.expectedHeadId) throw new CommandError('VERSION_CONFLICT');
  return { access, record, ledger: await loadLedger(ctx, access.id) };
}

export async function createExpense(ctx: Ctx, payload: CommandPayload<'createExpense'>) {
  const access = await openGroup(ctx, payload.groupId, 'A3');
  await requirePeople(ctx, access.id, [payload.paid, payload.splitInput]);
  const ledger = await loadLedger(ctx, access.id);
  writeExpense(ctx, access, ledger, toInput(payload), {
    recordId: ctx.opId,
    authorId: ctx.uid,
    templateId: null,
  });
  audit(ctx, access.id, 'expense.created', ctx.opId);
  return { recordId: ctx.opId };
}

export async function reviseExpense(ctx: Ctx, payload: CommandPayload<'reviseExpense'>) {
  const { access, record, ledger } = await openExpense(ctx, payload, 'A5');
  if (record.refunded > 0) throw new CommandError('HAS_REFUND');
  await requirePeople(
    ctx,
    access.id,
    [payload.paid, payload.splitInput],
    [record.paid, record.shares],
  );
  const input = toInput(payload);
  const calculated = calculateExpense(input);
  ledger.apply(record.transfers, -1);
  ledger.apply(calculated.transfers, 1);

  const seq = touch(ctx, access);
  saveLedger(ctx, access.id, ledger, seq);
  const shared = { recordId: payload.recordId, targetId: record.headId, reason: payload.reason };
  ctx.tx.create(
    entries(ctx, access.id).doc(`rev_${record.headId}`),
    entry(ctx, record, record, seq, { ...shared, kind: 'reversal', sign: -1 }),
  );
  ctx.tx.create(
    entries(ctx, access.id).doc(ctx.opId),
    entry(ctx, input, calculated, seq, { ...shared, kind: 'revision', sign: 1 }),
  );
  ctx.tx.update(records(ctx, access.id).doc(payload.recordId), {
    ...input,
    ...calculated,
    headId: ctx.opId,
    netPaid: calculated.paid,
    netShares: calculated.shares,
    revisedAt: ctx.now,
  });
  audit(ctx, access.id, 'expense.changed', payload.recordId, payload.reason);
  return { recordId: payload.recordId };
}

export async function deleteExpense(ctx: Ctx, payload: CommandPayload<'deleteExpense'>) {
  const { access, record, ledger } = await openExpense(ctx, payload, 'A6');
  if (record.refunded > 0) throw new CommandError('HAS_REFUND');
  ledger.apply(record.transfers, -1);
  const seq = touch(ctx, access);
  saveLedger(ctx, access.id, ledger, seq);
  ctx.tx.create(
    entries(ctx, access.id).doc(`rev_${record.headId}`),
    entry(ctx, record, record, seq, {
      recordId: payload.recordId,
      kind: 'reversal',
      sign: -1,
      targetId: record.headId,
      reason: payload.reason,
    }),
  );
  ctx.tx.update(records(ctx, access.id).doc(payload.recordId), {
    status: 'deleted',
    netPaid: {},
    netShares: {},
    revisedAt: ctx.now,
  });
  audit(ctx, access.id, 'expense.deleted', payload.recordId, payload.reason);
  return {};
}

/** Refunds that still count, oldest first. */
async function activeRefunds(ctx: Ctx, groupId: string, recordId: string) {
  const rows = (await ctx.tx.get(entries(ctx, groupId).where('recordId', '==', recordId))).docs;
  const undone = new Set(rows.map((row) => row.data().targetId).filter(Boolean));
  return rows.filter((row) => row.data().kind === 'refund' && !undone.has(row.id));
}

function writeRefunds(
  ctx: Ctx,
  groupId: string,
  recordId: string,
  record: ExpenseRecord,
  refunds: readonly Calculated[],
): void {
  const netPaid = subtract(
    record.paid,
    refunds.map((row) => row.paid),
  );
  ctx.tx.update(records(ctx, groupId).doc(recordId), {
    netPaid,
    netShares: subtract(
      record.shares,
      refunds.map((row) => row.shares),
    ),
    refunded: record.total - Object.values(netPaid).reduce((sum, amount) => sum + amount, 0),
    revisedAt: ctx.now,
  });
}

export async function refundExpense(ctx: Ctx, payload: CommandPayload<'refundExpense'>) {
  const { access, record, ledger } = await openExpense(ctx, payload, 'A6');
  const earlier = (await activeRefunds(ctx, access.id, payload.recordId)).map((row) => row.data());
  const refund = calculateRefund(record, earlier, payload.amount);
  ledger.apply(refund.transfers, -1);
  const seq = touch(ctx, access);
  saveLedger(ctx, access.id, ledger, seq);
  ctx.tx.create(
    entries(ctx, access.id).doc(ctx.opId),
    entry(ctx, record, refund, seq, {
      recordId: payload.recordId,
      kind: 'refund',
      sign: -1,
      // The expense is not its "target": only a reversal or a revision ends a row.
      targetId: null,
      reason: payload.reason,
    }),
  );
  writeRefunds(ctx, access.id, payload.recordId, record, [...earlier, refund]);
  audit(ctx, access.id, 'expense.refunded', payload.recordId, payload.reason);
  return { entryId: ctx.opId };
}

export async function undoRefund(ctx: Ctx, payload: CommandPayload<'undoRefund'>) {
  const access = await openGroup(ctx, payload.groupId, 'A3');
  const refund = await load(ctx.tx, entries(ctx, access.id).doc(payload.entryId));
  if (refund.kind !== 'refund') throw new CommandError('NOT_FOUND');
  const record = await load(ctx.tx, records(ctx, access.id).doc(refund.recordId));
  await demandControl(ctx, access, record.authorId, 'A6', 'A7');
  const active = await activeRefunds(ctx, access.id, refund.recordId);
  if (!active.some((row) => row.id === payload.entryId)) {
    throw new CommandError('REVERSAL_IS_FINAL');
  }
  const ledger = await loadLedger(ctx, access.id);
  ledger.apply(refund.transfers, 1);
  const seq = touch(ctx, access);
  saveLedger(ctx, access.id, ledger, seq);
  ctx.tx.create(
    entries(ctx, access.id).doc(`rev_${payload.entryId}`),
    entry(ctx, refund, refund, seq, {
      recordId: refund.recordId,
      kind: 'reversal',
      sign: 1,
      targetId: payload.entryId,
      reason: payload.reason,
    }),
  );
  const rest = active.filter((row) => row.id !== payload.entryId).map((row) => row.data());
  writeRefunds(ctx, access.id, refund.recordId, record, rest);
  audit(ctx, access.id, 'refund.undone', refund.recordId, payload.reason);
  return {};
}

export async function addComment(ctx: Ctx, payload: CommandPayload<'addComment'>) {
  const access = await openGroup(ctx, payload.groupId, 'A3');
  await load(ctx.tx, records(ctx, access.id).doc(payload.recordId));
  ctx.tx.create(inGroup<Comment>(ctx.db, access.id, 'comments').doc(ctx.opId), {
    recordId: payload.recordId,
    authorId: ctx.uid,
    body: payload.body,
    createdAt: ctx.now,
    deletedAt: null,
  });
  return { commentId: ctx.opId };
}

export async function deleteComment(ctx: Ctx, payload: CommandPayload<'deleteComment'>) {
  const access = await openGroup(ctx, payload.groupId, 'A3');
  const reference = inGroup<Comment>(ctx.db, access.id, 'comments').doc(payload.commentId);
  const comment = await load(ctx.tx, reference);
  if (comment.authorId !== ctx.uid) throw new CommandError('ROLE_INSUFFICIENT');
  ctx.tx.update(reference, { body: '', deletedAt: ctx.now });
  return {};
}

const MAX_RECEIPTS = 5;
const MAX_GROUP_RECEIPTS = 200;

export async function createAttachment(ctx: Ctx, payload: CommandPayload<'createAttachment'>) {
  const access = await openGroup(ctx, payload.groupId, 'A3');
  const attachments = inGroup<Attachment>(ctx.db, access.id, 'attachments');
  const [settings, mine, all] = await Promise.all([
    ctx.tx.get(collection<{ uploadsEnabled?: boolean }>(ctx.db, 'config').doc('public')),
    ctx.tx.get(attachments.where('recordId', '==', payload.recordId)),
    ctx.tx.get(attachments.where('status', 'in', ['pending', 'uploaded']).count()),
  ]);
  await load(ctx.tx, records(ctx, access.id).doc(payload.recordId));
  if (settings.data()?.uploadsEnabled === false) {
    throw new CommandError('QUOTA_EXCEEDED', 'Receipts are switched off for now.');
  }
  const used = mine.docs.filter((row) => ['pending', 'uploaded'].includes(row.data().status));
  if (used.length >= MAX_RECEIPTS) {
    throw new CommandError('QUOTA_EXCEEDED', `An expense can have ${MAX_RECEIPTS} receipts.`);
  }
  if (all.data().count >= MAX_GROUP_RECEIPTS) {
    throw new CommandError('QUOTA_EXCEEDED', 'This group has no space for more receipts.');
  }
  touch(ctx, access);
  ctx.tx.create(attachments.doc(ctx.opId), {
    recordId: payload.recordId,
    status: 'pending',
    uploadedBy: ctx.uid,
    sizeBytes: payload.sizeBytes,
    failure: null,
    createdAt: ctx.now,
  });
  return { attachmentId: ctx.opId, path: `uploads/${ctx.uid}/${access.id}/${ctx.opId}` };
}

export async function deleteAttachment(ctx: Ctx, payload: CommandPayload<'deleteAttachment'>) {
  const access = await openGroup(ctx, payload.groupId, 'A3');
  const reference = inGroup<Attachment>(ctx.db, access.id, 'attachments').doc(payload.attachmentId);
  const attachment = await load(ctx.tx, reference);
  await demandControl(ctx, access, attachment.uploadedBy, 'A10', 'A11');
  if (attachment.status === 'deleted') throw new CommandError('REVERSAL_IS_FINAL');
  ctx.tx.update(reference, { status: 'deleted' });
  audit(ctx, access.id, 'receipt.deleted', attachment.recordId, payload.reason);
  ctx.after(async () => {
    const { getStorage } = await import('firebase-admin/storage');
    await getStorage()
      .bucket()
      .file(`receipts/${access.id}/${payload.attachmentId}`)
      .delete({ ignoreNotFound: true });
  });
  return {};
}
