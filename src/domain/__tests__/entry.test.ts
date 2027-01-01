import { amountText, parseAmount, parsePaid, parseSplit, previewShares } from '../entry';
import { toCsv, toJson } from '../export';
import type { Snapshot } from '../records';

const value = <T>(parsed: { ok: true; value: T } | { ok: false; message: string }): T => {
  if (!parsed.ok) throw new Error(parsed.message);
  return parsed.value;
};

test('reads amounts, and explains what is wrong', () => {
  expect(value(parseAmount('1,250.5'))).toBe(125_050);
  expect(parseAmount('')).toEqual({ ok: false, message: 'Enter an amount.' });
  expect(parseAmount('0').ok).toBe(false);
  expect(parseAmount('12.345').ok).toBe(false);
  expect(amountText(125_050)).toBe('1250.50');
});

test('only the two people who had dinner pay for it', () => {
  const values = value(parseSplit('equal', ['a', 'b'], {}));
  expect([...value(previewShares(90_001, 'equal', values))]).toEqual([
    ['a', 45_001],
    ['b', 45_000],
  ]);
});

test('reads every split method', () => {
  expect(value(parseSplit('exact', ['a', 'b'], { a: '10' }))).toEqual({ a: 1000, b: 0 });
  expect(value(parseSplit('percentage', ['a', 'b'], { a: '33.33', b: '66.67' }))).toEqual({
    a: 3333,
    b: 6667,
  });
  expect(value(parseSplit('shares', ['a', 'b'], { a: '1', b: '2' }))).toEqual({ a: 1, b: 2 });
  expect(value(parseSplit('custom', ['a', 'b', 'c'], { a: '-50', b: '+20.5' }))).toEqual({
    a: -5000,
    b: 2050,
    c: 0,
  });
});

test.each([
  ['equal', [], {}],
  ['exact', ['a'], { a: 'ten' }],
  ['percentage', ['a'], { a: '33.333' }],
  ['shares', ['a'], { a: '0' }],
  ['shares', ['a'], { a: '1.5' }],
  ['custom', ['a'], { a: '--5' }],
] as const)('refuses a %s split of %j with %j', (method, people, texts) => {
  expect(parseSplit(method, people, texts).ok).toBe(false);
});

test('says how much is missing from a split', () => {
  expect(previewShares(1000, 'exact', { a: 400 })).toMatchObject({
    message: '₹6.00 is not assigned yet.',
  });
  expect(previewShares(1000, 'exact', { a: 1500 })).toMatchObject({ message: '₹5.00 too much.' });
  expect(previewShares(1000, 'percentage', { a: 9000 })).toMatchObject({
    message: 'The percentages add up to 90, not 100.',
  });
  expect(previewShares(1000, 'custom', { a: 5000, b: 0 }).ok).toBe(false);
});

test('several payers must add up to the total', () => {
  expect(value(parsePaid(1000, { a: '4', b: '6', c: '' }))).toEqual({ a: 400, b: 600 });
  expect(parsePaid(1000, { a: '4' }).ok).toBe(false);
  expect(parsePaid(1000, { a: 'x' }).ok).toBe(false);
});

const SNAPSHOT: Snapshot = {
  me: 'me',
  min_version_code: 1,
  groups: [
    {
      id: 'g',
      name: 'Flat',
      description: '',
      require_approval: false,
      status: 'active',
      change_seq: 1,
      version: 1,
    },
  ],
  people: [
    { id: 'me', name: 'Asha' },
    { id: 'b', name: 'Ravi "R"' },
  ],
  members: [],
  expenses: [
    {
      id: 'e',
      group_id: 'g',
      root_id: 'e',
      entry_kind: 'expense',
      sign: 1,
      target_id: null,
      total_minor: 1000,
      description: '=HYPERLINK("x")',
      note: '',
      category: 'food',
      tags: [],
      occurred_on: '2027-01-01',
      split_method: 'equal',
      split_values: { me: 1, b: 1 },
      reason: null,
      author_id: 'b',
      created_by: 'b',
      created_at: '2027-01-01T10:00:00Z',
      paid: { b: 1000 },
      shares: { me: 500, b: 500 },
    },
  ],
  settlements: [
    {
      id: 's',
      group_id: 'g',
      debt_id: null,
      payer_id: 'me',
      payee_id: 'b',
      amount_minor: 500,
      method: 'upi',
      reference: '',
      note: '',
      occurred_on: '2027-01-02',
      sign: 1,
      reverses_id: null,
      reason: null,
      created_by: 'me',
      created_at: '2027-01-02T10:00:00Z',
    },
  ],
  comments: [],
  attachments: [],
  templates: [],
  occurrences: [],
  invitations: [],
  sent_invitations: [],
  debts: [],
  repayments: [],
  statements: [],
  outbox: [],
};

test('a spreadsheet never runs exported text as a formula', () => {
  const lines = toCsv(SNAPSHOT).split('\r\n');
  expect(lines[1]).toBe(
    `"2027-01-01","Flat","Expense","'=HYPERLINK(""x"")","Food","Ravi ""R""",10.00,5.00`,
  );
  expect(lines[2]).toBe(
    `"2027-01-02","Flat","Payment","Payment to Ravi ""R"" (UPI)","","You",5.00,0.00`,
  );
});

test('the full export leaves out what was not sent', () => {
  const data = JSON.parse(toJson(SNAPSHOT, 'now'));
  expect(data.expenses).toHaveLength(1);
  expect(data).not.toHaveProperty('outbox');
});
