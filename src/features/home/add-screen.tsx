import { Row, Section } from '@/components/layout';
import { useSnapshot } from '@/features/data/data-context';
import { DataScreen } from '@/features/data/data-screen';

export function AddScreen() {
  const groups = useSnapshot().groups.filter((group) => group.status === 'active');
  return (
    <DataScreen main title="Add">
      {groups.length > 0 && (
        <>
          <Section title="Expense in">
            {groups.map(({ id, name }) => (
              <Row
                key={id}
                icon="receipt-text-plus-outline"
                title={name}
                href={`/group/${id}/expense`}
              />
            ))}
          </Section>
          <Section title="Payment in">
            {groups.map(({ id, name }) => (
              <Row key={id} icon="hand-coin-outline" title={name} href={`/group/${id}/settle`} />
            ))}
          </Section>
          <Section title="Between two people">
            <Row
              icon="account-cash-outline"
              title="Personal debt"
              subtitle="Only the two of you can see it"
              href="/debt/new"
            />
          </Section>
        </>
      )}
      <Section title="Groups">
        <Row
          icon="account-multiple-plus-outline"
          title="New group"
          subtitle="For your home, a trip or an event"
          href="/group/new"
        />
        <Row
          icon="ticket-confirmation-outline"
          title="Join a group"
          subtitle="With a code from a member"
          href="/group/join"
        />
      </Section>
    </DataScreen>
  );
}
