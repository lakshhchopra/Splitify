import { useLocalSearchParams } from 'expo-router';

import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { Hero } from '@/components/hero';
import { Row, Section } from '@/components/layout';
import { ReasonButton } from '@/components/reason-button';
import { Failure } from '@/components/state-views';
import { formatDate } from '@/domain/dates';
import type { Debt } from '@/domain/records';
import { activeSettlements, debtOutstanding, personName } from '@/domain/views';
import { useSnapshot } from '@/features/data/data-context';
import { DataScreen } from '@/features/data/data-screen';
import { MissingScreen } from '@/features/data/missing-screen';
import { useCommand } from '@/features/data/use-command';
import { rupees } from '@/features/format';
import { METHOD_ICONS, usePaymentFields } from '@/features/payments/payment-fields';

export function DebtScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const snapshot = useSnapshot();
  const { busy, failure, run } = useCommand();
  const debt = snapshot.debts.find((d) => d.id === id);
  if (debt === undefined) return <MissingScreen />;
  const left = debtOutstanding(snapshot, debt);
  const payments = activeSettlements(snapshot.repayments.filter((r) => r.debt_id === debt.id));
  const name = (person: string) => personName(snapshot, person);

  return (
    <DataScreen title={debt.description}>
      <Hero
        icon="account-cash-outline"
        label={`${name(debt.borrower_id)} → ${name(debt.lender_id)}`}
        value={rupees(left)}
        note={
          debt.cancelled
            ? 'This debt was cancelled.'
            : `left of ${rupees(debt.principal_minor)}, since ${formatDate(debt.occurred_on)}`
        }
      />
      {payments.length > 0 && (
        <Section title="Payments">
          {payments.map((payment) => (
            <Row
              key={payment.id}
              icon={METHOD_ICONS[payment.method]}
              title={formatDate(payment.occurred_on)}
              value={rupees(payment.amount_minor)}
              href={`/payment/${payment.id}`}
            />
          ))}
        </Section>
      )}
      {left > 0 && <RepaymentForm key={left} debt={debt} left={left} />}
      <Failure message={failure} />
      {debt.created_by === snapshot.me && !debt.cancelled && left === debt.principal_minor && (
        <ReasonButton
          icon="close-circle-outline"
          label="Cancel this debt"
          busy={busy}
          onConfirm={(reason) => void run('cancel_debt', { debt_id: debt.id, reason })}
        />
      )}
    </DataScreen>
  );
}

function RepaymentForm({ debt, left }: { readonly debt: Debt; readonly left: number }) {
  const { busy, failure, setFailure, run } = useCommand();
  const { fields, read } = usePaymentFields(left);
  const snapshot = useSnapshot();
  const waiting = snapshot.outbox.some(
    (i) => i.type === 'record_repayment' && i.payload.debt_id === debt.id && i.state === 'pending',
  );
  const save = () => {
    const values = read();
    if (!values.ok) return setFailure(values.message);
    void run('record_repayment', { debt_id: debt.id, ...values.value });
  };
  if (waiting) return <AppText color="textMuted">A payment is waiting to be sent.</AppText>;
  return (
    <Section title="Record a payment">
      {fields}
      <Failure message={failure} />
      <Button icon="check" label="Save payment" busy={busy} onPress={save} />
    </Section>
  );
}
