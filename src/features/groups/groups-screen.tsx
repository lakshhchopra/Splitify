import { useRouter } from 'expo-router';
import { useMemo } from 'react';

import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { EmptyState, Row, Section } from '@/components/layout';
import { activeMembers, groupBalances } from '@/domain/views';
import { useSnapshot } from '@/features/data/data-context';
import { DataScreen } from '@/features/data/data-screen';
import { describePosition, formatTime, rupees } from '@/features/format';

export function GroupsScreen() {
  const router = useRouter();
  const snapshot = useSnapshot();
  const groups = useMemo(
    () =>
      snapshot.groups
        .map((group) => ({
          ...group,
          position: groupBalances(snapshot, group.id).position(snapshot.me ?? ''),
          size: activeMembers(snapshot, group.id).length,
        }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [snapshot],
  );
  const active = groups.filter((group) => group.status === 'active');
  const archived = groups.filter((group) => group.status === 'archived');
  const members = (size: number) => (size === 1 ? 'Only you' : `${size} members`);

  return (
    <DataScreen
      main
      title="Groups"
      fab={active.length > 0 ? { label: 'New group', icon: 'plus', href: '/group/new' } : undefined}
    >
      {active.length === 0 ? (
        <EmptyState
          icon="account-group-outline"
          title="No groups yet"
          message="You are not in an active group yet."
        >
          <Button label="New group" icon="plus" onPress={() => router.push('/group/new')} />
        </EmptyState>
      ) : (
        <Section>
          {active.map(({ id, name, position, size }) => (
            <Row
              key={id}
              icon="home-group"
              title={name}
              subtitle={members(size)}
              {...describePosition(position)}
              href={`/group/${id}`}
            />
          ))}
        </Section>
      )}
      <Button
        label="Join a group"
        icon="ticket-confirmation-outline"
        variant="secondary"
        onPress={() => router.push('/group/join')}
      />
      {archived.length > 0 && (
        <Section title="Archived">
          {archived.map(({ id, name, position, size }) => (
            <Row
              key={id}
              icon="archive-outline"
              tone="neutral"
              title={name}
              subtitle={members(size)}
              {...describePosition(position)}
              href={`/group/${id}`}
            />
          ))}
        </Section>
      )}
      {snapshot.statements.map((statement) => (
        <Section key={statement.id} title={`${statement.group_name}: final statement`}>
          <AppText variant="caption" color="textMuted">
            {`You left on ${formatTime(statement.created_at)}.`}
          </AppText>
          {statement.balances.length === 0 && (
            <Row icon="check-circle-outline" title="Everything was settled" />
          )}
          {statement.balances.map(({ person_id: id, name, owed }) => (
            <Row
              key={id}
              person={{ id, name }}
              title={name}
              value={owed > 0 ? `You owed ${rupees(owed)}` : `Owed you ${rupees(owed)}`}
            />
          ))}
        </Section>
      ))}
    </DataScreen>
  );
}
