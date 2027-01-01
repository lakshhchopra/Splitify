import type { PGlite } from '@electric-sql/pglite';
import * as fc from 'fast-check';

import {
  allocate,
  attribute,
  compareKeys,
  computeNets,
  computeShares,
  type Split,
} from '../../src/domain/accounting';
import { createDatabase } from './database';

const CASES = 10_000;
const MAX = 10_000_000_000;

let db: PGlite;
beforeAll(async () => {
  db = await createDatabase();
});
afterAll(() => db.close());

const people = fc.uniqueArray(fc.uuid(), { minLength: 1, maxLength: 8 });
const total = fc.oneof(fc.integer({ min: 1, max: 200 }), fc.integer({ min: 1, max: MAX }));

/** Spreads a total over people with random weights, so that the parts always add up. */
const spread = (sum: number, keys: string[], seeds: number[]) =>
  allocate(sum, new Map(keys.map((key, index) => [key, seeds[index % seeds.length]! + 1])));

const splitCase = fc
  .record({
    total,
    keys: people,
    payers: people,
    seeds: fc.array(fc.nat(1_000), { minLength: 1, maxLength: 8 }),
    method: fc.constantFrom('equal', 'exact', 'percentage', 'shares', 'custom'),
  })
  .map(({ total: sum, keys, payers, seeds, method }) => {
    const at = (index: number) => seeds[index % seeds.length]!;
    const values =
      method === 'equal'
        ? new Map(keys.map((key) => [key, 1]))
        : method === 'exact'
          ? spread(sum, keys, seeds)
          : method === 'percentage'
            ? spread(10_000, keys, seeds)
            : new Map(
                keys.map((key, index) => [
                  key,
                  method === 'shares' ? at(index) + 1 : at(index) - 500,
                ]),
              );
    const paid = new Map([...spread(sum, payers, seeds)].filter(([, amount]) => amount > 0));
    return { total: sum, method, values, paid };
  });

function toSplit(method: string, values: Map<string, number>): Split {
  switch (method) {
    case 'equal':
      return { method, participants: [...values.keys()] };
    case 'exact':
      return { method, amounts: values };
    case 'percentage':
      return { method, basisPoints: values };
    case 'shares':
      return { method, weights: values };
    default:
      return { method: 'custom', adjustments: values };
  }
}

test(`SQL and TypeScript agree on ${CASES} random expenses`, async () => {
  const samples = await fc.sample(splitCase, { numRuns: CASES, seed: 20270101 });
  const cases = samples.flatMap((item) => {
    try {
      return [{ ...item, shares: computeShares(item.total, toSplit(item.method, item.values)) }];
    } catch {
      return []; // Invalid random adjustments. Rejection has its own test.
    }
  });
  expect(cases.length).toBeGreaterThan(CASES / 2);

  const input = cases.map(({ total: sum, method, values, paid }) => ({
    total: sum,
    method,
    values: Object.fromEntries(values),
    paid: Object.fromEntries(paid),
  }));
  const { rows } = await db.query<{ shares: Record<string, number>; transfers: string[] | null }>(
    `select shares, (select array_agg(debtor || '>' || creditor || '=' || amount
        order by debtor, creditor) from private.attribute(item -> 'paid', shares)) as transfers
     from jsonb_array_elements($1::jsonb) with ordinality as cases (item, position),
       private.compute_shares((item ->> 'total')::bigint, item ->> 'method', item -> 'values') as shares
     order by position`,
    [JSON.stringify(input)],
  );

  const key = (from: string, to: string) => `${from}${to}`;
  cases.forEach(({ shares, paid }, index) => {
    const transfers = attribute(computeNets(paid, shares))
      .sort((a, b) => compareKeys(key(a.from, a.to), key(b.from, b.to)))
      .map(({ from, to, amount }) => `${from}>${to}=${amount}`);
    expect(rows[index]!.shares).toEqual(Object.fromEntries(shares));
    expect(rows[index]!.transfers ?? []).toEqual(transfers);
  });
}, 60_000);

const A = '00000000-0000-4000-8000-00000000000a';
const B = '00000000-0000-4000-8000-00000000000b';
test.each([
  ['equal', {}],
  ['equal', { [A]: 2 }],
  ['exact', { [A]: 99 }],
  ['exact', { [A]: 101, [B]: -1 }],
  ['percentage', { [A]: 9_999 }],
  ['shares', { [A]: 0, [B]: 1 }],
  ['shares', { [A]: 10_001 }],
  ['custom', { [A]: 101 }],
  ['custom', { [A]: -200, [B]: 0 }],
  ['equal', { [A.toUpperCase()]: 1 }],
  ['shares', { [A]: 1.5 }],
  ['magic', { [A]: 1 }],
])('SQL rejects the %s split %j', async (method, values) => {
  const call = db.query('select private.compute_shares(100, $1, $2)', [
    method,
    JSON.stringify(values),
  ]);
  await expect(call).rejects.toThrow('VALIDATION');
});
