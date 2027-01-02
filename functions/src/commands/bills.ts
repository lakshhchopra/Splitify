import type { Firestore } from 'firebase-admin/firestore';

import {
  addMonths,
  calculateExpense,
  nextDueDate,
  toIsoDate,
  type CommandPayload,
  type ExpenseInput,
  type Member,
  type Occurrence,
  type Template,
} from '@domain';

import {
  CommandError,
  audit,
  groupRef,
  inGroup,
  load,
  loadLedger,
  loadMembers,
  openGroup,
  requirePeople,
  touch,
  type Ctx,
} from '../context';
import { writeExpense } from './expenses';

const templates = (db: Firestore, groupId: string) => inGroup<Template>(db, groupId, 'templates');
const occurrences = (db: Firestore, groupId: string) =>
  inGroup<Occurrence>(db, groupId, 'occurrences');

const toExpense = (bill: Template, amount: number, dueOn: string): ExpenseInput => ({
  total: amount,
  description: bill.name,
  note: '',
  category: bill.category,
  tags: [],
  occurredOn: dueOn,
  splitMethod: bill.splitMethod,
  splitInput: bill.splitInput,
  paid: { [bill.payerId]: amount },
});

/** Works for every amount if it works for one, because changing bills cannot use fixed amounts. */
const SAMPLE_AMOUNT = 100_000;

export async function saveTemplate(ctx: Ctx, payload: CommandPayload<'saveTemplate'>) {
  const { groupId, templateId, expectedVersion, ...fields } = payload;
  const access = await openGroup(ctx, groupId, 'A4');
  await requirePeople(ctx, groupId, [fields.splitInput, { [fields.payerId]: 1 }]);
  const id = templateId ?? ctx.opId;
  const reference = templates(ctx.db, groupId).doc(id);
  const current = templateId === null ? null : await load(ctx.tx, reference);
  if (current !== null) {
    if (current.state === 'ended') throw new CommandError('REVERSAL_IS_FINAL');
    if (current.version !== expectedVersion) throw new CommandError('VERSION_CONFLICT');
  }
  // Nothing was billed yet: a new start date counts. Otherwise past months are never billed twice.
  const untouched = current === null || current.generateFrom === current.startsOn;
  const generateFrom = untouched ? fields.startsOn : current.generateFrom;
  const bill: Template = {
    ...fields,
    state: current?.state ?? 'active',
    generateFrom,
    nextDueOn: nextDueDate({ ...fields, generateFrom }),
    version: (current?.version ?? 0) + 1,
    createdBy: current?.createdBy ?? ctx.uid,
    createdAt: current?.createdAt ?? ctx.now,
  };
  calculateExpense(
    toExpense(bill, bill.mode === 'fixed' ? (bill.amount ?? 0) : SAMPLE_AMOUNT, bill.startsOn),
  );
  ctx.tx.set(reference, bill);
  touch(ctx, access);
  audit(ctx, groupId, current === null ? 'bill.created' : 'bill.changed', id);
  ctx.after(async () => {
    await postDueBills(ctx.db, groupId, id, ctx.now);
  });
  return { templateId: id };
}

export async function setTemplateState(ctx: Ctx, payload: CommandPayload<'setTemplateState'>) {
  const access = await openGroup(ctx, payload.groupId, 'A4');
  const reference = templates(ctx.db, access.id).doc(payload.templateId);
  const bill = await load(ctx.tx, reference);
  if (bill.state === 'ended') throw new CommandError('REVERSAL_IS_FINAL');
  if (bill.state === payload.state) return {};
  // Months that passed during a pause are not billed afterwards.
  const today = toIsoDate(ctx.now);
  const resumed = payload.state === 'active' && bill.generateFrom < today;
  const generateFrom = resumed ? today : bill.generateFrom;
  ctx.tx.update(reference, {
    state: payload.state,
    generateFrom,
    nextDueOn: nextDueDate({ ...bill, generateFrom }),
    version: bill.version + 1,
  });
  touch(ctx, access);
  audit(ctx, access.id, `bill.${payload.state}`, payload.templateId);
  if (payload.state === 'active') {
    ctx.after(async () => {
      await postDueBills(ctx.db, access.id, payload.templateId, ctx.now);
    });
  }
  return {};
}

async function openOccurrence(ctx: Ctx, groupId: string, occurrenceId: string) {
  const reference = occurrences(ctx.db, groupId).doc(occurrenceId);
  const occurrence = await load(ctx.tx, reference);
  if (occurrence.state === 'posted' || occurrence.state === 'skipped') {
    throw new CommandError('REVERSAL_IS_FINAL', 'Someone already handled this bill.');
  }
  return { reference, occurrence };
}

export async function confirmOccurrence(ctx: Ctx, payload: CommandPayload<'confirmOccurrence'>) {
  const access = await openGroup(ctx, payload.groupId, 'A3');
  const { reference, occurrence } = await openOccurrence(ctx, access.id, payload.occurrenceId);
  const bill = await load(ctx.tx, templates(ctx.db, access.id).doc(occurrence.templateId));
  await requirePeople(ctx, access.id, [bill.splitInput, { [bill.payerId]: 1 }]);
  const ledger = await loadLedger(ctx, access.id);
  const recordId = payload.occurrenceId;
  writeExpense(ctx, access, ledger, toExpense(bill, payload.amount, occurrence.dueOn), {
    recordId,
    authorId: ctx.uid,
    templateId: occurrence.templateId,
  });
  ctx.tx.update(reference, { state: 'posted', recordId });
  audit(ctx, access.id, 'bill.confirmed', payload.occurrenceId);
  return { recordId };
}

export async function skipOccurrence(ctx: Ctx, payload: CommandPayload<'skipOccurrence'>) {
  const access = await openGroup(ctx, payload.groupId, 'A4');
  const { reference } = await openOccurrence(ctx, access.id, payload.occurrenceId);
  ctx.tx.update(reference, { state: 'skipped', reason: payload.reason });
  touch(ctx, access);
  audit(ctx, access.id, 'bill.skipped', payload.occurrenceId, payload.reason);
  return {};
}

/** Two years of months, plus one. A bill cannot start earlier. */
const MAX_CATCH_UP = 25;

/**
 * Posts every due date of a bill up to today. Each date is one transaction and has a fixed ID, so
 * it is safe to run this twice, or at the same time as someone else.
 */
export async function postDueBills(
  db: Firestore,
  groupId: string,
  templateId: string,
  now: number,
): Promise<void> {
  for (let i = 0; i < MAX_CATCH_UP; i += 1) {
    if (!(await postNextDate(db, groupId, templateId, now))) return;
  }
}

async function postNextDate(
  db: Firestore,
  groupId: string,
  templateId: string,
  now: number,
): Promise<boolean> {
  return db.runTransaction(async (tx) => {
    const reference = templates(db, groupId).doc(templateId);
    const [groupSnapshot, billSnapshot] = await Promise.all([
      tx.get(groupRef(db, groupId)),
      tx.get(reference),
    ]);
    const [group, bill] = [groupSnapshot.data(), billSnapshot.data()];
    if (group?.status !== 'active' || bill?.state !== 'active') return false;
    const dueOn = bill.nextDueOn;
    if (dueOn === null || dueOn > toIsoDate(now)) return false;

    const ctx: Ctx = {
      db,
      tx,
      now,
      uid: bill.createdBy,
      email: null,
      authTime: 0,
      displayName: '',
      opId: `${templateId}_${dueOn}`,
      after: () => undefined,
    };
    const people = [...Object.keys(bill.splitInput), bill.payerId];
    const members = await loadMembers(ctx, groupId, people);
    const occurrence = occurrences(db, groupId).doc(ctx.opId);
    const done = (await tx.get(occurrence)).exists;
    const ledger = await loadLedger(ctx, groupId);

    const complete = people.every((id) => members.get(id)?.status === 'active');
    const state = !complete ? 'needsReview' : bill.mode === 'fixed' ? 'posted' : 'pendingAmount';
    const access = { id: groupId, group, me: {} as Member };
    if (!done) {
      if (state === 'posted') {
        writeExpense(ctx, access, ledger, toExpense(bill, bill.amount ?? 0, dueOn), {
          recordId: ctx.opId,
          authorId: bill.createdBy,
          templateId,
        });
      } else {
        touch(ctx, access);
      }
      tx.create(occurrence, {
        templateId,
        name: bill.name,
        dueOn,
        state,
        recordId: state === 'posted' ? ctx.opId : null,
        reason: null,
        createdAt: now,
      });
    }
    const generateFrom = `${addMonths(dueOn.slice(0, 7), 1)}-01`;
    tx.update(reference, { generateFrom, nextDueOn: nextDueDate({ ...bill, generateFrom }) });
    return true;
  });
}
