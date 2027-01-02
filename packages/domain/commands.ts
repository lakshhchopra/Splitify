import { z } from 'zod';

import { MAX_PAISE } from './accounting';
import { MAX_YEARS_BACK, addDays, addYears, isIsoDate, toIsoDate } from './dates';
import { CATEGORY_IDS, PAYMENT_METHOD_IDS, SPLIT_METHODS } from './model';

/** Every change that a person can make. The browser and the server use the same checks. */

const id = z.string().regex(/^[A-Za-z0-9_-]{1,128}$/);
/** Keys of maps must be plain IDs, because balances use `a|b` as a key. */
const values = z
  .record(id, z.number().int().min(-MAX_PAISE).max(MAX_PAISE))
  .refine((map) => Object.keys(map).length <= 50, 'Too many people');
const amount = z.number().int().min(1).max(MAX_PAISE);
const text = (min: number, max: number) => z.string().trim().min(min).max(max);
const reason = text(3, 300);

const date = z.string().refine(isIsoDate, 'Not a date');
const between = (earliest: () => string, latest: () => string) =>
  date.refine((value) => value >= earliest() && value <= latest(), 'The date is out of range');
const today = () => toIsoDate(Date.now());
export const earliestDate = () => addYears(today(), -MAX_YEARS_BACK);
/** Old bills are welcome, and tomorrow is allowed for people who are still awake. */
const expenseDate = between(earliestDate, () => addDays(today(), 1));
const paymentDate = between(earliestDate, today);

const expense = {
  total: amount,
  description: text(1, 200),
  note: z.string().trim().max(500),
  category: z.enum(CATEGORY_IDS),
  tags: z
    .array(
      z
        .string()
        .trim()
        .toLowerCase()
        .regex(/^[\p{L}\p{N}][\p{L}\p{N} _-]{0,29}$/u),
    )
    .max(5)
    .transform((tags) => [...new Set(tags)]),
  occurredOn: expenseDate,
  splitMethod: z.enum(SPLIT_METHODS),
  splitInput: values,
  paid: values,
};

const template = z
  .object({
    groupId: id,
    name: text(1, 60),
    mode: z.enum(['fixed', 'variable']),
    amount: amount.nullable(),
    category: z.enum(CATEGORY_IDS),
    payerId: id,
    splitMethod: z.enum(SPLIT_METHODS),
    splitInput: values,
    dayOfMonth: z.number().int().min(1).max(31),
    startsOn: between(
      () => addYears(today(), -2),
      () => addYears(today(), 2),
    ),
    endsOn: date.nullable(),
    templateId: id.nullable(),
    expectedVersion: z.number().int().nullable(),
  })
  .refine((bill) => bill.mode === 'variable' || bill.amount !== null, 'A fixed bill has an amount')
  .refine((bill) => bill.endsOn === null || bill.endsOn >= bill.startsOn, 'The end is too early')
  .refine(
    // The amount of a variable bill changes, so only splits without amounts can work.
    (bill) => bill.mode === 'fixed' || !['exact', 'custom'].includes(bill.splitMethod),
    'A bill with a changing amount cannot use fixed amounts per person',
  );

export const COMMANDS = {
  completeOnboarding: z.object({
    displayName: text(1, 60),
    isAdult: z.literal(true),
    consent: z.literal(true),
  }),
  updateProfile: z.object({ displayName: text(1, 60) }),
  deleteAccount: z.object({}),

  createGroup: z.object({ name: text(1, 80), description: z.string().trim().max(500) }),
  updateGroup: z.object({
    groupId: id,
    name: text(1, 80),
    description: z.string().trim().max(500),
    requireApproval: z.boolean(),
    simplify: z.boolean(),
    expectedVersion: z.number().int(),
  }),
  setGroupArchived: z.object({ groupId: id, archived: z.boolean() }),

  createInvitation: z.discriminatedUnion('kind', [
    z.object({
      kind: z.literal('link'),
      groupId: id,
      /** The browser makes the token and sends only this. */
      tokenHash: z.string().regex(/^[0-9a-f]{64}$/),
      days: z.number().int().min(1).max(14),
      maxUses: z.number().int().min(1).max(50),
    }),
    z.object({
      kind: z.literal('email'),
      groupId: id,
      email: z.email().trim().toLowerCase(),
      days: z.number().int().min(1).max(14),
    }),
  ]),
  revokeInvitation: z.object({ invitationId: id }),
  redeemInvitation: z.union([
    z.object({ token: z.string().regex(/^[A-Za-z0-9_-]{43}$/) }),
    z.object({ invitationId: id }),
  ]),
  decideJoin: z.object({ groupId: id, personId: id, accept: z.boolean() }),
  changeRole: z.object({ groupId: id, personId: id, role: z.enum(['admin', 'member']) }),
  transferOwnership: z.object({ groupId: id, personId: id, groupName: z.string() }),
  removeMember: z.object({ groupId: id, personId: id, reason }),
  leaveGroup: z.object({ groupId: id }),

  createExpense: z.object({ groupId: id, ...expense }),
  reviseExpense: z.object({ groupId: id, recordId: id, expectedHeadId: id, reason, ...expense }),
  deleteExpense: z.object({ groupId: id, recordId: id, expectedHeadId: id, reason }),
  refundExpense: z.object({ groupId: id, recordId: id, expectedHeadId: id, amount, reason }),
  undoRefund: z.object({ groupId: id, entryId: id, reason }),

  recordSettlement: z.object({
    groupId: id,
    payerId: id,
    payeeId: id,
    amount,
    method: z.enum(PAYMENT_METHOD_IDS),
    reference: z.string().trim().max(100),
    note: z.string().trim().max(500),
    occurredOn: paymentDate,
  }),
  deleteSettlement: z.object({ groupId: id, settlementId: id, reason }),

  createDebt: z.object({
    personId: id,
    /** Who owes: the person who records the debt, or the other one. */
    iOwe: z.boolean(),
    kind: z.enum(['loan', 'onBehalf']),
    amount,
    description: text(1, 200),
    category: z.enum(CATEGORY_IDS),
    occurredOn: expenseDate,
  }),
  recordRepayment: z.object({
    debtId: id,
    amount,
    method: z.enum(PAYMENT_METHOD_IDS),
    occurredOn: paymentDate,
  }),
  deleteRepayment: z.object({ debtId: id, entryId: id, reason }),
  cancelDebt: z.object({ debtId: id, reason }),

  saveTemplate: template,
  setTemplateState: z.object({
    groupId: id,
    templateId: id,
    state: z.enum(['active', 'paused', 'ended']),
  }),
  confirmOccurrence: z.object({ groupId: id, occurrenceId: id, amount }),
  skipOccurrence: z.object({ groupId: id, occurrenceId: id, reason }),

  addComment: z.object({ groupId: id, recordId: id, body: text(1, 1000) }),
  deleteComment: z.object({ groupId: id, commentId: id }),
  createAttachment: z.object({
    groupId: id,
    recordId: id,
    sizeBytes: z.number().int().min(1).max(5_000_000),
  }),
  deleteAttachment: z.object({ groupId: id, attachmentId: id, reason }),
} as const;

export type CommandName = keyof typeof COMMANDS;
export type CommandInput<K extends CommandName> = z.input<(typeof COMMANDS)[K]>;
export type CommandPayload<K extends CommandName> = z.output<(typeof COMMANDS)[K]>;

export const ERROR_MESSAGES = {
  VALIDATION: 'Please check what you entered.',
  NOT_FOUND: 'This does not exist any more.',
  NOT_MEMBER: 'You are not a member of this group.',
  ROLE_INSUFFICIENT: 'You are not allowed to do this.',
  GROUP_ARCHIVED: 'This group is archived. Unarchive it first.',
  VERSION_CONFLICT: 'Someone else changed this. Look at the latest version and try again.',
  IDEMPOTENCY_CONFLICT: 'This was already sent with other details.',
  OVER_SETTLEMENT: 'This is more than what is owed.',
  OVER_REFUND: 'This is more than what is left to refund.',
  REVERSAL_IS_FINAL: 'This was already deleted.',
  HAS_REFUND: 'Undo the refund first.',
  HAS_REPAYMENTS: 'Delete the repayments first.',
  QUOTA_EXCEEDED: 'The limit is reached.',
  RATE_LIMITED: 'Too many attempts. Please try again later.',
  OWNER_MUST_TRANSFER: 'Make someone else the owner first.',
  BALANCE_NOT_ZERO: 'Settle up first. Your balance in this group is not zero.',
  ACCOUNT_DELETE_BLOCKED: 'Your account cannot be deleted yet.',
  REAUTH_REQUIRED: 'Please sign in again to confirm this.',
  ONBOARDING_REQUIRED: 'Finish setting up your account first.',
  INVITATION_INVALID: 'This invitation is no longer valid.',
} as const;
export type ErrorCode = keyof typeof ERROR_MESSAGES;
