import type { Paise } from './accounting';
import { amountText } from './entry';
import { PAYMENT_METHODS, categoryName, type Snapshot } from './records';
import { activeSettlements, expenseViews, personName } from './views';

/** Quotes a cell. Text that a spreadsheet would run as a formula gets an apostrophe in front. */
function cell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replaceAll('"', '""')}"`;
}

const COLUMNS = [
  'Date',
  'Group',
  'Type',
  'Description',
  'Category',
  'Paid by',
  'Total',
  'My share',
];

/** Current expenses and payments of every group, for a spreadsheet. */
export function toCsv(snapshot: Snapshot): string {
  const rows: string[] = [];
  const add = (texts: readonly string[], total: Paise, mine: Paise) =>
    rows.push([...texts.map(cell), amountText(total), amountText(mine)].join(','));

  for (const group of snapshot.groups) {
    for (const { head, total, myShare, deleted } of expenseViews(snapshot, group.id)) {
      if (deleted) continue;
      const payers = Object.keys(head.paid).map((id) => personName(snapshot, id));
      const category = categoryName(head.category);
      add(
        [head.occurred_on, group.name, 'Expense', head.description, category, payers.join(', ')],
        total,
        myShare,
      );
    }
    const payments = snapshot.settlements.filter((s) => s.group_id === group.id);
    for (const payment of activeSettlements(payments)) {
      const [payer, payee] = [payment.payer_id, payment.payee_id].map((id) =>
        personName(snapshot, id),
      ) as [string, string];
      const description = `Payment to ${payee} (${PAYMENT_METHODS[payment.method]})`;
      add(
        [payment.occurred_on, group.name, 'Payment', description, '', payer],
        payment.amount_minor,
        0,
      );
    }
  }
  // The mark at the start lets Excel recognise UTF-8.
  return `\uFEFF${[COLUMNS.map(cell).join(','), ...rows].join('\r\n')}\r\n`;
}

/** Everything that this device knows, without the writes that were not sent. */
export function toJson(snapshot: Snapshot, exportedAt: string): string {
  const { outbox: _outbox, min_version_code: _version, ...data } = snapshot;
  return JSON.stringify(
    { exported_at: exportedAt, currency: 'INR', unit: 'paise', ...data },
    null,
    2,
  );
}
