import { useRouter } from 'expo-router';

import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { Row, Section } from '@/components/layout';
import { useSnapshot } from '@/features/data/data-context';
import { DataScreen } from '@/features/data/data-screen';

export function AddScreen() {
  const router = useRouter();
  const groups = useSnapshot().groups.filter((group) => group.status === 'active');
  return (
    <DataScreen>
      <AppText variant="title">Add</AppText>
      {groups.length > 0 && (
        <>
          <Section title="Expense in">
            {groups.map(({ id, name }) => (
              <Row key={id} title={name} href={`/group/${id}/expense`} />
            ))}
          </Section>
          <Section title="Payment in">
            {groups.map(({ id, name }) => (
              <Row key={id} title={name} href={`/group/${id}/settle`} />
            ))}
          </Section>
          <Button
            label="Personal debt"
            variant="secondary"
            onPress={() => router.push('/debt/new')}
          />
        </>
      )}
      <Button label="New group" variant="secondary" onPress={() => router.push('/group/new')} />
      <Button label="Join a group" variant="secondary" onPress={() => router.push('/group/join')} />
    </DataScreen>
  );
}
