import { amountText } from './entry';
import { activeSettlements } from './expense';
import {
  CATEGORIES,
  PAYMENT_METHODS,
  type Debt,
  type ExpenseRecord,
  type Settlement,
} from './model';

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

export interface ExportGroup {
  readonly name: string;
  readonly expenses: readonly ExpenseRecord[];
  readonly settlements: readonly Settlement[];
  readonly nameOf: (personId: string) => string;
}

/** Current expenses, payments and personal debts, for a spreadsheet. */
export function toCsv(me: string, groups: readonly ExportGroup[], debts: readonly Debt[]): string {
  const rows: string[] = [];
  const add = (texts: readonly string[], total: number, mine: number) =>
    rows.push([...texts.map(cell), amountText(total), amountText(mine)].join(','));

  for (const { name, expenses, settlements, nameOf } of groups) {
    for (const row of expenses) {
      if (row.status === 'deleted') continue;
      const payers = Object.keys(row.paid).map(nameOf).join(', ');
      add(
        [row.occurredOn, name, 'Expense', row.description, CATEGORIES[row.category], payers],
        row.total - row.refunded,
        row.netShares[me] ?? 0,
      );
    }
    for (const row of activeSettlements(settlements)) {
      const text = `Payment to ${nameOf(row.payeeId)} (${PAYMENT_METHODS[row.method]})`;
      add([row.occurredOn, name, 'Payment', text, '', nameOf(row.payerId)], row.amount, 0);
    }
  }
  for (const debt of debts) {
    if (debt.status === 'cancelled') continue;
    add(
      [
        debt.occurredOn,
        'Personal',
        'Debt',
        debt.description,
        debt.kind === 'loan' ? '' : CATEGORIES[debt.category],
        debt.names[debt.lenderId] ?? '',
      ],
      debt.principal,
      debt.kind === 'onBehalf' && debt.borrowerId === me ? debt.principal : 0,
    );
  }
  // The mark at the start lets Excel recognise UTF-8.
  return `\uFEFF${[COLUMNS.map(cell).join(','), ...rows].join('\r\n')}\r\n`;
}
