import { monthlyDueDate, type IsoDate } from './accounting';
import type { Occurrence, Template } from './records';

const IST_OFFSET_MS = 5.5 * 3_600_000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** The calendar date in India, whatever time zone the phone uses. */
export function toIsoDate(time: number | Date): IsoDate {
  return new Date(Number(time) + IST_OFFSET_MS).toISOString().slice(0, 10);
}

export function addDays(date: IsoDate, days: number): IsoDate {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

/** For example "5 Jan 2027". */
export function formatDate(date: IsoDate): string {
  const [year, month, day] = date.split('-').map(Number) as [number, number, number];
  return `${day} ${MONTHS[month - 1]} ${year}`;
}

/** For example "Jan 2027", from `2027-01`. */
export function formatMonth(month: string): string {
  return formatDate(`${month}-01`).slice(2);
}

/** Whether the server should create a bill now. The server makes the real decision. */
export function hasDueBill(
  template: Template,
  occurrences: readonly Occurrence[],
  today: IsoDate,
): boolean {
  if (template.state !== 'active') return false;
  const existing = new Set(
    occurrences.filter((o) => o.template_id === template.id).map((o) => o.due_date),
  );
  let [year, month] = template.generate_from.split('-').map(Number) as [number, number];
  for (;;) {
    const due = monthlyDueDate(year, month, template.day_of_month);
    if (due > today || (template.ends_on !== null && due > template.ends_on)) return false;
    if (due >= template.generate_from && !existing.has(due)) return true;
    month += 1;
    if (month > 12) [year, month] = [year + 1, 1];
  }
}
