import {
  allocate,
  assertSettlementAllowed,
  attribute,
  buildRefund,
  computeNets,
  computeShares,
  formatPaise,
  MAX_PAISE,
  monthlyDueDate,
  PairBalances,
  parseInrToPaise,
  suggestSettlements,
  type Split,
} from '..';

const amounts = (values: Record<string, number>) => new Map(Object.entries(values));

test.each([
  ['', 'EMPTY'],
  [' ₹ ', 'EMPTY'],
  ['-5', 'INVALID_FORMAT'],
  ['+5', 'INVALID_FORMAT'],
  ['1e3', 'INVALID_FORMAT'],
  ['1.2.3', 'INVALID_FORMAT'],
  ['.5', 'INVALID_FORMAT'],
  ['5.', 'INVALID_FORMAT'],
  ['5.x', 'INVALID_FORMAT'],
  ['150,000', 'INVALID_FORMAT'],
  ['1,50,00', 'INVALID_FORMAT'],
  [',500', 'INVALID_FORMAT'],
  ['१००', 'INVALID_FORMAT'],
  ['1.005', 'TOO_MANY_DECIMALS'],
  ['0.00', 'ZERO'],
  ['10,00,00,000.01', 'TOO_LARGE'],
  ['99999999999999999999', 'TOO_LARGE'],
])('rejects the amount %p with %s', (text, error) => {
  expect(parseInrToPaise(text)).toEqual({ ok: false, error });
});

test('accepts the largest amount, leading zeros and one paisa', () => {
  expect(parseInrToPaise('10,00,00,000')).toEqual({ ok: true, paise: MAX_PAISE });
  expect(parseInrToPaise('0000000000012')).toEqual({ ok: true, paise: 1_200 });
  expect(parseInrToPaise('0.01')).toEqual({ ok: true, paise: 1 });
});

test('formats small, negative and invalid amounts', () => {
  expect(formatPaise(0)).toBe('0.00');
  expect(formatPaise(5)).toBe('0.05');
  expect(formatPaise(-12_345_678)).toBe('-1,23,456.78');
  expect(() => formatPaise(1.5)).toThrow(RangeError);
});

test.each<[string, number, Split]>([
  ['zero total', 0, { method: 'equal', participants: ['A'] }],
  ['fractional total', 1.5, { method: 'equal', participants: ['A'] }],
  ['total above the limit', MAX_PAISE + 1, { method: 'equal', participants: ['A'] }],
  ['no participants', 100, { method: 'equal', participants: [] }],
  ['no amounts', 100, { method: 'exact', amounts: new Map() }],
  ['duplicate participant', 100, { method: 'equal', participants: ['A', 'A'] }],
  ['negative exact amount', 100, { method: 'exact', amounts: amounts({ A: 101, B: -1 }) }],
  ['percentages below 100', 100, { method: 'percentage', basisPoints: amounts({ A: 9_999 }) }],
  ['zero share', 100, { method: 'shares', weights: amounts({ A: 1, B: 0 }) }],
  ['too many shares', 100, { method: 'shares', weights: amounts({ A: 10_001 }) }],
  ['adjustments above the total', 100, { method: 'custom', adjustments: amounts({ A: 101 }) }],
  ['negative final share', 100, { method: 'custom', adjustments: amounts({ A: -200, B: 0 }) }],
])('rejects a split with %s', (_name, total, split) => {
  expect(() => computeShares(total, split)).toThrow(
    expect.objectContaining({ code: 'VALIDATION' }),
  );
});

test('exact amounts keep a participant who owes nothing', () => {
  const split = { method: 'exact', amounts: amounts({ B: 0, A: 100 }) } as const;
  expect([...computeShares(100, split)]).toEqual([
    ['A', 100],
    ['B', 0],
  ]);
});

test('rejects impossible allocations, nets and positions', () => {
  expect(() => allocate(-1, amounts({ A: 1 }))).toThrow('total');
  expect(() => allocate(1, amounts({ A: -1 }))).toThrow('weight');
  expect(() => allocate(1, amounts({ A: 0 }))).toThrow('positive');
  expect(() => computeNets(amounts({ A: 2 }), amounts({ A: 1 }))).toThrow('same total');
  expect(() => attribute(amounts({ A: 1 }))).toThrow('zero');
  expect(() => suggestSettlements(amounts({ A: 1 }))).toThrow('zero');
});

test('rejects a payment to yourself, or to someone who owes you', () => {
  const balances = PairBalances.fromRows([
    { type: 'expense', sign: 1, paid: amounts({ A: 100 }), shares: amounts({ B: 100 }) },
  ]);
  expect(() => assertSettlementAllowed(balances, 'A', 'A', 1)).toThrow('different');
  expect(() => assertSettlementAllowed(balances, 'A', 'B', 1)).toThrow('0 paise');
});

test('rejects a refund above what is left', () => {
  const original = { paid: amounts({ A: 100 }), shares: amounts({ B: 100 }) };
  expect(() => buildRefund(original, 60, 41)).toThrow(
    expect.objectContaining({ code: 'OVER_REFUND' }),
  );
  expect(buildRefund(original, 60, 40).sign).toBe(-1);
});

test('a circle of debts needs no simplified payments, but the direct debts remain', () => {
  const owe = (debtor: string, creditor: string) =>
    ({
      type: 'expense',
      sign: 1,
      paid: amounts({ [creditor]: 100 }),
      shares: amounts({ [debtor]: 100 }),
    }) as const;
  const balances = PairBalances.fromRows([owe('A', 'B'), owe('B', 'C'), owe('C', 'A')]);
  expect(suggestSettlements(balances.positions())).toEqual([]);
  expect(balances.owes('A', 'B')).toBe(100);
});

test.each([
  [1999, 1, 1],
  [2027, 13, 1],
  [2027, 1, 32],
])('rejects the due date %p-%p-%p', (year, month, day) => {
  expect(() => monthlyDueDate(year, month, day)).toThrow(RangeError);
});
