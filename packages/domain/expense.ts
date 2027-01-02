import {
  AccountingError,
  allocate,
  assertRecordAmount,
  attribute,
  compareKeys,
  computeNets,
  computeShares,
  invalid,
  sumAmounts,
  type Split,
  type Transfer,
} from './accounting';
import type { Settlement, SplitMethod, Values } from './model';

export const toAmounts = (values: Values): Map<string, number> => new Map(Object.entries(values));
export const toValues = (amounts: ReadonlyMap<string, number>): Values =>
  Object.fromEntries(amounts);

export function toSplit(method: SplitMethod, values: Values): Split {
  const amounts = toAmounts(values);
  switch (method) {
    case 'equal':
      return { method, participants: [...amounts.keys()] };
    case 'exact':
      return { method, amounts };
    case 'percentage':
      return { method, basisPoints: amounts };
    case 'shares':
      return { method, weights: amounts };
    case 'custom':
      return { method, adjustments: amounts };
  }
}

export interface Calculated {
  readonly paid: Values;
  readonly shares: Values;
  readonly transfers: Transfer[];
}

/** Everything that follows from the inputs of an expense. The server stores exactly this. */
export function calculateExpense(input: {
  readonly total: number;
  readonly splitMethod: SplitMethod;
  readonly splitInput: Values;
  readonly paid: Values;
}): Calculated {
  const shares = computeShares(input.total, toSplit(input.splitMethod, input.splitInput));
  const paid = toAmounts(input.paid);
  for (const amount of paid.values()) {
    if (!Number.isSafeInteger(amount) || amount < 1)
      throw invalid('Every payer must pay something');
  }
  if (sumAmounts(paid) !== input.total) throw invalid('The payers must add up to the total');
  return {
    paid: toValues(paid),
    shares: toValues(shares),
    transfers: attribute(computeNets(paid, shares)),
  };
}

export function subtract(from: Values, parts: readonly Values[]): Values {
  const result = { ...from };
  for (const part of parts) {
    for (const [key, amount] of Object.entries(part)) result[key] = (result[key] ?? 0) - amount;
  }
  return result;
}

/** Transfers that are left after earlier ones. A negative rest turns around. */
function remainingTransfers(head: readonly Transfer[], earlier: readonly Transfer[]): Transfer[] {
  const pairs = new Map<string, number>();
  const add = ({ from, to, amount }: Transfer, sign: 1 | -1) => {
    const [key, direction] = from < to ? [`${from}|${to}`, 1] : [`${to}|${from}`, -1];
    pairs.set(key, (pairs.get(key) ?? 0) + sign * direction * amount);
  };
  head.forEach((transfer) => add(transfer, 1));
  earlier.forEach((transfer) => add(transfer, -1));
  return [...pairs]
    .filter(([, amount]) => amount !== 0)
    .sort(([a], [b]) => compareKeys(a, b))
    .map(([key, amount]) => {
      const [low, high] = key.split('|') as [string, string];
      return amount > 0
        ? { from: low, to: high, amount }
        : { from: high, to: low, amount: -amount };
    });
}

/**
 * A refund is spread over what is left of the payers and shares, so nobody can get back more than
 * their part. Refunding everything that is left returns every pair exactly to zero.
 */
export function calculateRefund(
  head: Calculated,
  earlier: readonly Calculated[],
  amount: number,
): Calculated {
  assertRecordAmount(amount);
  const paid = toAmounts(
    subtract(
      head.paid,
      earlier.map((row) => row.paid),
    ),
  );
  const shares = toAmounts(
    subtract(
      head.shares,
      earlier.map((row) => row.shares),
    ),
  );
  const left = sumAmounts(paid);
  if (amount > left) {
    throw new AccountingError('OVER_REFUND', 'The refund is larger than what is left');
  }
  const refundPaid = allocate(amount, paid);
  const refundShares = allocate(amount, shares);
  return {
    paid: toValues(refundPaid),
    shares: toValues(refundShares),
    transfers:
      amount === left
        ? remainingTransfers(
            head.transfers,
            earlier.flatMap((row) => row.transfers),
          )
        : attribute(computeNets(refundPaid, refundShares)),
  };
}

/** What each pair owes. The same class is used for the stored balances and for the nightly check. */
export class Ledger {
  private readonly pairs: Map<string, number>;

  constructor(pairs: Values = {}) {
    this.pairs = toAmounts(pairs);
  }

  /** `from` owes `to` this much more. */
  add(from: string, to: string, amount: number): void {
    const [key, signed] = from < to ? [`${from}|${to}`, amount] : [`${to}|${from}`, -amount];
    const next = (this.pairs.get(key) ?? 0) + signed;
    if (next === 0) this.pairs.delete(key);
    else this.pairs.set(key, next);
  }

  apply(transfers: readonly Transfer[], sign: 1 | -1): void {
    for (const { from, to, amount } of transfers) this.add(from, to, sign * amount);
  }

  owes(debtor: string, creditor: string): number {
    if (debtor < creditor) return this.pairs.get(`${debtor}|${creditor}`) ?? 0;
    const amount = this.pairs.get(`${creditor}|${debtor}`) ?? 0;
    return amount === 0 ? 0 : -amount;
  }

  /** What this person owes each of the others. Negative: the other one owes them. */
  debtsOf(person: string): Map<string, number> {
    const debts = new Map<string, number>();
    for (const key of this.pairs.keys()) {
      const [low, high] = key.split('|') as [string, string];
      if (low === person) debts.set(high, this.owes(person, high));
      if (high === person) debts.set(low, this.owes(person, low));
    }
    return debts;
  }

  /** Positive: the others owe this person. */
  position(person: string): number {
    const owed = sumAmounts(this.debtsOf(person));
    return owed === 0 ? 0 : -owed;
  }

  positions(people: Iterable<string>): Map<string, number> {
    return new Map([...people].map((person) => [person, this.position(person)]));
  }

  /** All direct debts, largest first. The order never depends on how they came about. */
  transfers(): Transfer[] {
    return [...this.pairs]
      .map(([key, amount]) => {
        const [low, high] = key.split('|') as [string, string];
        return amount > 0
          ? { from: low, to: high, amount }
          : { from: high, to: low, amount: -amount };
      })
      .sort(
        (a, b) => b.amount - a.amount || compareKeys(a.from, b.from) || compareKeys(a.to, b.to),
      );
  }

  people(): Set<string> {
    return new Set([...this.pairs.keys()].flatMap((key) => key.split('|')));
  }

  toValues(): Values {
    return toValues(this.pairs);
  }
}

/** The debts that a change took away. Stored with the change, so that a replay needs no rules. */
function difference(before: Ledger, after: Ledger): Transfer[] {
  const rest = new Ledger(before.toValues());
  rest.apply(after.transfers(), -1);
  return rest.transfers();
}

/** A circle of debts, such as A to B to C to A, or null. */
function findCircle(ledger: Ledger): Transfer[] | null {
  const debts = new Map<string, Transfer[]>();
  for (const transfer of ledger.transfers()) {
    debts.set(transfer.from, [...(debts.get(transfer.from) ?? []), transfer]);
  }
  const finished = new Set<string>();
  const path: Transfer[] = [];
  const visit = (person: string): Transfer[] | null => {
    const start = path.findIndex(({ from }) => from === person);
    if (start >= 0) return path.slice(start);
    if (finished.has(person)) return null;
    for (const transfer of debts.get(person) ?? []) {
      path.push(transfer);
      const circle = visit(transfer.to);
      if (circle !== null) return circle;
      path.pop();
    }
    finished.add(person);
    return null;
  };
  for (const person of [...debts.keys()].sort(compareKeys)) {
    const circle = visit(person);
    if (circle !== null) return circle;
  }
  return null;
}

/** Circles change nobody's total, so they can go. */
function cancelCircles(ledger: Ledger): void {
  for (let circle = findCircle(ledger); circle !== null; circle = findCircle(ledger)) {
    const amount = Math.min(...circle.map((transfer) => transfer.amount));
    for (const { from, to } of circle) ledger.add(from, to, -amount);
  }
}

/**
 * The most that `payer` can pay `payee` now. In a group with simplified debts, someone who owes
 * money overall can also pay anyone who is owed money overall.
 */
export function payableAmount(
  ledger: Ledger,
  payer: string,
  payee: string,
  simplify: boolean,
): number {
  const overall = simplify ? Math.min(-ledger.position(payer), ledger.position(payee)) : 0;
  return Math.max(0, ledger.owes(payer, payee), overall);
}

/** Books a payment in the ledger, and returns the debts that it cleared. */
export function settle(
  ledger: Ledger,
  payer: string,
  payee: string,
  amount: number,
  simplify: boolean,
): Transfer[] {
  if (payer === payee) throw invalid('The payer and the payee must be different people');
  assertRecordAmount(amount);
  const limit = payableAmount(ledger, payer, payee, simplify);
  if (amount > limit) {
    throw new AccountingError('OVER_SETTLEMENT', `The amount owed is ${limit} paise`);
  }
  const before = new Ledger(ledger.toValues());
  const direct = amount <= ledger.owes(payer, payee);
  ledger.add(payer, payee, -amount);
  if (!direct) cancelCircles(ledger);
  return difference(before, ledger);
}

/**
 * Takes someone with a total of zero out of the ledger: whoever owed them now owes the people they
 * owed. Nobody's total changes. Returns the debts that changed.
 */
export function bypass(ledger: Ledger, person: string): Transfer[] {
  if (ledger.position(person) !== 0) throw invalid('The balance must be zero');
  const before = new Ledger(ledger.toValues());
  const debts = [...ledger.debtsOf(person)].sort(([a], [b]) => compareKeys(a, b));
  const creditors = debts.filter(([, amount]) => amount > 0);
  const debtors = debts.filter(([, amount]) => amount < 0);
  for (const [creditor] of creditors) {
    for (const [debtor] of debtors) {
      const amount = Math.min(ledger.owes(person, creditor), ledger.owes(debtor, person));
      if (amount <= 0) continue;
      ledger.add(person, creditor, -amount);
      ledger.add(debtor, person, -amount);
      ledger.add(debtor, creditor, amount);
    }
  }
  return difference(before, ledger);
}

/** Payments that were not deleted. */
export function activeSettlements<T extends Settlement & { readonly id?: string }>(
  settlements: readonly T[],
): T[] {
  const reversed = new Set(settlements.map((row) => row.reversesId));
  return settlements.filter(
    (row) => row.kind === 'payment' && row.sign === 1 && !(row.id && reversed.has(row.id)),
  );
}
