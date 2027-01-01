import { useLocalSearchParams, useRouter } from 'expo-router';

import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { Hero } from '@/components/hero';
import type { IconName } from '@/components/icon';
import { Notice, Row, Section } from '@/components/layout';
import { ReasonButton } from '@/components/reason-button';
import { Failure } from '@/components/state-views';
import { formatDate } from '@/domain/dates';
import { parseAmount } from '@/domain/entry';
import { categoryName, type Expense } from '@/domain/records';
import { findExpense, fullName, personName, type ExpenseView } from '@/domain/views';
import { DataScreen } from '@/features/data/data-screen';
import { categoryIcon } from '@/features/category-icons';
import { useSnapshot } from '@/features/data/data-context';
import { MissingScreen } from '@/features/data/missing-screen';
import { useCommand } from '@/features/data/use-command';
import { formatTime, rupees } from '@/features/format';
import { useGroup } from '@/features/groups/use-group';

import { Comments } from './comments';
import { Receipts } from './receipts';

const HISTORY: Record<Expense['entry_kind'], string> = {
  expense: 'added this',
  revision: 'changed this',
  reversal: 'cancelled an entry',
  refund: 'recorded a refund',
};

const HISTORY_ICONS: Record<Expense['entry_kind'], IconName> = {
  expense: 'plus',
  revision: 'pencil-outline',
  reversal: 'undo-variant',
  refund: 'cash-refund',
};

export function ExpenseScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const snapshot = useSnapshot();
  const view = findExpense(snapshot, id);
  if (view === undefined) return <MissingScreen />;
  const { head, rootId, total, deleted, refunds, history } = view;
  const name = (person: string) => personName(snapshot, person);
  const revised = new Set(
    history.filter((row) => row.entry_kind === 'revision').map((row) => row.target_id),
  );

  return (
    <DataScreen title={head.description}>
      {deleted && (
        <Notice icon="delete-outline" tone="danger">
          This expense was deleted. It no longer counts.
        </Notice>
      )}
      <Hero
        icon={categoryIcon(head.category)}
        label={`${categoryName(head.category)} · ${formatDate(head.occurred_on)}`}
        value={rupees(head.total_minor)}
        note={refunds.length > 0 ? `${rupees(total)} after refunds` : undefined}
      />
      {head.note !== '' && <AppText>{head.note}</AppText>}
      {head.tags.length > 0 && (
        <AppText color="textMuted">{head.tags.map((tag) => `#${tag}`).join(' ')}</AppText>
      )}
      <Section title="Paid by">
        {Object.entries(head.paid).map(([person, amount]) => (
          <Row
            key={person}
            person={{ id: person, name: fullName(snapshot, person) }}
            title={name(person)}
            value={rupees(amount)}
          />
        ))}
      </Section>
      <Section title="Shares">
        {Object.entries(head.shares).map(([person, amount]) => (
          <Row
            key={person}
            person={{ id: person, name: fullName(snapshot, person) }}
            title={name(person)}
            value={rupees(amount)}
          />
        ))}
      </Section>
      <Corrections view={view} />
      <Receipts rootId={rootId} groupId={head.group_id} />
      <Comments rootId={rootId} groupId={head.group_id} />
      <Section title="History">
        {history
          // An edit writes two rows, and only the new version is interesting.
          .filter((row) => !(row.entry_kind === 'reversal' && revised.has(row.target_id)))
          .map((row) => (
            <Row
              key={row.id}
              icon={HISTORY_ICONS[row.entry_kind]}
              tone="neutral"
              title={`${name(row.created_by)} ${HISTORY[row.entry_kind]}`}
              subtitle={[formatTime(row.created_at), row.reason].filter(Boolean).join(' · ')}
              value={rupees(row.total_minor)}
            />
          ))}
      </Section>
    </DataScreen>
  );
}

function Corrections({ view }: { readonly view: ExpenseView }) {
  const router = useRouter();
  const { head, rootId, deleted, refunds } = view;
  const context = useGroup(head.group_id);
  const { busy, failure, setFailure, run } = useCommand();
  if (context === null || deleted) return null;
  const { snapshot, me, can } = context;
  const author = snapshot.members.find(
    (m) => m.group_id === head.group_id && m.person_id === head.author_id,
  );
  const allowed =
    head.author_id === me
      ? can('A5')
      : can('A7', author?.status !== 'active' || author.role === 'member');
  if (!allowed) return null;

  const refund = (reason: string, text: string) => {
    const amount = parseAmount(text);
    if (!amount.ok) return setFailure(amount.message);
    void run('refund_expense', { expense_id: head.id, amount: amount.value, reason });
  };

  return (
    <>
      <Failure message={failure} />
      {refunds.length === 0 && (
        <>
          <Button
            icon="pencil-outline"
            label="Edit expense"
            variant="secondary"
            onPress={() => router.push(`/group/${head.group_id}/expense?edit=${rootId}`)}
          />
          <ReasonButton
            icon="delete-outline"
            label="Delete expense"
            busy={busy}
            onConfirm={(reason) => void run('reverse_expense', { expense_id: head.id, reason })}
          />
        </>
      )}
      {refunds.map((row) => (
        <ReasonButton
          key={row.id}
          icon="undo-variant"
          label={`Undo refund of ${rupees(row.total_minor)}`}
          busy={busy}
          onConfirm={(reason) => void run('reverse_expense', { expense_id: row.id, reason })}
        />
      ))}
      {view.total > 0 && (
        <ReasonButton
          // A new refund starts with an empty form.
          key={refunds.length}
          withAmount
          icon="cash-refund"
          label="Record a refund"
          busy={busy}
          onConfirm={refund}
        />
      )}
      {refunds.length > 0 && (
        <AppText variant="caption" color="textMuted">
          Undo the refund before you edit or delete this expense.
        </AppText>
      )}
    </>
  );
}
