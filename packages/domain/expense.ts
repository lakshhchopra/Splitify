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

  /** All direct debts, largest first. */
  transfers(): Transfer[] {
    return [...this.pairs]
      .map(([key, amount]) => {
        const [low, high] = key.split('|') as [string, string];
        return amount > 0
          ? { from: low, to: high, amount }
          : { from: high, to: low, amount: -amount };
      })
      .sort((a, b) => b.amount - a.amount || compareKeys(a.from, b.from));
  }

  people(): Set<string> {
    return new Set([...this.pairs.keys()].flatMap((key) => key.split('|')));
  }

  toValues(): Values {
    return toValues(this.pairs);
  }
}

/** Rejects a payment larger than what the payer owes the payee now. */
export function assertSettlement(
  ledger: Ledger,
  payer: string,
  payee: string,
  amount: number,
): void {
  if (payer === payee) throw invalid('The payer and the payee must be different people');
  assertRecordAmount(amount);
  const owed = Math.max(0, ledger.owes(payer, payee));
  if (amount > owed) {
    throw new AccountingError('OVER_SETTLEMENT', `The amount owed is ${owed} paise`);
  }
}

/** Payments that were not deleted. */
export function activeSettlements<T extends Settlement & { readonly id?: string }>(
  settlements: readonly T[],
): T[] {
  const reversed = new Set(settlements.map((row) => row.reversesId));
  return settlements.filter((row) => row.sign === 1 && !(row.id && reversed.has(row.id)));
}
