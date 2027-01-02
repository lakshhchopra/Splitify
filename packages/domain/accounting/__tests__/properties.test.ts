import * as fc from 'fast-check';

import {
  allocate,
  attribute,
  computeNets,
  computeShares,
  formatPaise,
  MAX_PAISE,
  parseInrToPaise,
  suggestSettlements,
  sumAmounts,
  type Transfer,
} from '..';
import { Ledger, bypass, calculateExpense, calculateRefund, settle, subtract } from '../../expense';

const PEOPLE = ['a', 'b', 'c', 'd', 'e', 'f'];
const sum = (values: Iterable<number>) => [...values].reduce((total, value) => total + value, 0);

const paise = fc.integer({ min: 1, max: MAX_PAISE });
const people = fc.uniqueArray(fc.constantFrom(...PEOPLE), { minLength: 1 });
const weights = fc
  .uniqueArray(fc.tuple(fc.uuid(), fc.integer({ min: 0, max: MAX_PAISE })), {
    minLength: 1,
    maxLength: 50,
    selector: ([key]) => key,
  })
  .filter((entries) => entries.some(([, weight]) => weight > 0));

const expense = fc.tuple(paise, people, people).map(([total, payers, participants]) =>
  calculateExpense({
    total,
    splitMethod: 'equal',
    splitInput: Object.fromEntries(participants.map((person) => [person, 1])),
    paid: Object.fromEntries(
      [...computeShares(total, { method: 'equal', participants: payers })].filter(([, v]) => v > 0),
    ),
  }),
);
const toMap = (values: Record<string, number>) => new Map(Object.entries(values));

beforeAll(() => fc.configureGlobal({ numRuns: 1_000 }));

test('allocation is exact, fair and independent of input order', async () => {
  await fc.assert(
    fc.property(fc.integer({ min: 0, max: MAX_PAISE }), weights, (total, entries) => {
      const parts = allocate(total, new Map(entries));
      const weightTotal = sum(entries.map(([, weight]) => weight));
      expect(sumAmounts(parts)).toBe(total);
      for (const [key, weight] of entries) {
        const floor = Number((BigInt(total) * BigInt(weight)) / BigInt(weightTotal));
        expect([floor, floor + 1]).toContain(parts.get(key));
      }
      expect([...allocate(total, new Map([...entries].reverse()))]).toEqual([...parts]);
    }),
  );
});

test('attribution pays each creditor exactly and never exceeds a debt', async () => {
  await fc.assert(
    fc.property(expense, ({ paid, shares }) => {
      const nets = computeNets(toMap(paid), toMap(shares));
      const transfers = attribute(nets);
      for (const [person, net] of nets) {
        const received = sum(transfers.filter((t) => t.to === person).map((t) => t.amount));
        const given = sum(transfers.filter((t) => t.from === person).map((t) => t.amount));
        expect(received - given).toBe(net);
        expect(Math.min(received, given)).toBe(0);
      }
      expect(transfers.every(({ amount }) => amount > 0)).toBe(true);
    }),
  );
});

test('positions add up to zero, and reversing every row restores zero', async () => {
  await fc.assert(
    fc.property(fc.array(expense, { maxLength: 12 }), (rows) => {
      const ledger = new Ledger();
      for (const row of rows) ledger.apply(row.transfers, 1);
      expect(sumAmounts(ledger.positions(PEOPLE))).toBe(0);
      for (const a of PEOPLE) {
        for (const b of PEOPLE) expect(ledger.owes(a, b) + ledger.owes(b, a)).toBe(0);
      }
      expect(new Ledger(ledger.toValues()).transfers()).toEqual(ledger.transfers());
      for (const row of rows) ledger.apply(row.transfers, -1);
      expect(ledger.toValues()).toEqual({});
    }),
  );
});

test('any series of refunds stays within each part, and a full refund clears every pair', async () => {
  const parts = fc.array(fc.double({ min: 0.01, max: 1, noNaN: true }), { maxLength: 4 });
  await fc.assert(
    fc.property(expense, parts, (head, fractions) => {
      const total = sum(Object.values(head.paid));
      const refunds: ReturnType<typeof calculateRefund>[] = [];
      const ledger = new Ledger();
      ledger.apply(head.transfers, 1);
      let left = total;
      for (const fraction of [...fractions, 1]) {
        if (left === 0) break;
        const refund = calculateRefund(head, refunds, Math.max(1, Math.floor(left * fraction)));
        refunds.push(refund);
        ledger.apply(refund.transfers, -1);
        left -= sum(Object.values(refund.paid));
        for (const key of ['paid', 'shares'] as const) {
          const rest = Object.values(
            subtract(
              head[key],
              refunds.map((row) => row[key]),
            ),
          );
          expect(Math.min(...rest)).toBeGreaterThanOrEqual(0);
          expect(sum(rest)).toBe(left);
        }
      }
      expect(left).toBe(0);
      expect(ledger.toValues()).toEqual({});
    }),
  );
});

test('the suggested payments clear every position in fewer payments than people', async () => {
  await fc.assert(
    fc.property(fc.array(expense, { minLength: 1, maxLength: 12 }), (rows) => {
      const positions = (() => {
        const ledger = new Ledger();
        for (const row of rows) ledger.apply(row.transfers, 1);
        return ledger.positions(PEOPLE);
      })();
      const remaining = new Map(positions);
      const payments = suggestSettlements(positions);
      for (const { from, to, amount } of payments) {
        expect(amount).toBeGreaterThan(0);
        remaining.set(from, (remaining.get(from) ?? 0) + amount);
        remaining.set(to, (remaining.get(to) ?? 0) - amount);
      }
      expect([...remaining.values()].every((position) => position === 0)).toBe(true);
      expect(payments.length).toBeLessThanOrEqual(Math.max(0, positions.size - 1));
    }),
  );
});

test('paying every suggestion leaves no debt, and each payment can be taken back', async () => {
  await fc.assert(
    fc.property(fc.array(expense, { minLength: 1, maxLength: 12 }), (rows) => {
      const ledger = new Ledger();
      for (const row of rows) ledger.apply(row.transfers, 1);
      const before = new Ledger(ledger.toValues()).transfers();
      const cleared = suggestSettlements(ledger.positions(PEOPLE)).flatMap(
        ({ from, to, amount }) => {
          const payments: Transfer[][] = [];
          // One payment has a limit, so a very large debt is paid in parts.
          for (let left = amount; left > 0; left -= MAX_PAISE) {
            payments.push(settle(ledger, from, to, Math.min(left, MAX_PAISE), true));
          }
          return payments;
        },
      );
      expect(new Map(ledger.positions(PEOPLE))).toEqual(new Map(PEOPLE.map((id) => [id, 0])));
      // Payments along existing debts can leave circles. Taking everyone out removes them.
      const moved = PEOPLE.map((id) => bypass(ledger, id));
      expect(ledger.toValues()).toEqual({});
      for (const transfers of [...cleared, ...moved].reverse()) ledger.apply(transfers, 1);
      expect(ledger.transfers()).toEqual(before);
    }),
  );
});

test('formatted money can be typed back in', async () => {
  await fc.assert(
    fc.property(paise, (amount) => {
      expect(parseInrToPaise(formatPaise(amount))).toEqual({ ok: true, paise: amount });
    }),
  );
});
