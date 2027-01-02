import { invalid } from './errors';
import type { Paise } from './money';

/** One integer amount per person. The key is the person's lowercase UUID text. */
export type Amounts = ReadonlyMap<string, Paise>;

/** Code-unit order: the same on every device, and equal to `COLLATE "C"` in PostgreSQL. */
export function compareKeys(a: string, b: string): number {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

export function sumAmounts(amounts: Amounts): Paise {
  let total = 0;
  for (const amount of amounts.values()) total += amount;
  return total;
}

/**
 * Largest-remainder allocation (specification 5.3). The parts always add up to `total`. Leftover
 * paise go to the largest remainders, and ties go to the lowest key, so the result does not depend
 * on input order. The result is in ascending key order.
 */
export function allocate(total: Paise, weights: Amounts): Map<string, Paise> {
  if (!Number.isSafeInteger(total) || total < 0) {
    throw invalid('The total must be a non-negative integer');
  }
  for (const weight of weights.values()) {
    if (!Number.isSafeInteger(weight) || weight < 0) {
      throw invalid('Every weight must be a non-negative integer');
    }
  }
  const weightTotal = sumAmounts(weights);
  if (weightTotal <= 0) throw invalid('At least one weight must be positive');

  const divisor = BigInt(weightTotal);
  const parts = [...weights]
    .sort(([a], [b]) => compareKeys(a, b))
    .map(([key, weight]) => {
      const product = BigInt(total) * BigInt(weight);
      return { key, amount: Number(product / divisor), remainder: product % divisor };
    });

  const leftover = total - parts.reduce((sum, part) => sum + part.amount, 0);
  // Array.prototype.sort is stable, so equal remainders keep the ascending key order.
  const byRemainder = [...parts].sort((a, b) =>
    a.remainder === b.remainder ? 0 : a.remainder > b.remainder ? -1 : 1,
  );
  for (const part of byRemainder.slice(0, leftover)) part.amount += 1;

  return new Map(parts.map(({ key, amount }) => [key, amount]));
}
