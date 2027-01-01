import type { Href } from 'expo-router';
import { useMemo, useState } from 'react';

import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { Chips } from '@/components/form';
import { Row, Section } from '@/components/layout';
import type { Expense, Snapshot } from '@/domain/records';
import { activityFeed, personName, type Activity } from '@/domain/views';
import { useSnapshot } from '@/features/data/data-context';
import { DataScreen } from '@/features/data/data-screen';
import { formatTime, rupees } from '@/features/format';

const PAGE = 40;

const EXPENSE_VERBS: Record<Expense['entry_kind'], string> = {
  expense: 'added',
  revision: 'changed',
  reversal: 'deleted',
  refund: 'recorded a refund for',
};

function describe(
  snapshot: Snapshot,
  entry: Activity,
): { title: string; value?: string; href: Href } {
  const name = (id: string) => personName(snapshot, id);
  const expenseTitle = (rootId: string) =>
    snapshot.expenses.find((e) => e.id === rootId)?.description ?? 'an expense';
  switch (entry.type) {
    case 'expense': {
      const { row } = entry;
      const undoesRefund = row.entry_kind === 'reversal' && row.sign === 1;
      const verb = undoesRefund ? 'undid a refund for' : EXPENSE_VERBS[row.entry_kind];
      return {
        title: `${name(row.created_by)} ${verb} ${row.description}`,
        value: rupees(row.total_minor),
        href: `/expense/${row.root_id}`,
      };
    }
    case 'payment': {
      const { row } = entry;
      const payment = `${name(row.payer_id)} paid ${name(row.payee_id)}`;
      return {
        title: row.sign === 1 ? payment : `${name(row.created_by)} undid: ${payment}`,
        value: rupees(row.amount_minor),
        href: `/payment/${row.reverses_id ?? row.id}`,
      };
    }
    case 'comment':
      return {
        title: `${name(entry.row.author_id)} on ${expenseTitle(entry.row.expense_root_id)}: ${entry.row.body}`,
        href: `/expense/${entry.row.expense_root_id}`,
      };
    case 'receipt':
      return {
        title: `${name(entry.row.uploaded_by)} added a receipt to ${expenseTitle(entry.row.expense_root_id)}`,
        href: `/expense/${entry.row.expense_root_id}`,
      };
    case 'debt':
      return {
        title: `${name(entry.row.created_by)} added a personal debt: ${entry.row.description}`,
        value: rupees(entry.row.principal_minor),
        href: `/debt/${entry.row.id}`,
      };
  }
}

const groupOf = ({ row }: Activity) => ('group_id' in row ? row.group_id : null);

export function ActivityScreen() {
  const snapshot = useSnapshot();
  const [filter, setFilter] = useState('all');
  const [limit, setLimit] = useState(PAGE);
  const feed = useMemo(() => activityFeed(snapshot), [snapshot]);
  const shown = feed.filter(
    (entry) => filter === 'all' || (groupOf(entry) ?? 'personal') === filter,
  );
  const options = [
    { value: 'all', label: 'All' },
    ...snapshot.groups.map(({ id, name }) => ({ value: id, label: name })),
    { value: 'personal', label: 'Personal' },
  ];
  const groupName = (id: string | null) =>
    id === null ? 'Personal' : (snapshot.groups.find((g) => g.id === id)?.name ?? '');

  return (
    <DataScreen>
      <AppText variant="title">Activity</AppText>
      {feed.length > 0 && (
        <Chips label="Show" options={options} selected={[filter]} onPress={setFilter} />
      )}
      {shown.length === 0 ? (
        <AppText color="textMuted">Nothing has happened here yet.</AppText>
      ) : (
        <Section>
          {shown.slice(0, limit).map((entry) => (
            <Row
              key={entry.key}
              subtitle={`${groupName(groupOf(entry))} · ${formatTime(entry.at)}`}
              {...describe(snapshot, entry)}
            />
          ))}
        </Section>
      )}
      {shown.length > limit && (
        <Button label="Show more" variant="secondary" onPress={() => setLimit(limit + PAGE)} />
      )}
    </DataScreen>
  );
}
