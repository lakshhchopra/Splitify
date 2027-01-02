import { createHash } from 'node:crypto';

import { Timestamp, type Firestore } from 'firebase-admin/firestore';
import { z } from 'zod';

import {
  AccountingError,
  COMMANDS,
  type CommandName,
  type CommandPayload,
  type UserProfile,
} from '@domain';

import * as bills from './commands/bills';
import * as expenses from './commands/expenses';
import * as groups from './commands/groups';
import * as money from './commands/money';
import * as profile from './commands/profile';
import { CommandError, collection, type Actor, type Ctx } from './context';

type Handlers = {
  [K in CommandName]: (ctx: Ctx, payload: CommandPayload<K>) => Promise<object>;
};

const HANDLERS: Handlers = {
  completeOnboarding: profile.completeOnboarding,
  updateProfile: profile.updateProfile,
  deleteAccount: profile.deleteAccount,
  createGroup: groups.createGroup,
  updateGroup: groups.updateGroup,
  setGroupArchived: groups.setGroupArchived,
  createInvitation: groups.createInvitation,
  revokeInvitation: groups.revokeInvitation,
  redeemInvitation: groups.redeemInvitation,
  decideJoin: groups.decideJoin,
  changeRole: groups.changeRole,
  transferOwnership: groups.transferOwnership,
  removeMember: groups.removeMember,
  leaveGroup: groups.leaveGroup,
  createExpense: expenses.createExpense,
  reviseExpense: expenses.reviseExpense,
  deleteExpense: expenses.deleteExpense,
  refundExpense: expenses.refundExpense,
  undoRefund: expenses.undoRefund,
  recordSettlement: money.recordSettlement,
  deleteSettlement: money.deleteSettlement,
  createDebt: money.createDebt,
  recordRepayment: money.recordRepayment,
  deleteRepayment: money.deleteRepayment,
  cancelDebt: money.cancelDebt,
  saveTemplate: bills.saveTemplate,
  setTemplateState: bills.setTemplateState,
  confirmOccurrence: bills.confirmOccurrence,
  skipOccurrence: bills.skipOccurrence,
  addComment: expenses.addComment,
  deleteComment: expenses.deleteComment,
  createAttachment: expenses.createAttachment,
  deleteAttachment: expenses.deleteAttachment,
};

const requestSchema = z.object({
  opId: z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/),
  type: z.string().refine((type) => Object.hasOwn(COMMANDS, type)),
  payload: z.unknown(),
});

function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (result.success) return result.data;
  throw new CommandError('VALIDATION');
}

/** JSON with sorted keys, so that the same payload always has the same hash. */
function canonical(value: unknown): string {
  return JSON.stringify(value, (_key, inner: unknown) =>
    inner !== null && typeof inner === 'object' && !Array.isArray(inner)
      ? Object.fromEntries(Object.entries(inner).sort(([a], [b]) => (a < b ? -1 : 1)))
      : inner,
  );
}

const OP_LIFETIME_MS = 30 * 86_400_000;

interface Operation {
  hash: string;
  result: object;
  expireAt: Timestamp;
}

async function inTransaction<T>(
  db: Firestore,
  actor: Actor,
  opId: string,
  now: number,
  work: (ctx: Ctx, profile: UserProfile | undefined) => Promise<T>,
): Promise<T> {
  let afterwards: (() => Promise<void>)[] = [];
  const result = await db.runTransaction(async (tx) => {
    afterwards = []; // A transaction can run more than once.
    const user = (await tx.get(collection<UserProfile>(db, 'users').doc(actor.uid))).data();
    const after: Ctx['after'] = (task) => void afterwards.push(task);
    const ctx: Ctx = { ...actor, db, tx, now, opId, displayName: user?.displayName ?? '', after };
    return work(ctx, user);
  });
  for (const task of afterwards) await task();
  return result;
}

function toCommandError(error: unknown): unknown {
  return error instanceof AccountingError ? new CommandError(error.code) : error;
}

/** Runs one change: checks it, does it in one transaction, and remembers the result. */
export async function execute(
  db: Firestore,
  actor: Actor,
  request: unknown,
  now = Date.now(),
): Promise<object> {
  const { opId, type, payload: raw } = parse(requestSchema, request);
  const name = type as CommandName;
  const payload = parse(COMMANDS[name] as z.ZodType<object>, raw);
  const hash = createHash('sha256')
    .update(`${name}:${canonical(payload)}`)
    .digest('hex');
  try {
    return await inTransaction(db, actor, opId, now, async (ctx, user) => {
      if (user?.status === 'deleted' || (user === undefined && name !== 'completeOnboarding')) {
        throw new CommandError('ONBOARDING_REQUIRED');
      }
      const reference = collection<Operation>(db, `users/${actor.uid}/ops`).doc(opId);
      const done = (await ctx.tx.get(reference)).data();
      if (done !== undefined) {
        if (done.hash !== hash) throw new CommandError('IDEMPOTENCY_CONFLICT');
        return done.result;
      }
      const handler = HANDLERS[name] as (ctx: Ctx, payload: object) => Promise<object>;
      const result = await handler(ctx, payload);
      const expireAt = Timestamp.fromMillis(now + OP_LIFETIME_MS);
      ctx.tx.create(reference, { hash, result, expireAt });
      return result;
    });
  } catch (error) {
    throw toCommandError(error);
  }
}

const QUERIES = {
  previewInvitation: z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{43}$/) }),
  listMyInvitations: z.object({}),
} as const;

/** Answers that the security rules cannot give, because the person is not a member yet. */
export async function ask(
  db: Firestore,
  actor: Actor,
  request: unknown,
  now = Date.now(),
): Promise<object> {
  const { type, payload } = parse(
    z.object({ type: z.enum(['previewInvitation', 'listMyInvitations']), payload: z.unknown() }),
    request,
  );
  return inTransaction<object>(db, actor, '', now, async (ctx, user) => {
    if (user?.status !== 'active') throw new CommandError('ONBOARDING_REQUIRED');
    return type === 'previewInvitation'
      ? groups.previewInvitation(ctx, parse(QUERIES.previewInvitation, payload).token)
      : groups.listMyInvitations(ctx);
  });
}
