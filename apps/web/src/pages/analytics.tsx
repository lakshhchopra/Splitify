import { ChartColumn } from 'lucide-react';
import { useState } from 'react';

import { CATEGORIES, addMonths, formatMonth, type Category, type Debt } from '@domain';

import { rupees } from '../data/split';
import { useDebts, useGroups, useMe, watchRecordsBetween, type GroupView } from '../data/groups';
import { useToday } from '../data/hooks';
import { useLiveAll, type WithId } from '../data/live';
import { compactRupees } from '../data/suggest';
import { CategoryTile } from '../ui/category';
import { Page } from '../ui/page';
import { Empty, Item, Loading, Money, Section, Segments } from '../ui/parts';

const MONTHS = 6;

interface Spent {
  readonly id: string;
  readonly month: string;
  readonly category: Category;
  readonly amount: number;
  readonly title: string;
  readonly to: string;
}

const total = (rows: readonly Spent[]) => rows.reduce((sum, { amount }) => sum + amount, 0);

/** Six months of spending, and where the money of one month went. Payments are not spending. */
export function Spending({
  groups,
  debts,
}: {
  groups: readonly GroupView[];
  debts: readonly WithId<Debt>[];
}) {
  const { uid } = useMe();
  const today = useToday();
  const current = today.slice(0, 7);
  const months = Array.from({ length: MONTHS }, (_, i) => addMonths(current, i - MONTHS + 1));
  const lists = useLiveAll(
    groups.map(({ id }) =>
      watchRecordsBetween(id, `${months[0]}-01`, `${addMonths(current, 1)}-01`),
    ),
  );
  const [mode, setMode] = useState<'mine' | 'group'>('mine');
  const [month, setMonth] = useState(current);

  if (lists.some(({ data, error }) => data === undefined && !error)) return <Loading />;

  const rows: Spent[] = groups.flatMap((view, index) =>
    (lists[index]?.data ?? []).map((record) => ({
      id: `${view.id}/${record.id}`,
      month: record.occurredOn.slice(0, 7),
      category: record.category,
      amount: mode === 'mine' ? (record.netShares[uid] ?? 0) : record.total - record.refunded,
      title: record.description,
      to: `/groups/${view.id}/records/${record.id}`,
    })),
  );
  if (mode === 'mine') {
    // Something paid for me by one person is my spending too. A loan is not.
    for (const debt of debts) {
      if (debt.kind !== 'onBehalf' || debt.borrowerId !== uid || debt.status === 'cancelled')
        continue;
      rows.push({
        id: debt.id,
        month: debt.occurredOn.slice(0, 7),
        category: debt.category,
        amount: debt.principal,
        title: debt.description,
        to: `/debts/${debt.id}`,
      });
    }
  }

  const byMonth = months.map((key) => total(rows.filter((row) => row.month === key)));
  const most = Math.max(1, ...byMonth);
  const chosen = rows.filter((row) => row.month === month && row.amount > 0);
  const sum = total(chosen);
  const categories = [...new Set(chosen.map((row) => row.category))]
    .map(
      (category) => [category, total(chosen.filter((row) => row.category === category))] as const,
    )
    .sort(([, a], [, b]) => b - a);
  const largest = [...chosen].sort((a, b) => b.amount - a.amount).slice(0, 5);

  return (
    <div className="stack loose">
      <Segments
        label="What to count"
        options={[
          ['mine', 'My share'],
          ['group', 'Whole group'],
        ]}
        value={mode}
        onChange={setMode}
      />
      <div className="card pad stack">
        <div>
          <p className="small muted">{month === current ? 'This month' : formatMonth(month)}</p>
          <p className="display">
            <Money paise={sum} />
          </p>
        </div>
        <div className="months" role="radiogroup" aria-label="Spending by month">
          {months.map((key, index) => {
            const value = byMonth[index] ?? 0;
            return (
              <button
                key={key}
                type="button"
                role="radio"
                aria-checked={key === month}
                className="month"
                aria-label={`${formatMonth(key)}: ${rupees(value)}`}
                onClick={() => setMonth(key)}
              >
                <span className="month-track">
                  <span aria-hidden className="tiny">
                    {value > 0 ? compactRupees(value) : ''}
                  </span>
                  <span
                    className="month-bar"
                    style={{ height: `calc((100% - 24px) * ${value / most})` }}
                  />
                </span>
                <span aria-hidden>{formatMonth(key).slice(0, 3)}</span>
              </button>
            );
          })}
        </div>
      </div>

      {chosen.length === 0 ? (
        <Empty icon={ChartColumn} title="Nothing spent in this month" />
      ) : (
        <>
          <Section title="By category">
            <div className="card">
              {categories.map(([category, amount]) => (
                <div key={category} className="item">
                  <CategoryTile category={category} />
                  <span className="grow">
                    <span className="spread">
                      <span className="strong ellipsis">{CATEGORIES[category]}</span>
                      <Money paise={amount} />
                    </span>
                    <span className="meter" style={{ display: 'block' }}>
                      <i style={{ width: `${(amount / sum) * 100}%` }} />
                    </span>
                  </span>
                </div>
              ))}
            </div>
          </Section>
          <Section title="Largest">
            <div className="card">
              {largest.map((row) => (
                <Item
                  key={row.id}
                  start={<CategoryTile category={row.category} />}
                  title={row.title}
                  end={<Money paise={row.amount} />}
                  to={row.to}
                />
              ))}
            </div>
          </Section>
        </>
      )}
    </div>
  );
}

export function Analytics() {
  const groups = useGroups();
  const debts = useDebts();
  return (
    <Page title="Spending" back="/">
      {groups === null || debts === null ? <Loading /> : <Spending groups={groups} debts={debts} />}
    </Page>
  );
}
