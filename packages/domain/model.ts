import type { Transfer } from './accounting';

/** The documents in Firestore. Money is in paise, times are milliseconds set by the server. */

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
  gifts: 'Gifts',
  other: 'Other',
} as const;
export type Category = keyof typeof CATEGORIES;
export const CATEGORY_IDS = Object.keys(CATEGORIES) as [Category, ...Category[]];

export const SPLIT_METHODS = ['equal', 'exact', 'percentage', 'shares', 'custom'] as const;
export type SplitMethod = (typeof SPLIT_METHODS)[number];

export const PAYMENT_METHODS = {
  upi: 'UPI',
  cash: 'Cash',
  bank: 'Bank transfer',
  other: 'Other',
} as const;
export type PaymentMethod = keyof typeof PAYMENT_METHODS;
export const PAYMENT_METHOD_IDS = Object.keys(PAYMENT_METHODS) as [
  PaymentMethod,
  ...PaymentMethod[],
];

/** One number per person: an amount in paise, basis points or a weight. */
export type Values = Record<string, number>;

export type Role = 'owner' | 'admin' | 'member';
export type MemberStatus = 'active' | 'pending' | 'left' | 'removed';

export interface UserProfile {
  displayName: string;
  email: string;
  status: 'active' | 'deleted';
  consentVersion: number;
  consentAt: number;
  createdAt: number;
}

/** `users/{uid}/groups/{groupId}`: the list of my groups. */
export interface UserGroup {
  name: string;
  role: Role;
  status: MemberStatus;
}

export interface Group {
  name: string;
  description: string;
  requireApproval: boolean;
  simplify: boolean;
  status: 'active' | 'archived';
  ownerId: string;
  memberCount: number;
  version: number;
  /** Goes up with every change in the group, so that competing writes run one after the other. */
  seq: number;
  createdAt: number;
  updatedAt: number;
}

export interface Member {
  displayName: string;
  role: Role;
  status: MemberStatus;
  joinedAt: number;
  endedAt: number | null;
}

export interface ExpenseInput {
  total: number;
  description: string;
  note: string;
  category: Category;
  tags: string[];
  occurredOn: string;
  splitMethod: SplitMethod;
  splitInput: Values;
  paid: Values;
}

/** The current state of an expense, built from its ledger entries. */
export interface ExpenseRecord extends ExpenseInput {
  headId: string;
  status: 'active' | 'deleted';
  shares: Values;
  transfers: Transfer[];
  refunded: number;
  /** What everyone paid and consumed after refunds. */
  netPaid: Values;
  netShares: Values;
  authorId: string;
  createdAt: number;
  revisedAt: number | null;
  templateId: string | null;
}

export type EntryKind = 'expense' | 'revision' | 'reversal' | 'refund';

/** `entries`: never changed and never deleted. */
export interface Entry {
  recordId: string;
  kind: EntryKind;
  sign: 1 | -1;
  /** The entry that a reversal cancels, or that a revision replaces, or that a refund belongs to. */
  targetId: string | null;
  total: number;
  description: string;
  occurredOn: string;
  paid: Values;
  shares: Values;
  transfers: Transfer[];
  reason: string | null;
  createdBy: string;
  createdAt: number;
  seq: number;
}

/** `settlements`: never changed and never deleted. */
export interface Settlement {
  /** `netting` moves debts away from someone who leaves with a total of zero. */
  kind: 'payment' | 'netting';
  sign: 1 | -1;
  reversesId: string | null;
  payerId: string;
  payeeId: string;
  amount: number;
  /** The debts that this cleared. With simplified debts they can be between other people. */
  transfers: Transfer[];
  method: PaymentMethod;
  reference: string;
  note: string;
  occurredOn: string;
  reason: string | null;
  createdBy: string;
  createdAt: number;
  seq: number;
}

/** `state/balances`: `pairs['a|b']` is what a owes b, with a < b. */
export interface Balances {
  pairs: Values;
  seq: number;
}

export interface Comment {
  recordId: string;
  authorId: string;
  body: string;
  createdAt: number;
  deletedAt: number | null;
}

export interface Attachment {
  recordId: string;
  status: 'pending' | 'uploaded' | 'failed' | 'deleted';
  uploadedBy: string;
  sizeBytes: number;
  failure: string | null;
  createdAt: number;
}

export interface Template {
  name: string;
  mode: 'fixed' | 'variable';
  /** The amount of a fixed bill, or the usual amount of a variable one. */
  amount: number | null;
  category: Category;
  payerId: string;
  splitMethod: SplitMethod;
  splitInput: Values;
  dayOfMonth: number;
  startsOn: string;
  endsOn: string | null;
  state: 'active' | 'paused' | 'ended';
  /** Due dates before this day were already handled. */
  generateFrom: string;
  nextDueOn: string | null;
  version: number;
  createdBy: string;
  createdAt: number;
}

export interface Occurrence {
  templateId: string;
  name: string;
  dueOn: string;
  state: 'pendingAmount' | 'needsReview' | 'posted' | 'skipped';
  recordId: string | null;
  reason: string | null;
  createdAt: number;
}

export type DebtKind = 'loan' | 'onBehalf';

export interface Debt {
  parties: [string, string];
  /** Copied, because the two people may share no group later. */
  names: Record<string, string>;
  lenderId: string;
  borrowerId: string;
  principal: number;
  repaid: number;
  kind: DebtKind;
  description: string;
  category: Category;
  occurredOn: string;
  status: 'open' | 'settled' | 'cancelled';
  createdBy: string;
  createdAt: number;
  updatedAt: number;
}

export interface DebtEntry {
  parties: [string, string];
  kind: 'repayment' | 'reversal' | 'cancellation';
  sign: 1 | -1;
  reversesId: string | null;
  amount: number;
  method: PaymentMethod | null;
  occurredOn: string;
  reason: string | null;
  createdBy: string;
  createdAt: number;
}

export interface Invitation {
  groupId: string;
  kind: 'link' | 'email';
  tokenHash: string | null;
  emailHash: string | null;
  expiresAt: number;
  maxUses: number;
  uses: number;
  revokedAt: number | null;
  createdBy: string;
  createdAt: number;
}

export interface AuditEvent {
  actorId: string;
  action: string;
  targetId: string | null;
  reason: string | null;
  createdAt: number;
}

export interface FinalStatement {
  personId: string;
  groupId: string;
  groupName: string;
  createdAt: number;
  /** Positive: this person owes them. */
  lines: { name: string; amount: number }[];
}
