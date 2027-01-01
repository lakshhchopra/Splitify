import { useLocalSearchParams, useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { Avatar } from '@/components/icon';
import { Row, Section } from '@/components/layout';
import { formatDate } from '@/domain/dates';
import { debtOutstanding, peopleBalances, personName } from '@/domain/views';
import { useSnapshot } from '@/features/data/data-context';
import { DataScreen } from '@/features/data/data-screen';
import { MissingScreen } from '@/features/data/missing-screen';
import { describeBalance, rupees } from '@/features/format';
import { spacing } from '@/theme/tokens';

/** Everything between me and one other person. Group and personal amounts stay separate. */
export function PersonScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const snapshot = useSnapshot();
  const balance = peopleBalances(snapshot).find((p) => p.personId === id);
  if (balance === undefined) return <MissingScreen />;
  const debts = snapshot.debts
    .filter((d) => d.lender_id === id || d.borrower_id === id)
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
  const total = describeBalance(balance.total);

  return (
    <DataScreen title={personName(snapshot, id)}>
      <View style={styles.person}>
        <Avatar id={id} name={personName(snapshot, id)} size={72} />
        <AppText variant="heading" color={total.valueColor}>
          {total.value}
        </AppText>
      </View>
      {balance.personal !== 0 && balance.inGroups.length > 0 && (
        <AppText variant="caption" color="textMuted">
          Net across group and personal records
        </AppText>
      )}
      <Section title="In groups">
        {balance.inGroups.length === 0 && <Row icon="check-circle-outline" title="Nothing open" />}
        {balance.inGroups.map(({ groupId, amount }) => (
          <Row
            key={groupId}
            icon="home-group"
            title={snapshot.groups.find((g) => g.id === groupId)?.name ?? ''}
            {...describeBalance(amount)}
            href={`/group/${groupId}/settle?person=${id}`}
          />
        ))}
      </Section>
      <Section title="Personal debts">
        {debts.length === 0 && <Row icon="check-circle-outline" title="None" />}
        {debts.map((debt) => {
          const left = debtOutstanding(snapshot, debt);
          return (
            <Row
              key={debt.id}
              icon="account-cash-outline"
              title={debt.description}
              subtitle={`${formatDate(debt.occurred_on)} · ${rupees(debt.principal_minor)}`}
              {...(debt.cancelled
                ? { value: 'Cancelled', valueColor: 'textMuted' as const }
                : describeBalance(debt.borrower_id === id ? left : -left))}
              href={`/debt/${debt.id}`}
            />
          );
        })}
      </Section>
      <Button
        icon="plus"
        label="Add a personal debt"
        variant="secondary"
        onPress={() => router.push(`/debt/new?person=${id}`)}
      />
    </DataScreen>
  );
}

const styles = StyleSheet.create({
  person: { alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.sm },
});
