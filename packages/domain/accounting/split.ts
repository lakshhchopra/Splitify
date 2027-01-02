import { allocate, compareKeys, sumAmounts, type Amounts } from './allocation';
import { invalid } from './errors';
import { MAX_PAISE, type Paise } from './money';

/** 100.00% in basis points. */
export const FULL_BASIS_POINTS = 10_000;
export const MAX_WEIGHT_TOTAL = 10_000;

export type Split =
  | { readonly method: 'equal'; readonly participants: readonly string[] }
  | { readonly method: 'exact'; readonly amounts: Amounts }
  | { readonly method: 'percentage'; readonly basisPoints: Amounts }
  | { readonly method: 'shares'; readonly weights: Amounts }
  /** Everyone pays an equal base, plus or minus a personal adjustment in paise. */
  | { readonly method: 'custom'; readonly adjustments: Amounts };

export function assertRecordAmount(total: Paise): void {
  if (!Number.isSafeInteger(total) || total < 1 || total > MAX_PAISE) {
    throw invalid('The amount must be between 1 paisa and ₹10 crore');
  }
}

function assertIntegers(values: Amounts, minimum: number, label: string): void {
  if (values.size === 0) throw invalid('At least one participant is required');
  for (const value of values.values()) {
    if (!Number.isSafeInteger(value) || value < minimum) {
      throw invalid(`${label} must be an integer of at least ${minimum}`);
    }
  }
}

const equalWeights = (keys: Iterable<string>): Map<string, number> =>
  new Map([...keys].map((key) => [key, 1]));

/** Works out each participant's share of `total`. Someone who was not there is simply left out. */
export function computeShares(total: Paise, split: Split): Map<string, Paise> {
  assertRecordAmount(total);

  switch (split.method) {
    case 'equal': {
      const weights = equalWeights(split.participants);
      if (weights.size !== split.participants.length) {
        throw invalid('A participant may appear only once');
      }
      if (weights.size === 0) throw invalid('At least one participant is required');
      return allocate(total, weights);
    }
    case 'exact': {
      assertIntegers(split.amounts, 0, 'An amount');
      if (sumAmounts(split.amounts) !== total)
        throw invalid('The amounts must add up to the total');
      return new Map([...split.amounts].sort(([a], [b]) => compareKeys(a, b)));
    }
    case 'percentage': {
      assertIntegers(split.basisPoints, 0, 'A percentage');
      if (sumAmounts(split.basisPoints) !== FULL_BASIS_POINTS) {
        throw invalid('The percentages must add up to 100');
      }
      return allocate(total, split.basisPoints);
    }
    case 'shares': {
      assertIntegers(split.weights, 1, 'A share');
      if (sumAmounts(split.weights) > MAX_WEIGHT_TOTAL) {
        throw invalid(`The shares may add up to at most ${MAX_WEIGHT_TOTAL}`);
      }
      return allocate(total, split.weights);
    }
    case 'custom': {
      assertIntegers(split.adjustments, -MAX_PAISE, 'An adjustment');
      const remainder = total - sumAmounts(split.adjustments);
      if (remainder < 0) throw invalid('The adjustments are larger than the total');
      const shares = allocate(remainder, equalWeights(split.adjustments.keys()));
      for (const [key, adjustment] of split.adjustments) {
        const share = (shares.get(key) ?? 0) + adjustment;
        if (share < 0) throw invalid('An adjustment makes a share negative');
        shares.set(key, share);
      }
      return shares;
    }
  }
}
