import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { SegmentedButtons } from 'react-native-paper';

import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { TextField, Toggle } from '@/components/form';
import { Hero } from '@/components/hero';
import { Avatar, type IconName, type Tone } from '@/components/icon';
import { EmptyState, Notice, Row, Section } from '@/components/layout';
import { suggestSettlements } from '@/domain/accounting';
import { formatDate, formatMonth } from '@/domain/dates';
import { PAYMENT_METHODS, categoryName } from '@/domain/records';
import {
  activeMembers,
  activeSettlements,
  expenseViews,
  groupBalances,
  isAffectedByEdit,
  fullName,
  personName,
} from '@/domain/views';
import { BillList } from '@/features/bills/bill-list';
import { DataScreen } from '@/features/data/data-screen';
import { MissingScreen } from '@/features/data/missing-screen';
import { categoryIcon } from '@/features/category-icons';
import { rupees } from '@/features/format';
import { METHOD_ICONS } from '@/features/payments/payment-fields';
import { spacing } from '@/theme/tokens';

import { useGroup } from './use-group';

const TABS = [
  { value: 'expenses', label: 'Expenses', icon: 'receipt-text-outline' },
  { value: 'balances', label: 'Balances', icon: 'scale-balance' },
  { value: 'bills', label: 'Bills', icon: 'calendar-sync-outline' },
] as const;
type Tab = (typeof TABS)[number]['value'];

const PAGE = 30;

export function GroupScreen() {
  const { tab: startTab } = useLocalSearchParams<{ tab?: Tab }>();
  const [tab, setTab] = useState<Tab>(startTab ?? 'expenses');
  const context = useGroup();
  if (context === null) return <MissingScreen />;
  const { group, snapshot, me, can } = context;
  const members = activeMembers(snapshot, group.id);
  const position = groupBalances(snapshot, group.id).position(me);

  return (
    <DataScreen
      title={group.name}
      action={{
        label: 'Members and settings',
        icon: 'cog-outline',
        href: `/group/${group.id}/settings`,
      }}
      fab={
        can('A3') && tab === 'expenses'
          ? { label: 'Add expense', icon: 'plus', href: `/group/${group.id}/expense` }
          : undefined
      }
    >
      <Hero
        label={position === 0 ? 'Your balance' : position > 0 ? 'You are owed' : 'You owe'}
        value={position === 0 ? 'Settled' : rupees(position)}
      >
        <View style={styles.members}>
          {members.slice(0, MAX_AVATARS).map((id) => (
            <Avatar key={id} id={id} name={fullName(snapshot, id)} size={36} />
          ))}
          <AppText variant="caption" color="onPrimaryContainer">
            {members.length === 1 ? 'Only you' : `${members.length} members`}
          </AppText>
        </View>
      </Hero>
      {group.status === 'archived' && (
        <Notice icon="archive-outline">
          This group is archived. You can read it, not change it.
        </Notice>
      )}
      {members.length === 1 && can('A14') && (
        <Section>
          <Row
            icon="account-plus-outline"
            title="Invite your roommates"
            subtitle="You are the only one here"
            href={`/group/${group.id}/settings`}
          />
        </Section>
      )}
      <SegmentedButtons
        value={tab}
        onValueChange={(value) => setTab(value as Tab)}
        buttons={[...TABS]}
      />
      {tab === 'expenses' && <Expenses />}
      {tab === 'balances' && <Balances />}
      {tab === 'bills' && <BillList />}
    </DataScreen>
  );
}

const MAX_AVATARS = 5;
/** A shorter list is faster to read than to search, and small phones need the space. */
const SEARCH_FROM = 6;

const styles = StyleSheet.create({
  members: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
});

interface Item {
  readonly key: string;
  readonly icon: IconName;
  readonly tone?: Tone;
  readonly date: string;
  readonly title: string;
  readonly subtitle: string;
  /** Found by the search, but not shown. */
  readonly keywords: string;
  readonly value: string;
  readonly valueNote?: string;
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
        icon: categoryIcon(head.category),
        date: head.occurred_on,
        title: head.description,
        subtitle: [
          formatDate(head.occurred_on),
          `${Object.keys(head.paid).map(name).join(', ')} paid`,
        ].join(' · '),
        keywords: [categoryName(head.category), ...head.tags].join(' '),
        value: rupees(total),
        valueNote:
          snapshot.me !== null && snapshot.me in head.shares
            ? `Your share ${rupees(myShare)}`
            : 'Not involved',
        href: `/expense/${rootId}` as const,
      }));
    const payments = activeSettlements(
      snapshot.settlements.filter((s) => s.group_id === groupId),
    ).map((payment) => ({
      key: payment.id,
      icon: METHOD_ICONS[payment.method],
      tone: 'neutral' as const,
      keywords: 'payment',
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

  const wanted = items.length >= SEARCH_FROM ? search.trim().toLowerCase() : '';
  const found = items.filter(({ title, subtitle, keywords }) =>
    `${title} ${subtitle} ${keywords}`.toLowerCase().includes(wanted),
  );
  const months: [string, Item[]][] = [];
  for (const item of found.slice(0, limit)) {
    const month = item.date.slice(0, 7);
    const last = months[months.length - 1];
    if (last?.[0] === month) last[1].push(item);
    else months.push([month, [item]]);
  }
  const waiting = snapshot?.outbox.filter(
    (item) => item.groupId === groupId && item.state !== 'acked',
  );

  return (
    <>
      {waiting !== undefined && waiting.length > 0 && (
        <Section>
          <Row
            icon="cloud-upload-outline"
            tone="neutral"
            title={`${waiting.length} not sent yet`}
            href="/unsent"
          />
        </Section>
      )}
      {items.length === 0 ? (
        <EmptyState
          icon="receipt-text-outline"
          title="No expenses yet"
          message="Add the first one. Only the people you choose will pay for it."
        />
      ) : (
        items.length >= SEARCH_FROM && (
          <TextField label="Search" icon="magnify" value={search} onChangeText={setSearch} />
        )
      )}
      {items.length > 0 && found.length === 0 && (
        <AppText color="textMuted">Nothing matches your search.</AppText>
      )}
      {months.map(([month, rows]) => (
        <Section key={month} title={formatMonth(month)}>
          {rows.map(({ key, date: _date, keywords: _keywords, ...row }) => (
            <Row key={key} {...row} />
          ))}
        </Section>
      ))}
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
              person={{ id, name: fullName(snapshot, id) }}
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
        {transfers.length === 0 && <Row icon="check-circle-outline" title="Nobody owes anything" />}
        {transfers.map(({ from, to, amount }) => (
          <Row
            key={`${from}/${to}`}
            person={{ id: from, name: fullName(snapshot, from) }}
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
        <Button
          label="Record a payment"
          icon="hand-coin-outline"
          onPress={() => router.push(`/group/${group.id}/settle`)}
        />
      )}
    </>
  );
}
