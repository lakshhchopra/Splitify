import { COMMANDS, earliestDate } from '../commands';
import { addDays, toIsoDate } from '../dates';

const today = toIsoDate(Date.now());
const expense = {
  groupId: 'g',
  total: 100,
  description: ' Dinner ',
  note: '',
  category: 'food',
  tags: ['Trip', 'trip'],
  occurredOn: today,
  splitMethod: 'equal',
  splitInput: { a: 1 },
  paid: { a: 100 },
};

test('cleans text and tags', () => {
  const parsed = COMMANDS.createExpense.parse(expense);
  expect(parsed.description).toBe('Dinner');
  expect(parsed.tags).toEqual(['trip']);
});

test('accepts bills from years ago, but not from the future', () => {
  const on = (occurredOn: string) =>
    COMMANDS.createExpense.safeParse({ ...expense, occurredOn }).success;
  expect(on(earliestDate())).toBe(true);
  expect(on(addDays(earliestDate(), -1))).toBe(false);
  expect(on(addDays(today, 1))).toBe(true);
  expect(on(addDays(today, 2))).toBe(false);
  expect(on('2026-02-30')).toBe(false);
});

test('refuses money that is not a whole number of paise, and unsafe keys', () => {
  for (const change of [{ total: 1.5 }, { total: 0 }, { total: 1e11 }, { paid: { 'a|b': 1 } }]) {
    expect(COMMANDS.createExpense.safeParse({ ...expense, ...change }).success).toBe(false);
  }
});

test('a bill with a changing amount cannot have fixed shares', () => {
  const bill = {
    groupId: 'g',
    name: 'Power',
    mode: 'variable',
    amount: null,
    category: 'utilities',
    payerId: 'a',
    splitMethod: 'equal',
    splitInput: { a: 1 },
    dayOfMonth: 5,
    startsOn: today,
    endsOn: null,
    templateId: null,
    expectedVersion: null,
  };
  const ok = (change: object) => COMMANDS.saveTemplate.safeParse({ ...bill, ...change }).success;
  expect(ok({})).toBe(true);
  expect(ok({ splitMethod: 'exact' })).toBe(false);
  expect(ok({ mode: 'fixed' })).toBe(false);
  expect(ok({ endsOn: addDays(today, -1) })).toBe(false);
});
