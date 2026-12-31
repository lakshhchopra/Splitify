import { allocate, compareKeys, sumAmounts, type Amounts } from './allocation';
import { AccountingError, invalid } from './errors';
import type { Paise } from './money';
import { assertRecordAmount } from './split';

/** `from` owes `to` the amount. */
export interface Transfer {
  readonly from: string;
  readonly to: string;
  readonly amount: Paise;
}

/** +1 for an expense, revision or settlement; -1 for a reversal or refund. */
export type Sign = 1 | -1;

export type LedgerRow =
  | {
      readonly type: 'expense';
      readonly sign: Sign;
      readonly paid: Amounts;
      readonly shares: Amounts;
    }
  | {
      readonly type: 'settlement';
      readonly sign: Sign;
      readonly payer: string;
      readonly payee: string;
      readonly amount: Paise;
    };

/** net = paid - share. Positive means the person is owed money. The nets add up to zero. */
export function computeNets(paid: Amounts, shares: Amounts): Map<string, Paise> {
  if (sumAmounts(paid) !== sumAmounts(shares)) {
    throw invalid('The payers and the shares must add up to the same total');
  }
  const keys = [...new Set([...paid.keys(), ...shares.keys()])].sort(compareKeys);
  return new Map(keys.map((key) => [key, (paid.get(key) ?? 0) - (shares.get(key) ?? 0)]));
}

/**
 * Direct attribution (specification 5.5): each debtor owes the people who paid, in proportion to
 * what each payer is still owed. Debtors are processed in ascending key order.
 */
export function attribute(nets: Amounts): Transfer[] {
  if (sumAmounts(nets) !== 0) throw invalid('The nets must add up to zero');

  const ordered = [...nets].sort(([a], [b]) => compareKeys(a, b));
  const claims = new Map(ordered.filter(([, net]) => net > 0));
  const transfers: Transfer[] = [];

  for (const [from, net] of ordered) {
    if (net >= 0) continue;
    for (const [to, amount] of allocate(-net, claims)) {
      if (amount === 0) continue;
      transfers.push({ from, to, amount });
      claims.set(to, (claims.get(to) ?? 0) - amount);
    }
  }
  return transfers;
}

/** Signed debts between pairs of people in one group. `owes(a, b)` is always `-owes(b, a)`. */
export class PairBalances {
  private readonly debts = new Map<string, Map<string, Paise>>();

  static fromRows(rows: Iterable<LedgerRow>): PairBalances {
    const balances = new PairBalances();
    for (const row of rows) balances.apply(row);
    return balances;
  }

  apply(row: LedgerRow): void {
    if (row.type === 'settlement') {
      this.add(row.payer, row.payee, -row.sign * row.amount);
      return;
    }
    for (const { from, to, amount } of attribute(computeNets(row.paid, row.shares))) {
      this.add(from, to, row.sign * amount);
    }
  }

  owes(debtor: string, creditor: string): Paise {
    return this.debts.get(debtor)?.get(creditor) ?? 0;
  }

  /** Positive means that others owe this person. */
  position(person: string): Paise {
    let owed = 0;
    for (const amount of this.debts.get(person)?.values() ?? []) owed += amount;
    return owed === 0 ? 0 : -owed;
  }

  positions(): Map<string, Paise> {
    const people = [...this.debts.keys()].sort(compareKeys);
    return new Map(people.map((person) => [person, this.position(person)]));
  }

  private add(debtor: string, creditor: string, amount: Paise): void {
    this.set(debtor, creditor, this.owes(debtor, creditor) + amount);
    this.set(creditor, debtor, this.owes(creditor, debtor) - amount);
  }

  private set(debtor: string, creditor: string, amount: Paise): void {
    const row = this.debts.get(debtor) ?? new Map<string, Paise>();
    row.set(creditor, amount);
    this.debts.set(debtor, row);
  }
}

/** Rejects a payment larger than what the payer currently owes the payee. */
export function assertSettlementAllowed(
  balances: PairBalances,
  payer: string,
  payee: string,
  amount: Paise,
): void {
  if (payer === payee) throw invalid('The payer and the payee must be different people');
  assertRecordAmount(amount);
  const owed = Math.max(0, balances.owes(payer, payee));
  if (amount > owed) {
    throw new AccountingError('OVER_SETTLEMENT', `The amount owed is ${owed} paise`);
  }
}

/** Builds the ledger row of a refund, spread over the original payers and shares. */
export function buildRefund(
  original: { readonly paid: Amounts; readonly shares: Amounts },
  alreadyRefunded: Paise,
  amount: Paise,
): Extract<LedgerRow, { type: 'expense' }> {
  assertRecordAmount(amount);
  if (amount > sumAmounts(original.paid) - alreadyRefunded) {
    throw new AccountingError('OVER_REFUND', 'The refund is larger than the remaining amount');
  }
  return {
    type: 'expense',
    sign: -1,
    paid: allocate(amount, original.paid),
    shares: allocate(amount, original.shares),
  };
}

/**
 * Optional "simplify" view: the fewest obvious payments that clear every position. The largest
 * debtor pays the largest creditor, repeatedly. These are suggestions and are never stored.
 */
export function suggestSettlements(positions: Amounts): Transfer[] {
  if (sumAmounts(positions) !== 0) throw invalid('The positions must add up to zero');

  const open = [...positions].map(([key, position]) => ({ key, position }));
  const suggestions: Transfer[] = [];
  for (;;) {
    open.sort((a, b) => b.position - a.position || compareKeys(a.key, b.key));
    const creditor = open[0];
    if (creditor === undefined || creditor.position === 0) return suggestions;
    const lowest = open[open.length - 1]?.position;
    const debtor = open.find(({ position }) => position === lowest);
    if (debtor === undefined) return suggestions;

    const amount = Math.min(creditor.position, -debtor.position);
    suggestions.push({ from: debtor.key, to: creditor.key, amount });
    creditor.position -= amount;
    debtor.position += amount;
  }
}
