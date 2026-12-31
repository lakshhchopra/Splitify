/** Calendar date as `YYYY-MM-DD`, in India Standard Time. */
export type IsoDate = string;

/** The due date of a monthly bill. Day 31 falls on the last day of a shorter month. */
export function monthlyDueDate(year: number, month: number, dayOfMonth: number): IsoDate {
  if (!Number.isInteger(year) || year < 2000 || year > 9999) throw new RangeError('Invalid year');
  if (!Number.isInteger(month) || month < 1 || month > 12) throw new RangeError('Invalid month');
  if (!Number.isInteger(dayOfMonth) || dayOfMonth < 1 || dayOfMonth > 31) {
    throw new RangeError('Invalid day of month');
  }
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const day = Math.min(dayOfMonth, lastDay);
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}
