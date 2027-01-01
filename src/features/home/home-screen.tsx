import { useRouter, type Href } from 'expo-router';
import { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { TouchableRipple } from 'react-native-paper';

import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { Hero, Stat } from '@/components/hero';
import { IconBadge, type IconName } from '@/components/icon';
import { EmptyState, Row, Section } from '@/components/layout';
import { formatDate } from '@/domain/dates';
import { attentionItems, peopleBalances, personName } from '@/domain/views';
import { useSnapshot } from '@/features/data/data-context';
import { DataScreen } from '@/features/data/data-screen';
import { describeBalance, rupees } from '@/features/format';
import { radius, spacing } from '@/theme/tokens';

export function HomeScreen() {
  const snapshot = useSnapshot();
  const people = useMemo(() => peopleBalances(snapshot), [snapshot]);
  const owed = people.reduce((sum, { total }) => sum + Math.max(total, 0), 0);
  const owing = people.reduce((sum, { total }) => sum + Math.min(total, 0), 0);
  const net = owed + owing;
  const open = people
    .filter((p) => p.personal !== 0 || p.inGroups.length > 0)
    .sort((a, b) => Math.abs(b.total) - Math.abs(a.total));
  const myName = snapshot.people.find(({ id }) => id === snapshot.me)?.name ?? '';

  return (
    <DataScreen main title={`Hi, ${myName.split(' ')[0] ?? ''}`}>
      <Hero
        label={net === 0 ? 'Overall' : net > 0 ? 'Overall, you get back' : 'Overall, you pay'}
        value={net === 0 ? 'All settled' : rupees(net)}
      >
        <View style={styles.stats}>
          <Stat
            icon="arrow-bottom-left"
            label="You are owed"
            value={rupees(owed)}
            color="positive"
          />
          <Stat icon="arrow-top-right" label="You owe" value={rupees(owing)} color="danger" />
        </View>
      </Hero>
      <Attention />
      {snapshot.groups.length === 0 ? (
        <GettingStarted />
      ) : (
        <>
          <QuickActions />
          <Section title="People">
            {open.length === 0 && <Row icon="check-circle-outline" title="Everything is settled" />}
            {open.map(({ personId, total, personal, inGroups }) => {
              const { value, valueColor } = describeBalance(total);
              return (
                <Row
                  key={personId}
                  person={{ id: personId, name: personName(snapshot, personId) }}
                  title={personName(snapshot, personId)}
                  subtitle={
                    personal !== 0 && inGroups.length > 0
                      ? 'Groups and personal debts'
                      : personal !== 0
                        ? 'Personal debts'
                        : inGroups.length === 1
                          ? snapshot.groups.find((g) => g.id === inGroups[0]?.groupId)?.name
                          : `${inGroups.length} groups`
                  }
                  value={value}
                  valueColor={valueColor}
                  href={`/person/${personId}`}
                />
              );
            })}
          </Section>
        </>
      )}
    </DataScreen>
  );
}

function QuickActions() {
  const groups = useSnapshot().groups.filter((group) => group.status === 'active');
  const only = groups.length === 1 ? groups[0] : undefined;
  return (
    <View style={styles.actions}>
      <QuickAction
        icon="receipt-text-plus-outline"
        label="Expense"
        href={only ? `/group/${only.id}/expense` : '/add'}
      />
      <QuickAction
        icon="hand-coin-outline"
        label="Settle up"
        href={only ? `/group/${only.id}/settle` : '/add'}
      />
      <QuickAction icon="account-cash-outline" label="Lend" href="/debt/new" />
      <QuickAction icon="chart-donut" label="Spending" href="/spending" />
    </View>
  );
}

interface QuickActionProps {
  readonly icon: IconName;
  readonly label: string;
  readonly href: Href;
}

function QuickAction({ icon, label, href }: QuickActionProps) {
  const router = useRouter();
  return (
    <TouchableRipple
      borderless
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={() => router.push(href)}
      style={styles.action}
    >
      <View style={styles.actionContent}>
        <IconBadge name={icon} size={52} />
        <AppText variant="caption" style={styles.center}>
          {label}
        </AppText>
      </View>
    </TouchableRipple>
  );
}

function GettingStarted() {
  const router = useRouter();
  return (
    <EmptyState
      icon="account-group-outline"
      title="Start with a group"
      message="Create a group for your home, or join one with a code from a roommate."
    >
      <Button label="Create a group" icon="plus" onPress={() => router.push('/group/new')} />
      <Button
        label="Join with a code"
        icon="ticket-confirmation-outline"
        variant="secondary"
        onPress={() => router.push('/group/join')}
      />
    </EmptyState>
  );
}

function Attention() {
  const snapshot = useSnapshot();
  const { rejected, waiting, joinRequests, bills } = attentionItems(snapshot);
  const { invitations } = snapshot;
  const groupName = (id: string) => snapshot.groups.find((g) => g.id === id)?.name ?? '';
  const empty = [rejected, waiting, joinRequests, bills, invitations].every((l) => l.length === 0);
  if (empty) return null;

  return (
    <Section title="Needs attention">
      {rejected.length > 0 && (
        <Row
          icon="alert-circle-outline"
          tone="danger"
          title={`${rejected.length} not accepted`}
          subtitle="See why, then correct or discard"
          href="/unsent"
        />
      )}
      {waiting.length > 0 && (
        <Row
          icon="cloud-upload-outline"
          tone="neutral"
          title={`${waiting.length} waiting to be sent`}
          href="/unsent"
        />
      )}
      {invitations.map(({ id, group_name: name, status }) =>
        status === 'invited' ? (
          <Row key={id} icon="email-outline" title={`Invitation to ${name}`} href="/group/join" />
        ) : (
          <Row
            key={id}
            icon="clock-outline"
            tone="neutral"
            title={name}
            subtitle="Waiting for approval"
          />
        ),
      )}
      {joinRequests.map((member) => (
        <Row
          key={`${member.group_id}/${member.person_id}`}
          person={{ id: member.person_id, name: personName(snapshot, member.person_id) }}
          title={`${personName(snapshot, member.person_id)} wants to join`}
          subtitle={groupName(member.group_id)}
          href={`/group/${member.group_id}/settings`}
        />
      ))}
      {bills.map((bill) => (
        <Row
          key={bill.id}
          icon="calendar-alert"
          title={snapshot.templates.find((t) => t.id === bill.template_id)?.name ?? 'Bill'}
          subtitle={`${groupName(bill.group_id)}, due ${formatDate(bill.due_date)}`}
          href={`/group/${bill.group_id}?tab=bills`}
        />
      ))}
    </Section>
  );
}

const styles = StyleSheet.create({
  stats: { flexDirection: 'row', gap: spacing.sm },
  actions: { flexDirection: 'row', gap: spacing.xs },
  action: { flex: 1, borderRadius: radius.md },
  actionContent: { alignItems: 'center', gap: spacing.xs, paddingVertical: spacing.sm },
  center: { textAlign: 'center' },
});
