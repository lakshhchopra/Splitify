import { useRouter } from 'expo-router';
import { useState } from 'react';

import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { AmountField } from '@/components/form';
import { EmptyState, Row, Section } from '@/components/layout';
import { ReasonButton } from '@/components/reason-button';
import { Failure } from '@/components/state-views';
import { formatDate } from '@/domain/dates';
import { parseAmount } from '@/domain/entry';
import type { Occurrence, Template } from '@/domain/records';
import { personName } from '@/domain/views';
import { categoryIcon } from '@/features/category-icons';
import { useCommand } from '@/features/data/use-command';
import { rupees } from '@/features/format';
import { useGroup } from '@/features/groups/use-group';

const STATES = { active: 'Active', paused: 'Paused', ended: 'Ended' } as const;

/** Bills that repeat every month, and the ones that need an amount now. */
export function BillList() {
  const router = useRouter();
  const context = useGroup();
  if (context === null) return null;
  const { group, snapshot, can } = context;
  const templates = snapshot.templates
    .filter((t) => t.group_id === group.id)
    .sort((a, b) => a.name.localeCompare(b.name));
  const open = snapshot.occurrences.filter(
    (o) => o.group_id === group.id && (o.state === 'pending_amount' || o.state === 'needs_review'),
  );

  return (
    <>
      {open.map((occurrence) => {
        const template = templates.find((t) => t.id === occurrence.template_id);
        return (
          template && <DueBill key={occurrence.id} occurrence={occurrence} template={template} />
        );
      })}
      {templates.length === 0 && (
        <EmptyState
          icon="calendar-sync-outline"
          title="No monthly bills"
          message="Bills that repeat every month, such as rent or internet, appear here."
        />
      )}
      {templates.length > 0 && (
        <Section title="Every month">
          {templates.map((template) => (
            <Row
              key={template.id}
              icon={categoryIcon(template.category)}
              tone={template.state === 'active' ? 'primary' : 'neutral'}
              title={template.name}
              subtitle={`Day ${template.day_of_month} · paid by ${template.payer_id === snapshot.me ? 'you' : personName(snapshot, template.payer_id)} · ${STATES[template.state]}`}
              value={template.amount_minor === null ? 'Varies' : rupees(template.amount_minor)}
              href={
                can('A4') && template.state !== 'ended'
                  ? `/group/${group.id}/bill?template=${template.id}`
                  : undefined
              }
            />
          ))}
        </Section>
      )}
      {can('A4') && (
        <Button
          icon="calendar-plus"
          label="Add a monthly bill"
          variant="secondary"
          onPress={() => router.push(`/group/${group.id}/bill`)}
        />
      )}
    </>
  );
}

interface DueBillProps {
  readonly occurrence: Occurrence;
  readonly template: Template;
}

function DueBill({ occurrence, template }: DueBillProps) {
  const context = useGroup();
  const { busy, failure, setFailure, run } = useCommand();
  const [amount, setAmount] = useState('');
  if (context === null) return null;
  const { group, snapshot, can } = context;
  const waiting = snapshot.outbox.some(
    (i) => i.payload.occurrence_id === occurrence.id && i.state !== 'rejected',
  );

  const save = () => {
    const parsed = parseAmount(amount);
    if (!parsed.ok) return setFailure(parsed.message);
    void run('confirm_occurrence', {
      group_id: group.id,
      occurrence_id: occurrence.id,
      amount: parsed.value,
    });
  };

  return (
    <Section title={`${template.name}, due ${formatDate(occurrence.due_date)}`}>
      {occurrence.state === 'needs_review' && (
        <AppText>
          Someone in this bill has left the group. An admin can change the bill, and then enter the
          amount, or skip it this month.
        </AppText>
      )}
      {waiting && <AppText color="textMuted">The amount is waiting to be sent.</AppText>}
      {!waiting && can('A3') && (
        <>
          <AmountField label="Amount this month (₹)" value={amount} onChangeText={setAmount} />
          <Failure message={failure} />
          <Button label="Save amount" busy={busy} onPress={save} />
          {can('A4') && (
            <ReasonButton
              icon="skip-next-outline"
              label="Skip this month"
              busy={busy}
              onConfirm={(reason) =>
                void run('skip_occurrence', { occurrence_id: occurrence.id, reason })
              }
            />
          )}
        </>
      )}
    </Section>
  );
}
