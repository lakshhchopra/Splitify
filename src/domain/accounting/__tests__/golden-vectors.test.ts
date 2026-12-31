import {
  AccountingError,
  allocate,
  assertSettlementAllowed,
  attribute,
  buildRefund,
  computeNets,
  computeShares,
  formatPaise,
  monthlyDueDate,
  PairBalances,
  parseInrToPaise,
  type LedgerRow,
} from '..';

/** Specification 5.12. The SQL implementation must give the same results. */
const amounts = (values: Record<string, number>) => new Map(Object.entries(values));
const plain = (map: ReadonlyMap<string, number>) => Object.fromEntries(map);
const equally = (total: number, ...participants: string[]) =>
  computeShares(total, { method: 'equal', participants });

const expense = (
  paid: Record<string, number>,
  shares: ReadonlyMap<string, number>,
  sign: 1 | -1 = 1,
): LedgerRow => ({ type: 'expense', sign, paid: amounts(paid), shares });

const errorCode = (action: () => unknown): string | undefined => {
  try {
    action();
  } catch (error) {
    if (error instanceof AccountingError) return error.code;
    throw error;
  }
  return undefined;
};

describe('allocation', () => {
  test('GV-01 equal split with one paisa left over', () => {
    expect(plain(equally(10_000, 'A', 'B', 'C'))).toEqual({ A: 3_334, B: 3_333, C: 3_333 });
  });

  test('GV-02 fewer paise than people', () => {
    expect(plain(equally(2, 'A', 'B', 'C'))).toEqual({ A: 1, B: 1, C: 0 });
  });

  test('GV-03 shares', () => {
    const weights = amounts({ A: 1, B: 2, C: 3 });
    expect(plain(computeShares(1_000, { method: 'shares', weights }))).toEqual({
      A: 167,
      B: 333,
      C: 500,
    });
  });

  test('GV-04 percentages', () => {
    const basisPoints = amounts({ A: 3_333, B: 3_333, C: 3_334 });
    expect(plain(computeShares(1_000, { method: 'percentage', basisPoints }))).toEqual({
      A: 333,
      B: 333,
      C: 334,
    });
  });

  test('GV-05 equal split with an adjustment', () => {
    const adjustments = amounts({ A: 200, B: 0, C: 0 });
    expect(plain(computeShares(1_000, { method: 'custom', adjustments }))).toEqual({
      A: 467,
      B: 267,
      C: 266,
    });
  });

  test('GV-06 one paisa among seven people', () => {
    const shares = equally(1, 'G', 'F', 'E', 'D', 'C', 'B', 'A');
    expect(plain(shares)).toEqual({ A: 1, B: 0, C: 0, D: 0, E: 0, F: 0, G: 0 });
  });

  test('GV-07 exact split one paisa short', () => {
    const split = { method: 'exact', amounts: amounts({ A: 500, B: 499 }) } as const;
    expect(errorCode(() => computeShares(1_000, split))).toBe('VALIDATION');
  });
});

describe('attribution', () => {
  test('GV-08 one creditor', () => {
    expect(attribute(amounts({ A: 50_000, B: -10_000, C: -40_000 }))).toEqual([
      { from: 'B', to: 'A', amount: 10_000 },
      { from: 'C', to: 'A', amount: 40_000 },
    ]);
  });

  test('GV-09 two payers outside the split', () => {
    const nets = computeNets(amounts({ P1: 50_000, P2: 40_000 }), equally(90_000, 'A', 'B', 'C'));
    expect(attribute(nets)).toEqual([
      { from: 'A', to: 'P1', amount: 16_667 },
      { from: 'A', to: 'P2', amount: 13_333 },
      { from: 'B', to: 'P1', amount: 16_667 },
      { from: 'B', to: 'P2', amount: 13_333 },
      { from: 'C', to: 'P1', amount: 16_666 },
      { from: 'C', to: 'P2', amount: 13_334 },
    ]);
  });
});

describe('settlements, refunds and revisions', () => {
  test('GV-10 overpayment is rejected and a reversal restores the debt', () => {
    const balances = PairBalances.fromRows([expense({ B: 10_000 }, amounts({ A: 10_000 }))]);
    expect(balances.owes('A', 'B')).toBe(10_000);
    expect(errorCode(() => assertSettlementAllowed(balances, 'A', 'B', 15_000))).toBe(
      'OVER_SETTLEMENT',
    );

    assertSettlementAllowed(balances, 'A', 'B', 10_000);
    const payment = { type: 'settlement', payer: 'A', payee: 'B', amount: 10_000 } as const;
    balances.apply({ ...payment, sign: 1 });
    expect(balances.owes('A', 'B')).toBe(0);
    balances.apply({ ...payment, sign: -1 });
    expect(balances.owes('A', 'B')).toBe(10_000);
  });

  test('GV-11 refund', () => {
    const original = { paid: amounts({ A: 100_000 }), shares: equally(100_000, 'A', 'B') };
    const balances = PairBalances.fromRows([{ type: 'expense', sign: 1, ...original }]);
    expect(plain(balances.positions())).toEqual({ A: 50_000, B: -50_000 });

    const refund = buildRefund(original, 0, 30_000);
    expect(plain(refund.paid)).toEqual({ A: 30_000 });
    expect(plain(refund.shares)).toEqual({ A: 15_000, B: 15_000 });
    balances.apply(refund);
    expect(plain(balances.positions())).toEqual({ A: 35_000, B: -35_000 });
    expect(balances.owes('B', 'A')).toBe(35_000);
  });

  test('GV-12 a revision leaves only the new version', () => {
    const balances = PairBalances.fromRows([
      expense({ A: 1_000 }, equally(1_000, 'A', 'B')),
      expense({ A: 1_000 }, equally(1_000, 'A', 'B'), -1),
      expense({ A: 1_200 }, equally(1_200, 'A', 'B')),
    ]);
    expect(plain(balances.positions())).toEqual({ A: 600, B: -600 });
  });
});

test('GV-13 due dates in short months', () => {
  expect(monthlyDueDate(2027, 2, 31)).toBe('2027-02-28');
  expect(monthlyDueDate(2028, 2, 29)).toBe('2028-02-29');
});

test('GV-15 money format', () => {
  expect(parseInrToPaise('1,50,000.5')).toEqual({ ok: true, paise: 15_000_050 });
  expect(parseInrToPaise('12.345')).toEqual({ ok: false, error: 'TOO_MANY_DECIMALS' });
  expect(parseInrToPaise('₹ 1500')).toEqual({ ok: true, paise: 150_000 });
  expect(formatPaise(150_000)).toBe('1,500.00');
  expect(formatPaise(15_000_000)).toBe('1,50,000.00');
});

test('a roommate who missed dinner pays nothing', () => {
  const balances = PairBalances.fromRows([expense({ A: 60_000 }, equally(60_000, 'A', 'B'))]);
  expect(balances.owes('B', 'A')).toBe(30_000);
  expect(balances.position('C')).toBe(0);
});

test('weights as large as amounts stay exact', () => {
  const claims = amounts({ A: 9_999_999_999, B: 1 });
  expect(plain(allocate(9_999_999_999, claims))).toEqual({ A: 9_999_999_998, B: 1 });
});
