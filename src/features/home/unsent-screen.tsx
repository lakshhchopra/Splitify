import { useRouter } from 'expo-router';

import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { EmptyState, Section } from '@/components/layout';
import { Failure } from '@/components/state-views';
import type { OutboxItem } from '@/domain/records';
import { confirm } from '@/features/confirm';
import { useData } from '@/features/data/data-context';
import { DataScreen } from '@/features/data/data-screen';
import { useAction } from '@/features/data/use-command';
import { describeCode } from '@/features/errors';
import { rupees } from '@/features/format';

const TITLES: Record<string, string> = {
  create_expense: 'Expense',
  record_settlement: 'Payment',
  create_debt: 'Personal debt',
  record_repayment: 'Debt payment',
  add_comment: 'Comment',
  confirm_occurrence: 'Bill amount',
};

function describePayload({ total, amount, description, body }: OutboxItem['payload']): string {
  const money = total ?? amount;
  return [description ?? body, typeof money === 'number' ? rupees(money) : undefined]
    .filter((part) => typeof part === 'string')
    .join(', ');
}

export function UnsentScreen() {
  const router = useRouter();
  const { snapshot, engine } = useData();
  const { perform } = useAction();
  const items = snapshot.outbox.filter((item) => item.state !== 'acked');

  const discard = async (item: OutboxItem) => {
    const sure = await confirm('Discard this?', 'It was not saved for your group.', 'Discard');
    if (sure) await perform(() => engine.discard(item.opId));
  };

  return (
    <DataScreen title="Not sent">
      {items.length === 0 && (
        <EmptyState icon="cloud-check-outline" title="Everything has been sent" />
      )}
      {items.map((item) => (
        <Section key={item.opId} title={TITLES[item.type] ?? 'Change'}>
          <AppText>{describePayload(item.payload)}</AppText>
          {item.state === 'pending' ? (
            <AppText variant="caption" color="textMuted">
              Waiting for a connection. It will be sent automatically.
            </AppText>
          ) : (
            <>
              <Failure message={describeCode(item.errorCode, item.errorDetail)} />
              {item.type === 'create_expense' && (
                <Button
                  icon="pencil-outline"
                  label="Correct it"
                  onPress={() => router.push(`/group/${item.groupId}/expense?unsent=${item.opId}`)}
                />
              )}
              <Button label="Discard" variant="secondary" onPress={() => void discard(item)} />
            </>
          )}
        </Section>
      ))}
    </DataScreen>
  );
}
