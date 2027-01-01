import { useRouter } from 'expo-router';
import { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { Row, Section } from '@/components/layout';
import { formatDate } from '@/domain/dates';
import { attentionItems, peopleBalances, personName } from '@/domain/views';
import { useSnapshot } from '@/features/data/data-context';
import { DataScreen } from '@/features/data/data-screen';
import { describeBalance, rupees } from '@/features/format';
import { spacing } from '@/theme/tokens';

export function HomeScreen() {
  const snapshot = useSnapshot();
  const people = useMemo(() => peopleBalances(snapshot), [snapshot]);
  const owed = people.reduce((sum, { total }) => sum + Math.max(total, 0), 0);
  const owing = people.reduce((sum, { total }) => sum + Math.min(total, 0), 0);
  const open = people
    .filter((p) => p.personal !== 0 || p.inGroups.length > 0)
    .sort((a, b) => Math.abs(b.total) - Math.abs(a.total));

  return (
    <DataScreen>
      <AppText variant="title">Home</AppText>
      <View style={styles.totals}>
        <View style={styles.fill}>
          <AppText variant="caption" color="textMuted">
            You are owed
          </AppText>
          <AppText variant="heading" color="positive">
            {rupees(owed)}
          </AppText>
        </View>
        <View style={styles.fill}>
          <AppText variant="caption" color="textMuted">
            You owe
          </AppText>
          <AppText variant="heading" color="danger">
            {rupees(owing)}
          </AppText>
        </View>
      </View>
      <Attention />
      {snapshot.groups.length === 0 ? (
        <GettingStarted />
      ) : (
        <Section title="People">
          {open.length === 0 && <Row title="Everything is settled" />}
          {open.map(({ personId, total, personal, inGroups }) => (
            <Row
              key={personId}
              title={personName(snapshot, personId)}
              subtitle={personal !== 0 && inGroups.length > 0 ? 'Groups and personal debts' : ''}
              {...describeBalance(total)}
              href={`/person/${personId}`}
            />
          ))}
        </Section>
      )}
    </DataScreen>
  );
}

function GettingStarted() {
  const router = useRouter();
  return (
    <>
      <AppText color="textMuted">
        Create a group for your home, or join one with a code from a roommate.
      </AppText>
      <Button label="Create a group" onPress={() => router.push('/group/new')} />
      <Button
        label="Join with a code"
        variant="secondary"
        onPress={() => router.push('/group/join')}
      />
    </>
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
          title={`${rejected.length} not accepted`}
          subtitle="See why, then correct or discard"
          href="/unsent"
        />
      )}
      {waiting.length > 0 && <Row title={`${waiting.length} waiting to be sent`} href="/unsent" />}
      {invitations.map(({ id, group_name: name, status }) =>
        status === 'invited' ? (
          <Row key={id} title={`Invitation to ${name}`} href="/group/join" />
        ) : (
          <Row key={id} title={name} subtitle="Waiting for approval" />
        ),
      )}
      {joinRequests.map((member) => (
        <Row
          key={`${member.group_id}/${member.person_id}`}
          title={`${personName(snapshot, member.person_id)} wants to join`}
          subtitle={groupName(member.group_id)}
          href={`/group/${member.group_id}/settings`}
        />
      ))}
      {bills.map((bill) => (
        <Row
          key={bill.id}
          title={snapshot.templates.find((t) => t.id === bill.template_id)?.name ?? 'Bill'}
          subtitle={`${groupName(bill.group_id)}, due ${formatDate(bill.due_date)}`}
          href={`/group/${bill.group_id}?tab=bills`}
        />
      ))}
    </Section>
  );
}

const styles = StyleSheet.create({
  totals: { flexDirection: 'row', gap: spacing.md },
  fill: { flex: 1 },
});
