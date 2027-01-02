import {
  amountText,
  parseAmount,
  parsePaid,
  parseSplit,
  previewShares,
  splitValueText,
} from '../entry';
import { toCsv } from '../export';
import type { Debt, ExpenseRecord, Settlement } from '../model';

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

test('calculates inside an amount field', () => {
  expect(value(parseAmount('120 + 80'))).toBe(20_000);
  expect(value(parseAmount('100+50×2−10.5'))).toBe(18_950);
  expect(value(parseAmount('1,000÷3'))).toBe(33_333);
  expect(value(parseAmount('0.1+0.2'))).toBe(30);
  for (const bad of ['5+', '+', '5÷0', '5-5', '5-9', 'a+1', '999999999*999999999']) {
    expect(parseAmount(bad).ok).toBe(false);
  }
});

test('shows stored split values as text', () => {
  expect(splitValueText('equal', 1)).toBe('');
  expect(splitValueText('shares', 2)).toBe('2');
  expect(splitValueText('percentage', 3333)).toBe('33.33');
  expect(splitValueText('custom', -500)).toBe('-5.00');
  expect(splitValueText('exact', 0)).toBe('');
});

test('a spreadsheet never runs exported text as a formula, and skips deleted rows', () => {
  const expense = {
    status: 'active',
    description: '=HYPERLINK("x")',
    category: 'food',
    occurredOn: '2027-01-01',
    paid: { b: 1000 },
    total: 1000,
    refunded: 200,
    netShares: { me: 400, b: 400 },
  } as unknown as ExpenseRecord;
  const payment = {
    id: 's',
    kind: 'payment',
    sign: 1,
    reversesId: null,
    payerId: 'me',
    payeeId: 'b',
    amount: 500,
    method: 'upi',
    occurredOn: '2027-01-02',
  } as unknown as Settlement;
  const debt = {
    status: 'open',
    kind: 'onBehalf',
    lenderId: 'b',
    borrowerId: 'me',
    names: { b: 'Ravi' },
    description: 'Ticket',
    category: 'travel',
    occurredOn: '2027-01-03',
    principal: 700,
  } as unknown as Debt;
  const group = {
    name: 'Flat',
    expenses: [expense, { ...expense, status: 'deleted' } as ExpenseRecord],
    settlements: [
      payment,
      { ...payment, id: 't' } as Settlement,
      { ...payment, id: 'rev_t', sign: -1, reversesId: 't' } as Settlement,
    ],
    nameOf: (id: string) => (id === 'me' ? 'You' : 'Ravi "R"'),
  };
  const csv = toCsv('me', [group], [debt, { ...debt, status: 'cancelled' }]);
  expect(csv.split('\r\n').slice(1)).toEqual([
    `"2027-01-01","Flat","Expense","'=HYPERLINK(""x"")","Food","Ravi ""R""",8.00,4.00`,
    `"2027-01-02","Flat","Payment","Payment to Ravi ""R"" (UPI)","","You",5.00,0.00`,
    `"2027-01-03","Personal","Debt","Ticket","Travel","Ravi",7.00,7.00`,
    '',
  ]);
});
