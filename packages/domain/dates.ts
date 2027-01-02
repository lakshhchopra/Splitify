import { monthlyDueDate, type IsoDate } from './accounting';

const IST_OFFSET_MS = 5.5 * 3_600_000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** Old bills can be entered up to this many years later. */
export const MAX_YEARS_BACK = 10;

/** The calendar date in India, whatever time zone the device uses. */
export function toIsoDate(time: number | Date): IsoDate {
  return new Date(Number(time) + IST_OFFSET_MS).toISOString().slice(0, 10);
}

export function isIsoDate(text: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const time = Date.parse(`${text}T00:00:00Z`);
  return !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === text;
}

export function addDays(date: IsoDate, days: number): IsoDate {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

export const addYears = (date: IsoDate, years: number): IsoDate =>
  addDays(`${Number(date.slice(0, 4)) + years}-${date.slice(5, 7)}-01`, Number(date.slice(8)) - 1);

/** The month `offset` months away from `2027-01`. */
export function addMonths(month: string, offset: number): string {
  const [year, number] = month.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(year, number - 1 + offset, 1)).toISOString().slice(0, 7);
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

/** "Today", "Yesterday", a weekday of the last week, or the date. */
export function formatDay(date: IsoDate, today: IsoDate): string {
  if (date === today) return 'Today';
  if (date === addDays(today, -1)) return 'Yesterday';
  if (date === addDays(today, 1)) return 'Tomorrow';
  if (date < today && date > addDays(today, -7)) {
    return WEEKDAYS[new Date(`${date}T00:00:00Z`).getUTCDay()] as string;
  }
  const text = formatDate(date);
  return date.slice(0, 4) === today.slice(0, 4) ? text.slice(0, -5) : text;
}

/** The first due date on or after `from`. */
export function firstDueDate(dayOfMonth: number, from: IsoDate): IsoDate {
  const dueIn = (month: string) =>
    monthlyDueDate(Number(month.slice(0, 4)), Number(month.slice(5)), dayOfMonth);
  const due = dueIn(from.slice(0, 7));
  return due >= from ? due : dueIn(addMonths(from.slice(0, 7), 1));
}

/** The next due date of a monthly bill, or null when it has ended. */
export function nextDueDate(bill: {
  readonly dayOfMonth: number;
  readonly generateFrom: IsoDate;
  readonly endsOn: IsoDate | null;
}): IsoDate | null {
  const due = firstDueDate(bill.dayOfMonth, bill.generateFrom);
  return bill.endsOn !== null && due > bill.endsOn ? null : due;
}
