import { SNAPSHOT as BASE } from '../../__tests__/snapshot-fixture';
import { amountText, splitValueText } from '../entry';
import {
  categoryName,
  type Debt,
  type Expense,
  type Member,
  type Settlement,
  type Snapshot,
} from '../records';
import {
  activeMembers,
  activeSettlements,
  activityFeed,
  attentionItems,
  debtOutstanding,
  expenseViews,
  findExpense,
  groupBalances,
  isAffectedByEdit,
  monthlySpending,
  myState,
  peopleBalances,
  personName,
  toAmounts,
  toSplit,
} from '../views';

const dinner = BASE.expenses[0]!;
const payment = BASE.settlements[0]!;
const loan = BASE.debts[0]!;

const at = (hour: number) => `2027-01-01T${String(hour).padStart(2, '0')}:00:00Z`;
const reversal = (of: Expense, hour: number): Expense => ({
  ...of,
  id: `${of.id}-undone`,
  entry_kind: 'reversal',
  sign: of.sign === 1 ? -1 : 1,
  target_id: of.id,
  created_at: at(hour),
});
const refund: Expense = {
  ...dinner,
  id: 'refund',
  entry_kind: 'refund',
  sign: -1,
  target_id: dinner.id,
  total_minor: 20_000,
  paid: { ravi: 20_000 },
  shares: { me: 10_000, ravi: 10_000 },
  created_at: at(12),
};
const revision: Expense = {
  ...dinner,
  id: 'e2',
  entry_kind: 'revision',
  target_id: dinner.id,
  total_minor: 60_000,
  paid: { ravi: 60_000 },
  shares: { me: 30_000, ravi: 30_000 },
  created_at: at(13),
};
const withExpenses = (...expenses: Expense[]): Snapshot => ({ ...BASE, expenses });

test('a person who was not at the dinner has no balance and no share', () => {
  const balances = groupBalances(BASE, 'g1');
  expect(balances.owes('me', 'ravi')).toBe(45_000);
  expect(balances.position('meera')).toBe(0);
  expect(expenseViews({ ...BASE, me: 'meera' }, 'g1')[0]?.myShare).toBe(0);
  expect(expenseViews({ ...BASE, me: null }, 'g1')[0]?.myShare).toBe(0);
  expect(expenseViews(BASE, 'other')).toEqual([]);
});

test('an edit shows the new version, and keeps the old one in the history', () => {
  const edited = withExpenses(dinner, reversal(dinner, 13), revision);
  const view = findExpense(edited, 'e1')!;
  expect(view).toMatchObject({ deleted: false, total: 60_000, myShare: 30_000 });
  expect(view.head.id).toBe('e2');
  expect(view.history).toHaveLength(3);
  expect(groupBalances(edited, 'g1').owes('me', 'ravi')).toBe(25_000);
  expect(activityFeed(edited).filter(({ type }) => type === 'expense')).toHaveLength(2);
  expect(findExpense(edited, 'unknown')).toBeUndefined();
});

test('refunds, undone refunds and deletions change the cost', () => {
  expect(findExpense(withExpenses(dinner, refund), 'e1')).toMatchObject({
    total: 80_000,
    myShare: 40_000,
    refunds: [{ id: 'refund' }],
  });
  const undone = findExpense(withExpenses(dinner, refund, reversal(refund, 14)), 'e1');
  expect(undone).toMatchObject({ total: 100_000, refunds: [] });
  expect(findExpense(withExpenses(dinner, reversal(dinner, 14)), 'e1')).toMatchObject({
    deleted: true,
    total: 0,
    myShare: 0,
  });
});

test('expenses without a first version are skipped, and the newest date comes first', () => {
  const later = { ...dinner, id: 'x', root_id: 'x', occurred_on: '2027-01-02' };
  const sameDay = { ...dinner, id: 'y', root_id: 'y', created_at: at(20) };
  expect(
    expenseViews(withExpenses(dinner, sameDay, later), 'g1').map(({ rootId }) => rootId),
  ).toEqual(['x', 'y', 'e1']);
  expect(expenseViews(withExpenses(reversal(dinner, 1)), 'g1')).toEqual([]);
});

test('a payment is marked only when an earlier expense of both people changed after it', () => {
  const edited = withExpenses(dinner, reversal(dinner, 13), revision);
  expect(isAffectedByEdit(edited, payment)).toBe(true);
  expect(isAffectedByEdit(edited, { ...payment, created_at: at(15) })).toBe(false);
  expect(isAffectedByEdit(edited, { ...payment, payee_id: 'meera' })).toBe(false);
  const addedLater = { ...dinner, created_at: at(12) };
  expect(isAffectedByEdit(withExpenses(addedLater, reversal(addedLater, 13)), payment)).toBe(false);
});

test('an undone payment does not count', () => {
  const undo: Settlement = { ...payment, id: 'p2', sign: -1, reverses_id: 'p1' };
  expect(activeSettlements([payment, undo])).toEqual([]);
  const other = { ...payment, id: 'p3', created_at: at(18) };
  expect(activeSettlements([payment, other]).map(({ id }) => id)).toEqual(['p3', 'p1']);
  expect(groupBalances({ ...BASE, settlements: [payment, undo] }, 'g1').owes('me', 'ravi')).toBe(
    50_000,
  );
});

test('group and personal amounts stay separate, and the total combines them', () => {
  const repayment = { ...payment, id: 'r', group_id: null, debt_id: 'd1', amount_minor: 5_000 };
  const borrowed: Debt = { ...loan, id: 'd2', lender_id: 'ravi', borrower_id: 'me' };
  const cancelled: Debt = { ...loan, id: 'd3', cancelled: true };
  const snapshot = { ...BASE, repayments: [repayment], debts: [loan, borrowed, cancelled] };
  expect(snapshot.debts.map((debt) => debtOutstanding(snapshot, debt))).toEqual([
    15_000, 20_000, 0,
  ]);
  expect(peopleBalances(snapshot)).toEqual([
    {
      personId: 'ravi',
      inGroups: [{ groupId: 'g1', amount: -45_000 }],
      personal: -5_000,
      total: -50_000,
    },
    { personId: 'meera', inGroups: [], personal: 0, total: 0 },
  ]);
  expect(peopleBalances({ ...snapshot, me: null })).toHaveLength(3);
});

test('spending counts my own share and what was paid for me, but no loans', () => {
  const ticket: Debt = {
    ...loan,
    id: 'd4',
    lender_id: 'ravi',
    borrower_id: 'me',
    kind: 'on_behalf',
    category: 'travel',
    principal_minor: 70_000,
  };
  const snapshot = { ...BASE, debts: [loan, ticket, { ...ticket, id: 'd5', cancelled: true }] };
  expect([...monthlySpending(snapshot, '2027-01')]).toEqual([
    ['travel', 70_000],
    ['food', 50_000],
  ]);
  expect(monthlySpending(snapshot, '2026-12').size).toBe(0);
  expect(monthlySpending({ ...BASE, me: null }, '2027-01').size).toBe(0);
});

test('names, members and roles', () => {
  expect(['me', 'ravi', 'gone'].map((id) => personName(BASE, id))).toEqual([
    'You',
    'Ravi',
    'Former member',
  ]);
  expect(activeMembers(BASE, 'g1')).toEqual(['meera', 'ravi', 'me']);
  const as = (status: Member['status']) =>
    myState({ ...BASE, members: [{ ...BASE.members[0]!, status }] }, 'g1');
  expect([as('active'), as('pending_approval'), as('left'), myState(BASE, 'other')]).toEqual([
    'owner',
    'pending',
    'former',
    'non_member',
  ]);
  expect([categoryName('food'), categoryName('unknown')]).toEqual(['Food', 'Other']);
});

test('the activity lists everything except deleted comments and unfinished receipts', () => {
  const comment = {
    id: 'c1',
    group_id: 'g1',
    expense_root_id: 'e1',
    author_id: 'me',
    body: 'Thanks',
    created_at: at(19),
    deleted_at: null,
  };
  const receipt = {
    id: 'a1',
    group_id: 'g1',
    expense_root_id: 'e1',
    status: 'uploaded' as const,
    uploaded_by: 'me',
    created_at: at(18),
  };
  const feed = activityFeed({
    ...BASE,
    comments: [comment, { ...comment, id: 'c2', deleted_at: at(20) }],
    attachments: [receipt, { ...receipt, id: 'a2', status: 'pending' }],
  });
  expect(feed.map(({ key }) => key)).toEqual(['c1', 'a1', 'p1', 'e1', 'd1']);
});

test('only managers are asked to decide about people and bills', () => {
  const request: Member = { ...BASE.members[2]!, status: 'pending_approval' };
  const review = { ...BASE.occurrences[0]!, id: 'o2', state: 'needs_review' as const };
  const snapshot = {
    ...BASE,
    members: [...BASE.members.slice(0, 2), request],
    occurrences: [...BASE.occurrences, review],
  };
  expect(attentionItems(snapshot)).toMatchObject({
    joinRequests: [request],
    bills: [{ id: 'o1' }, { id: 'o2' }],
    rejected: [{ opId: 'x1' }],
    waiting: [],
  });
  const member = attentionItems({ ...snapshot, me: 'ravi' });
  expect([member.joinRequests.length, member.bills.length]).toEqual([0, 1]);
  const archived = { ...snapshot, groups: [{ ...BASE.groups[0]!, status: 'archived' as const }] };
  expect(attentionItems(archived)).toMatchObject({ joinRequests: [], bills: [] });
});

test('stored split values become a split and input texts again', () => {
  const values = toAmounts({ a: 1 });
  expect(toSplit('equal', values)).toEqual({ method: 'equal', participants: ['a'] });
  expect(toSplit('exact', values)).toEqual({ method: 'exact', amounts: values });
  expect(toSplit('percentage', values)).toEqual({ method: 'percentage', basisPoints: values });
  expect(toSplit('shares', values)).toEqual({ method: 'shares', weights: values });
  expect(toSplit('custom', values)).toEqual({ method: 'custom', adjustments: values });

  expect(splitValueText('equal', 1)).toBe('');
  expect(splitValueText('shares', 2)).toBe('2');
  expect(splitValueText('percentage', 3_333)).toBe('33.33');
  expect(splitValueText('custom', -5_000)).toBe('-50.00');
  expect(splitValueText('exact', 0)).toBe('');
  expect(amountText(5)).toBe('0.05');
});
