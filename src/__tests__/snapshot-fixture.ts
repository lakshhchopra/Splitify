import type { Expense, Member, Settlement, Snapshot } from '@/domain/records';

export const ME = 'me';
export const ROOMMATE = 'ravi';
const THIRD = 'meera';
const AT = '2027-01-01T10:00:00Z';

const member = (person_id: string, role: Member['role']): Member => ({
  group_id: 'g1',
  person_id,
  role,
  status: 'active',
  joined_at: AT,
  version: 1,
});

/** Ravi paid for a dinner that Meera did not attend. */
const dinner: Expense = {
  id: 'e1',
  group_id: 'g1',
  root_id: 'e1',
  entry_kind: 'expense',
  sign: 1,
  target_id: null,
  total_minor: 100_000,
  description: 'Dinner',
  note: '',
  category: 'food',
  tags: ['weekend'],
  occurred_on: '2027-01-01',
  split_method: 'equal',
  split_values: { [ME]: 1, [ROOMMATE]: 1 },
  reason: null,
  author_id: ROOMMATE,
  created_by: ROOMMATE,
  created_at: AT,
  paid: { [ROOMMATE]: 100_000 },
  shares: { [ME]: 50_000, [ROOMMATE]: 50_000 },
};

const payment: Settlement = {
  id: 'p1',
  group_id: 'g1',
  debt_id: null,
  payer_id: ME,
  payee_id: ROOMMATE,
  amount_minor: 5_000,
  method: 'upi',
  reference: '',
  note: '',
  occurred_on: '2027-01-01',
  sign: 1,
  reverses_id: null,
  reason: null,
  created_by: ME,
  created_at: '2027-01-01T11:00:00Z',
};

export const SNAPSHOT: Snapshot = {
  me: ME,
  min_version_code: 1,
  groups: [
    {
      id: 'g1',
      name: 'Flat 302',
      description: '',
      require_approval: false,
      status: 'active',
      change_seq: 1,
      version: 1,
    },
  ],
  people: [
    { id: ME, name: 'Asha' },
    { id: ROOMMATE, name: 'Ravi' },
    { id: THIRD, name: 'Meera' },
  ],
  members: [member(ME, 'owner'), member(ROOMMATE, 'member'), member(THIRD, 'member')],
  expenses: [dinner],
  settlements: [payment],
  comments: [],
  attachments: [],
  templates: [
    {
      id: 't1',
      group_id: 'g1',
      name: 'Internet',
      mode: 'variable',
      amount_minor: null,
      payer_id: ME,
      category: 'utilities',
      split_method: 'equal',
      split_values: { [ME]: 1, [ROOMMATE]: 1, [THIRD]: 1 },
      day_of_month: 5,
      starts_on: '2027-01-01',
      ends_on: null,
      generate_from: '2027-01-01',
      state: 'active',
      version: 1,
    },
  ],
  occurrences: [
    {
      id: 'o1',
      template_id: 't1',
      group_id: 'g1',
      due_date: '2027-01-05',
      state: 'pending_amount',
    },
  ],
  invitations: [],
  sent_invitations: [],
  debts: [
    {
      id: 'd1',
      lender_id: ME,
      borrower_id: ROOMMATE,
      principal_minor: 20_000,
      kind: 'loan',
      description: 'Cash for the bus',
      category: 'other',
      occurred_on: '2027-01-01',
      created_by: ME,
      created_at: AT,
      cancelled: false,
    },
  ],
  repayments: [],
  statements: [],
  outbox: [
    {
      opId: 'x1',
      type: 'record_settlement',
      groupId: 'g1',
      payload: { amount: 500 },
      state: 'rejected',
      errorCode: 'OVER_SETTLEMENT',
      errorDetail: '100',
      createdAt: 1,
    },
  ],
};
