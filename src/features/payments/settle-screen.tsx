import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';

import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { Chips } from '@/components/form';
import { EmptyState } from '@/components/layout';
import { Screen } from '@/components/screen';
import { Failure } from '@/components/state-views';
import { useGoBack } from '@/components/use-go-back';
import { groupBalances, personName } from '@/domain/views';
import { MissingScreen } from '@/features/data/missing-screen';
import { useCommand } from '@/features/data/use-command';
import { rupees } from '@/features/format';
import { useGroup } from '@/features/groups/use-group';

import { usePaymentFields } from './payment-fields';

/** Records money that changed hands outside the app. The app never moves money. */
export function SettleScreen() {
  const { person } = useLocalSearchParams<{ person?: string }>();
  const context = useGroup();
  const [selected, setSelected] = useState(person ?? null);
  if (context === null) return <MissingScreen />;
  const { group, snapshot, me } = context;
  const balances = groupBalances(snapshot, group.id);
  const open = snapshot.people
    .map(({ id }) => ({ id, owesMe: balances.owes(id, me) }))
    .filter(({ owesMe }) => owesMe !== 0);
  const chosen = open.find(({ id }) => id === selected);

  return (
    <Screen title={`Payment in ${group.name}`}>
      {open.length === 0 ? (
        <EmptyState
          icon="check-circle-outline"
          title="All settled"
          message="You are settled with everyone in this group."
        />
      ) : (
        <Chips
          label="Between you and"
          options={open.map(({ id }) => ({
            value: id,
            label: personName(snapshot, id),
            personId: id,
          }))}
          selected={selected === null ? [] : [selected]}
          onPress={setSelected}
        />
      )}
      {chosen && <PaymentForm key={chosen.id} person={chosen.id} owesMe={chosen.owesMe} />}
    </Screen>
  );
}

function PaymentForm({ person, owesMe }: { readonly person: string; readonly owesMe: number }) {
  const goBack = useGoBack();
  const context = useGroup();
  const { busy, failure, setFailure, run } = useCommand();
  const { fields, read } = usePaymentFields(Math.abs(owesMe));
  if (context === null) return null;
  const { group, snapshot, me } = context;
  const name = personName(snapshot, person);
  const [payer, payee] = owesMe > 0 ? [person, me] : [me, person];

  const save = async () => {
    const values = read();
    if (!values.ok) return setFailure(values.message);
    const result = await run('record_settlement', {
      group_id: group.id,
      payer_id: payer,
      payee_id: payee,
      ...values.value,
    });
    if (result !== null) goBack();
  };

  return (
    <>
      <AppText>
        {owesMe > 0
          ? `${name} owes you ${rupees(owesMe)}. Record what ${name} paid you.`
          : `You owe ${name} ${rupees(owesMe)}. Record what you paid.`}
      </AppText>
      {fields}
      <Failure message={failure} />
      <Button icon="check" label="Save payment" busy={busy} onPress={() => void save()} />
      <AppText variant="caption" color="textMuted">
        This app only keeps the record. Send the money yourself, for example with a UPI app.
      </AppText>
    </>
  );
}
