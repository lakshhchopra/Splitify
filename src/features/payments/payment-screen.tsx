import { useLocalSearchParams } from 'expo-router';

import { AppText } from '@/components/app-text';
import { Hero } from '@/components/hero';
import { Row, Section } from '@/components/layout';
import { ReasonButton } from '@/components/reason-button';
import { Failure } from '@/components/state-views';
import { formatDate } from '@/domain/dates';
import { PAYMENT_METHODS } from '@/domain/records';
import { isAffectedByEdit, personName } from '@/domain/views';
import { useSnapshot } from '@/features/data/data-context';
import { DataScreen } from '@/features/data/data-screen';
import { MissingScreen } from '@/features/data/missing-screen';
import { useCommand } from '@/features/data/use-command';
import { formatTime, rupees } from '@/features/format';
import { useGroup } from '@/features/groups/use-group';

import { METHOD_ICONS } from './payment-fields';

/** A payment in a group, or a payment of a personal debt. */
export function PaymentScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const snapshot = useSnapshot();
  const all = [...snapshot.settlements, ...snapshot.repayments];
  const payment = all.find((s) => s.id === id);
  const context = useGroup(payment?.group_id ?? '');
  const { busy, failure, run } = useCommand();
  if (payment === undefined) return <MissingScreen />;

  const reversal = all.find((s) => s.reverses_id === payment.id);
  const mine = payment.payer_id === snapshot.me || payment.payee_id === snapshot.me;
  const allowed = payment.group_id === null ? mine : context?.can(mine ? 'A9' : 'A8');
  const name = (person: string) => personName(snapshot, person);

  return (
    <DataScreen title={`${name(payment.payer_id)} paid ${name(payment.payee_id)}`}>
      <Hero
        icon="hand-coin-outline"
        label={formatDate(payment.occurred_on)}
        value={rupees(payment.amount_minor)}
      />
      <Section>
        <Row
          icon={METHOD_ICONS[payment.method]}
          title="Method"
          value={PAYMENT_METHODS[payment.method]}
        />
        {payment.reference !== '' && (
          <Row icon="pound" title="Reference" value={payment.reference} />
        )}
        <Row
          icon="account-edit-outline"
          title="Recorded by"
          subtitle={formatTime(payment.created_at)}
          value={name(payment.created_by)}
        />
        {context !== null && (
          <Row icon="account-group-outline" title="Group" value={context.group.name} />
        )}
      </Section>
      {reversal === undefined && isAffectedByEdit(snapshot, payment) && (
        <AppText color="textMuted">
          An expense between these two people changed after this payment. Check the balance again.
        </AppText>
      )}
      {reversal !== undefined && (
        <AppText color="danger">
          {`${name(reversal.created_by)} undid this payment: ${reversal.reason ?? ''}`}
        </AppText>
      )}
      <Failure message={failure} />
      {reversal === undefined && payment.sign === 1 && allowed && (
        <ReasonButton
          icon="undo-variant"
          label="Undo payment"
          busy={busy}
          onConfirm={(reason) =>
            void run('reverse_settlement', { settlement_id: payment.id, reason })
          }
        />
      )}
    </DataScreen>
  );
}
