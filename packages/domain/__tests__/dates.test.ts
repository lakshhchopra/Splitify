import {
  addDays,
  addMonths,
  addYears,
  firstDueDate,
  formatDate,
  formatDay,
  formatMonth,
  isIsoDate,
  nextDueDate,
  toIsoDate,
} from '../dates';

test('uses the date in India', () => {
  expect(toIsoDate(Date.parse('2026-12-31T18:29:59Z'))).toBe('2026-12-31');
  expect(toIsoDate(Date.parse('2026-12-31T18:30:00Z'))).toBe('2027-01-01');
  expect(addDays('2027-01-01', -1)).toBe('2026-12-31');
  expect(addMonths('2027-01', -1)).toBe('2026-12');
  expect(addYears('2027-01-05', -10)).toBe('2017-01-05');
  expect(addYears('2028-02-29', 1)).toBe('2029-03-01');
  expect(formatDate('2027-01-05')).toBe('5 Jan 2027');
  expect(formatMonth('2027-01')).toBe('Jan 2027');
});

test('accepts only real dates', () => {
  expect(isIsoDate('2028-02-29')).toBe(true);
  expect(isIsoDate('2027-02-29')).toBe(false);
  expect(isIsoDate('2027-13-01')).toBe(false);
  expect(isIsoDate('5 Jan')).toBe(false);
});

test('names recent days', () => {
  const today = '2027-01-02';
  expect(formatDay('2027-01-02', today)).toBe('Today');
  expect(formatDay('2027-01-01', today)).toBe('Yesterday');
  expect(formatDay('2027-01-03', today)).toBe('Tomorrow');
  expect(formatDay('2026-12-29', today)).toBe('Tuesday');
  expect(formatDay('2026-12-20', today)).toBe('20 Dec 2026');
  expect(formatDay('2027-02-20', today)).toBe('20 Feb');
});

test('finds the next due date, also in short months', () => {
  expect(firstDueDate(31, '2027-02-01')).toBe('2027-02-28');
  expect(firstDueDate(5, '2027-01-05')).toBe('2027-01-05');
  expect(firstDueDate(5, '2026-12-06')).toBe('2027-01-05');
  const bill = { dayOfMonth: 5, generateFrom: '2027-01-06', endsOn: '2027-02-04' };
  expect(nextDueDate(bill)).toBeNull();
  expect(nextDueDate({ ...bill, endsOn: '2027-02-05' })).toBe('2027-02-05');
});
