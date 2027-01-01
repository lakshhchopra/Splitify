import { useRouter } from 'expo-router';
import { useMemo } from 'react';

import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { Row, Section } from '@/components/layout';
import { groupBalances } from '@/domain/views';
import { useSnapshot } from '@/features/data/data-context';
import { DataScreen } from '@/features/data/data-screen';
import { formatTime, rupees } from '@/features/format';
import type { Palette } from '@/theme/tokens';

function describePosition(amount: number): { value: string; valueColor: keyof Palette } {
  if (amount === 0) return { value: 'Settled', valueColor: 'textMuted' };
  return amount > 0
    ? { value: `You are owed ${rupees(amount)}`, valueColor: 'positive' }
    : { value: `You owe ${rupees(amount)}`, valueColor: 'danger' };
}

export function GroupsScreen() {
  const router = useRouter();
  const snapshot = useSnapshot();
  const groups = useMemo(
    () =>
      snapshot.groups
        .map((group) => ({
          ...group,
          position: groupBalances(snapshot, group.id).position(snapshot.me ?? ''),
        }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [snapshot],
  );
  const active = groups.filter((group) => group.status === 'active');
  const archived = groups.filter((group) => group.status === 'archived');

  return (
    <DataScreen>
      <AppText variant="title">Groups</AppText>
      {active.length === 0 && (
        <AppText color="textMuted">You are not in an active group yet.</AppText>
      )}
      {active.length > 0 && (
        <Section>
          {active.map(({ id, name, position }) => (
            <Row key={id} title={name} {...describePosition(position)} href={`/group/${id}`} />
          ))}
        </Section>
      )}
      <Button label="New group" onPress={() => router.push('/group/new')} />
      <Button label="Join a group" variant="secondary" onPress={() => router.push('/group/join')} />
      {archived.length > 0 && (
        <Section title="Archived">
          {archived.map(({ id, name, position }) => (
            <Row key={id} title={name} {...describePosition(position)} href={`/group/${id}`} />
          ))}
        </Section>
      )}
      {snapshot.statements.map((statement) => (
        <Section key={statement.id} title={`${statement.group_name}: final statement`}>
          <AppText variant="caption" color="textMuted">
            {`You left on ${formatTime(statement.created_at)}.`}
          </AppText>
          {statement.balances.length === 0 && <Row title="Everything was settled" />}
          {statement.balances.map(({ person_id: id, name, owed }) => (
            <Row
              key={id}
              title={name}
              value={owed > 0 ? `You owed ${rupees(owed)}` : `Owed you ${rupees(owed)}`}
            />
          ))}
        </Section>
      ))}
    </DataScreen>
  );
}
