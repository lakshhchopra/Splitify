import { z } from 'zod';

/** The rows that the server sends, checked when they arrive. Field names match the database. */

const amounts = z.record(z.string(), z.number());
const sign = z.union([z.literal(1), z.literal(-1)]);

export const CATEGORIES = {
  food: 'Food',
  groceries: 'Groceries',
  rent: 'Rent',
  utilities: 'Utilities',
  transport: 'Transport',
  travel: 'Travel',
  entertainment: 'Entertainment',
  household: 'Household',
  health: 'Health',
  shopping: 'Shopping',
  education: 'Education',
  other: 'Other',
} as const;
export type Category = keyof typeof CATEGORIES;
export const categoryName = (category: string): string =>
  category in CATEGORIES ? CATEGORIES[category as Category] : CATEGORIES.other;

export const SPLIT_METHODS = ['equal', 'exact', 'percentage', 'shares', 'custom'] as const;
const splitMethod = z.enum(SPLIT_METHODS);
export type SplitMethod = z.infer<typeof splitMethod>;

export const PAYMENT_METHODS = {
  upi: 'UPI',
  cash: 'Cash',
  bank: 'Bank transfer',
  other: 'Other',
} as const;
export type PaymentMethod = keyof typeof PAYMENT_METHODS;

const groupSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  require_approval: z.boolean(),
  status: z.enum(['active', 'archived']),
  change_seq: z.number(),
  version: z.number(),
});

const memberSchema = z.object({
  group_id: z.string(),
  person_id: z.string(),
  role: z.enum(['owner', 'admin', 'member']),
  status: z.enum(['active', 'pending_approval', 'left', 'removed']),
  joined_at: z.string(),
  version: z.number(),
});

const expenseSchema = z.object({
  id: z.string(),
  group_id: z.string(),
  root_id: z.string(),
  entry_kind: z.enum(['expense', 'revision', 'reversal', 'refund']),
  sign,
  target_id: z.string().nullable(),
  total_minor: z.number(),
  description: z.string(),
  note: z.string(),
  category: z.string(),
  tags: z.array(z.string()),
  occurred_on: z.string(),
  split_method: splitMethod,
  split_values: amounts,
  reason: z.string().nullable(),
  author_id: z.string(),
  created_by: z.string(),
  created_at: z.string(),
  paid: amounts,
  shares: amounts,
});

const settlementSchema = z.object({
  id: z.string(),
  group_id: z.string().nullable(),
  debt_id: z.string().nullable(),
  payer_id: z.string(),
  payee_id: z.string(),
  amount_minor: z.number(),
  method: z.enum(['cash', 'upi', 'bank', 'other']),
  reference: z.string(),
  note: z.string(),
  occurred_on: z.string(),
  sign,
  reverses_id: z.string().nullable(),
  reason: z.string().nullable(),
  created_by: z.string(),
  created_at: z.string(),
});

const commentSchema = z.object({
  id: z.string(),
  group_id: z.string(),
  expense_root_id: z.string(),
  author_id: z.string(),
  body: z.string(),
  created_at: z.string(),
  deleted_at: z.string().nullable(),
});

const attachmentSchema = z.object({
  id: z.string(),
  group_id: z.string(),
  expense_root_id: z.string(),
  status: z.enum(['pending', 'uploaded', 'deleted']),
  uploaded_by: z.string(),
  created_at: z.string(),
});

const templateSchema = z.object({
  id: z.string(),
  group_id: z.string(),
  name: z.string(),
  mode: z.enum(['fixed', 'variable']),
  amount_minor: z.number().nullable(),
  payer_id: z.string(),
  category: z.string(),
  split_method: splitMethod,
  split_values: amounts,
  day_of_month: z.number(),
  starts_on: z.string(),
  ends_on: z.string().nullable(),
  generate_from: z.string(),
  state: z.enum(['active', 'paused', 'ended']),
  version: z.number(),
});

const occurrenceSchema = z.object({
  id: z.string(),
  template_id: z.string(),
  group_id: z.string(),
  due_date: z.string(),
  state: z.enum(['pending_amount', 'needs_review', 'posted', 'skipped']),
});

const debtSchema = z.object({
  id: z.string(),
  lender_id: z.string(),
  borrower_id: z.string(),
  principal_minor: z.number(),
  kind: z.enum(['loan', 'on_behalf']),
  description: z.string(),
  category: z.string(),
  occurred_on: z.string(),
  created_by: z.string(),
  created_at: z.string(),
  cancelled: z.boolean(),
});

export const overviewSchema = z.object({
  /** Null until the person has accepted the privacy notice. */
  me: z.string().nullable(),
  min_version_code: z.number(),
  groups: z.array(z.object({ id: z.string(), change_seq: z.number() })),
  people: z.array(z.object({ id: z.string(), name: z.string() })),
  invitations: z.array(
    z.object({ id: z.string(), group_name: z.string(), status: z.enum(['invited', 'waiting']) }),
  ),
  sent_invitations: z.array(
    z.object({
      id: z.string(),
      group_id: z.string(),
      expires_at: z.string(),
      max_uses: z.number(),
      uses: z.number(),
    }),
  ),
  debts: z.array(debtSchema),
  repayments: z.array(settlementSchema),
  statements: z.array(
    z.object({
      id: z.string(),
      group_name: z.string(),
      created_at: z.string(),
      balances: z.array(z.object({ person_id: z.string(), name: z.string(), owed: z.number() })),
    }),
  ),
});

export const groupChangesSchema = z.object({
  group: groupSchema,
  members: z.array(memberSchema),
  expenses: z.array(expenseSchema),
  settlements: z.array(settlementSchema),
  comments: z.array(commentSchema),
  attachments: z.array(attachmentSchema),
  templates: z.array(templateSchema),
  occurrences: z.array(occurrenceSchema),
});

export type Group = z.infer<typeof groupSchema>;
export type Member = z.infer<typeof memberSchema>;
export type Expense = z.infer<typeof expenseSchema>;
export type Settlement = z.infer<typeof settlementSchema>;
export type Comment = z.infer<typeof commentSchema>;
export type Attachment = z.infer<typeof attachmentSchema>;
export type Template = z.infer<typeof templateSchema>;
export type Occurrence = z.infer<typeof occurrenceSchema>;
export type Debt = z.infer<typeof debtSchema>;
export type Overview = z.infer<typeof overviewSchema>;
export type GroupChanges = z.infer<typeof groupChangesSchema>;

/** A write made on this device that the server has not confirmed yet, or has refused. */
export interface OutboxItem {
  readonly opId: string;
  readonly type: string;
  readonly groupId: string | null;
  readonly payload: Readonly<Record<string, unknown>>;
  readonly state: 'pending' | 'acked' | 'rejected';
  readonly errorCode: string | null;
  readonly errorDetail: string | null;
  readonly createdAt: number;
}

/** Everything that this device knows. */
export interface Snapshot extends Omit<Overview, 'groups'> {
  readonly groups: readonly Group[];
  readonly members: readonly Member[];
  readonly expenses: readonly Expense[];
  readonly settlements: readonly Settlement[];
  readonly comments: readonly Comment[];
  readonly attachments: readonly Attachment[];
  readonly templates: readonly Template[];
  readonly occurrences: readonly Occurrence[];
  readonly outbox: readonly OutboxItem[];
}
