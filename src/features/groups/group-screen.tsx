import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { useMemo, useState } from 'react';

import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { Chips, TextField, Toggle } from '@/components/form';
import { Header, Row, Section } from '@/components/layout';
import { suggestSettlements } from '@/domain/accounting';
import { formatDate } from '@/domain/dates';
import { PAYMENT_METHODS, categoryName } from '@/domain/records';
import {
  activeMembers,
  activeSettlements,
  expenseViews,
  groupBalances,
  isAffectedByEdit,
  personName,
} from '@/domain/views';
import { BillList } from '@/features/bills/bill-list';
import { DataScreen } from '@/features/data/data-screen';
import { MissingScreen } from '@/features/data/missing-screen';
import { rupees } from '@/features/format';

import { useGroup } from './use-group';

const TABS = [
  { value: 'expenses', label: 'Expenses' },
  { value: 'balances', label: 'Balances' },
  { value: 'bills', label: 'Bills' },
] as const;
type Tab = (typeof TABS)[number]['value'];

const PAGE = 30;

export function GroupScreen() {
  const router = useRouter();
  const { tab: startTab } = useLocalSearchParams<{ tab?: Tab }>();
  const [tab, setTab] = useState<Tab>(startTab ?? 'expenses');
  const context = useGroup();
  if (context === null) return <MissingScreen />;
  const { group, snapshot, can } = context;
  const alone = activeMembers(snapshot, group.id).length === 1;

  return (
    <DataScreen>
      <Header title={group.name} />
      {group.status === 'archived' && (
        <AppText color="textMuted">This group is archived. You can read it, not change it.</AppText>
      )}
      {alone && can('A14') && (
        <AppText color="textMuted">You are alone here. Invite people in the settings.</AppText>
      )}
      {can('A3') && (
        <Button label="Add expense" onPress={() => router.push(`/group/${group.id}/expense`)} />
      )}
      <Button
        label="Members and settings"
        variant="secondary"
        onPress={() => router.push(`/group/${group.id}/settings`)}
      />
      <Chips label="Show" options={TABS} selected={[tab]} onPress={setTab} />
      {tab === 'expenses' && <Expenses />}
      {tab === 'balances' && <Balances />}
      {tab === 'bills' && <BillList />}
    </DataScreen>
  );
}

interface Item {
  readonly key: string;
  readonly date: string;
  readonly title: string;
  readonly subtitle: string;
  readonly value: string;
  readonly href: Href;
}

function Expenses() {
  const context = useGroup();
  const [search, setSearch] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const snapshot = context?.snapshot;
  const groupId = context?.group.id ?? '';

  const items = useMemo((): Item[] => {
    if (!snapshot) return [];
    const name = (id: string) => personName(snapshot, id);
    const expenses = expenseViews(snapshot, groupId)
      .filter((view) => !view.deleted)
      .map(({ rootId, head, total, myShare }) => ({
        key: rootId,
        date: head.occurred_on,
        title: head.description,
        subtitle: [
          formatDate(head.occurred_on),
          categoryName(head.category),
          `paid by ${Object.keys(head.paid).map(name).join(', ')}`,
          snapshot.me !== null && snapshot.me in head.shares
            ? `your share ${rupees(myShare)}`
            : 'you were not part of it',
        ].join(' · '),
        value: rupees(total),
        href: `/expense/${rootId}` as const,
      }));
    const payments = activeSettlements(
      snapshot.settlements.filter((s) => s.group_id === groupId),
    ).map((payment) => ({
      key: payment.id,
      date: payment.occurred_on,
      title: `${name(payment.payer_id)} paid ${name(payment.payee_id)}`,
      subtitle: [
        formatDate(payment.occurred_on),
        PAYMENT_METHODS[payment.method],
        ...(isAffectedByEdit(snapshot, payment) ? ['an expense changed after this payment'] : []),
      ].join(' · '),
      value: rupees(payment.amount_minor),
      href: `/payment/${payment.id}` as const,
    }));
    return [...expenses, ...payments].sort((a, b) => b.date.localeCompare(a.date));
  }, [snapshot, groupId]);

  const wanted = search.trim().toLowerCase();
  const found = items.filter(({ title, subtitle }) =>
    `${title} ${subtitle}`.toLowerCase().includes(wanted),
  );
  const waiting = snapshot?.outbox.filter(
    (item) => item.groupId === groupId && item.state !== 'acked',
  );

  return (
    <>
      {waiting !== undefined && waiting.length > 0 && (
        <Section>
          <Row title={`${waiting.length} not sent yet`} href="/unsent" />
        </Section>
      )}
      {items.length === 0 ? (
        <AppText color="textMuted">No expenses yet.</AppText>
      ) : (
        <TextField label="Search" value={search} onChangeText={setSearch} />
      )}
      {items.length > 0 && found.length === 0 && (
        <AppText color="textMuted">Nothing matches your search.</AppText>
      )}
      {found.length > 0 && (
        <Section>
          {found.slice(0, limit).map(({ key, date: _date, ...row }) => (
            <Row key={key} {...row} />
          ))}
        </Section>
      )}
      {found.length > limit && (
        <Button label="Show more" variant="secondary" onPress={() => setLimit(limit + PAGE)} />
      )}
    </>
  );
}

function Balances() {
  const router = useRouter();
  const context = useGroup();
  const [fewer, setFewer] = useState(false);
  if (context === null) return null;
  const { group, snapshot, me, can } = context;
  const balances = groupBalances(snapshot, group.id);
  const positions = balances.positions();
  const name = (id: string) => personName(snapshot, id);
  const people = [...new Set([...activeMembers(snapshot, group.id), ...positions.keys()])];
  const direct = people.flatMap((from) =>
    people
      .map((to) => ({ from, to, amount: balances.owes(from, to) }))
      .filter(({ amount }) => amount > 0),
  );
  const transfers = fewer ? suggestSettlements(positions) : direct;
  const involvesMe = direct.some(({ from, to }) => from === me || to === me);

  return (
    <>
      <Section title="Totals">
        {people.map((id) => {
          const position = positions.get(id) ?? 0;
          return (
            <Row
              key={id}
              title={name(id)}
              value={
                position === 0 ? 'Settled' : `${position > 0 ? 'Gets' : 'Owes'} ${rupees(position)}`
              }
              valueColor={position === 0 ? 'textMuted' : position > 0 ? 'positive' : 'danger'}
            />
          );
        })}
      </Section>
      <Section title={fewer ? 'Fewest payments' : 'Who owes whom'}>
        {transfers.length === 0 && <Row title="Nobody owes anything" />}
        {transfers.map(({ from, to, amount }) => (
          <Row
            key={`${from}/${to}`}
            title={`${name(from)} → ${name(to)}`}
            value={rupees(amount)}
            href={
              !fewer && can('A3') && (from === me || to === me)
                ? `/group/${group.id}/settle?person=${from === me ? to : from}`
                : undefined
            }
          />
        ))}
      </Section>
      <Toggle label="Suggest fewer payments" value={fewer} onChange={setFewer} />
      {fewer && (
        <AppText variant="caption" color="textMuted">
          This is only a suggestion and changes nothing. A payment can be recorded only between
          people who owe each other directly.
        </AppText>
      )}
      {involvesMe && can('A3') && (
        <Button label="Record a payment" onPress={() => router.push(`/group/${group.id}/settle`)} />
      )}
    </>
  );
}
