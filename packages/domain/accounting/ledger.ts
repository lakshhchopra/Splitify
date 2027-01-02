import { allocate, compareKeys, sumAmounts, type Amounts } from './allocation';
import { invalid } from './errors';
import type { Paise } from './money';

/** `from` owes `to` the amount. */
export interface Transfer {
  readonly from: string;
  readonly to: string;
  readonly amount: Paise;
}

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
