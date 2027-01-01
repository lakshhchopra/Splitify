import { addDays, formatDate, formatMonth, hasDueBill, toIsoDate } from '../dates';
import type { Occurrence, Template } from '../records';

test('uses the date in India', () => {
  expect(toIsoDate(Date.parse('2026-12-31T18:29:59Z'))).toBe('2026-12-31');
  expect(toIsoDate(Date.parse('2026-12-31T18:30:00Z'))).toBe('2027-01-01');
  expect(addDays('2027-01-01', -1)).toBe('2026-12-31');
  expect(formatDate('2027-01-05')).toBe('5 Jan 2027');
  expect(formatMonth('2027-01')).toBe('Jan 2027');
});

describe('a due bill', () => {
  const template = {
    id: 't',
    state: 'active',
    day_of_month: 31,
    generate_from: '2026-11-15',
    ends_on: null,
  } as Template;
  const made = (...dates: string[]) =>
    dates.map((due_date) => ({ template_id: 't', due_date }) as Occurrence);

  test('is found until every due date has one', () => {
    expect(hasDueBill(template, [], '2026-11-29')).toBe(false);
    expect(hasDueBill(template, [], '2026-11-30')).toBe(true);
    expect(hasDueBill(template, made('2026-11-30'), '2027-01-30')).toBe(true);
    expect(hasDueBill(template, made('2026-11-30', '2026-12-31'), '2027-01-30')).toBe(false);
  });

  test('stops at the end date, and when paused', () => {
    expect(hasDueBill({ ...template, ends_on: '2026-11-29' }, [], '2027-01-30')).toBe(false);
    expect(hasDueBill({ ...template, state: 'paused' }, [], '2027-01-30')).toBe(false);
  });
});
