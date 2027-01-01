import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';

import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import {
  AmountField,
  Chips,
  DateField,
  LargeAmountField,
  TextField,
  Toggle,
} from '@/components/form';
import { Screen } from '@/components/screen';
import { Failure } from '@/components/state-views';
import { useGoBack } from '@/components/use-go-back';
import { toIsoDate } from '@/domain/dates';
import { amountText, parseAmount, parsePaid, previewShares } from '@/domain/entry';
import { type Category, type Expense, type OutboxItem } from '@/domain/records';
import { activeMembers, findExpense, personName } from '@/domain/views';
import { CATEGORY_OPTIONS } from '@/features/category-icons';
import { useData } from '@/features/data/data-context';
import { MissingScreen } from '@/features/data/missing-screen';
import { useCommand } from '@/features/data/use-command';
import { useGroup } from '@/features/groups/use-group';

import { SplitEditor, draftFromValues, readSplit, type SplitDraft } from './split-editor';

interface Draft {
  readonly amount: string;
  readonly description: string;
  readonly note: string;
  readonly category: Category;
  readonly tags: string;
  readonly date: string;
  readonly split: SplitDraft;
  readonly severalPayers: boolean;
  readonly payer: string;
  readonly paidTexts: Readonly<Record<string, string>>;
}

type Source = Pick<
  Expense,
  'description' | 'note' | 'category' | 'tags' | 'occurred_on' | 'split_method' | 'split_values'
> & { readonly total: number; readonly paid: Readonly<Record<string, number>> };

function toDraft(source: Source): Draft {
  const payers = Object.keys(source.paid);
  return {
    amount: amountText(source.total),
    description: source.description,
    note: source.note,
    category: source.category as Category,
    tags: source.tags.join(', '),
    date: source.occurred_on,
    split: draftFromValues(source.split_method, source.split_values),
    severalPayers: payers.length > 1,
    payer: payers[0] ?? '',
    paidTexts: Object.fromEntries(
      Object.entries(source.paid).map(([id, amount]) => [id, amountText(amount)]),
    ),
  };
}

const newDraft = (me: string, members: readonly string[]): Draft => ({
  amount: '',
  description: '',
  note: '',
  category: 'food',
  tags: '',
  date: toIsoDate(Date.now()),
  split: { method: 'equal', participants: members, texts: {} },
  severalPayers: false,
  payer: me,
  paidTexts: {},
});

/** Checks the whole form. The server checks everything again. */
function toPayload(draft: Draft) {
  const fail = (message: string) => ({ ok: false, message }) as const;
  const total = parseAmount(draft.amount);
  if (!total.ok) return total;
  if (draft.description.trim() === '') return fail('Enter what this was for.');
  const split = readSplit(draft.split);
  if (!split.ok) return split;
  const shares = previewShares(total.value, draft.split.method, split.value);
  if (!shares.ok) return shares;
  const paid = draft.severalPayers
    ? parsePaid(total.value, draft.paidTexts)
    : ({ ok: true, value: { [draft.payer]: total.value } } as const);
  if (!paid.ok) return paid;
  const tags = [...new Set(draft.tags.split(',').map((tag) => tag.trim().toLowerCase()))].filter(
    (tag) => tag !== '',
  );
  if (tags.length > 5 || tags.some((tag) => tag.length > 30)) {
    return fail('Use at most 5 tags, each with at most 30 characters.');
  }
  return {
    ok: true,
    value: {
      total: total.value,
      description: draft.description.trim(),
      note: draft.note.trim(),
      category: draft.category,
      tags,
      occurred_on: draft.date,
      split_method: draft.split.method,
      split_values: split.value,
      paid: paid.value,
    },
  } as const;
}

/** Adds an expense, edits one (`?edit=`), or corrects one that was not accepted (`?unsent=`). */
export function ExpenseFormScreen() {
  const { edit, unsent } = useLocalSearchParams<{ edit?: string; unsent?: string }>();
  const context = useGroup();
  // Kept from the first render: a sync must not change the form while someone is typing.
  const [start] = useState(() => {
    if (context === null) return null;
    const { snapshot, group } = context;
    return {
      view: edit === undefined ? undefined : findExpense(snapshot, edit),
      item: snapshot.outbox.find((i) => i.opId === unsent && i.state === 'rejected'),
      members: activeMembers(snapshot, group.id),
    };
  });
  if (context === null || start === null || (edit !== undefined && start.view === undefined)) {
    return <MissingScreen />;
  }
  const { view, item, members } = start;
  const initial = view
    ? toDraft({ ...view.head, total: view.head.total_minor })
    : item
      ? toDraft(item.payload as unknown as Source)
      : newDraft(context.me, members);
  return <ExpenseForm initial={initial} head={view?.head} item={item} />;
}

interface ExpenseFormProps {
  readonly initial: Draft;
  readonly head?: Expense;
  readonly item?: OutboxItem;
}

function ExpenseForm({ initial, head, item }: ExpenseFormProps) {
  const goBack = useGoBack();
  const { engine, snapshot } = useData();
  const context = useGroup();
  const { busy, failure, setFailure, run } = useCommand();
  const [draft, setDraft] = useState(initial);
  const [reason, setReason] = useState('');
  if (context === null) return <MissingScreen />;
  const { group } = context;

  const change = (part: Partial<Draft>) => setDraft((current) => ({ ...current, ...part }));
  // An edit may keep people who have left the group since.
  const ids = new Set([
    ...activeMembers(snapshot, group.id),
    ...(head ? [...Object.keys(head.paid), ...Object.keys(head.shares)] : []),
  ]);
  const people = [...ids].map((id) => ({ id, name: personName(snapshot, id) }));
  const total = parseAmount(draft.amount);

  const save = async () => {
    const payload = toPayload(draft);
    if (!payload.ok) return setFailure(payload.message);
    if (head && reason.trim().length < 3) return setFailure('Enter a short reason for the change.');
    const result = head
      ? await run('revise_expense', {
          group_id: group.id,
          ...payload.value,
          expense_id: head.id,
          reason: reason.trim(),
        })
      : await run('create_expense', { group_id: group.id, ...payload.value });
    if (result === null) return;
    if (item) await engine.discard(item.opId);
    goBack();
  };

  return (
    <Screen title={head ? 'Edit expense' : `New expense in ${group.name}`}>
      <LargeAmountField
        label="Amount (₹)"
        value={draft.amount}
        onChangeText={(amount) => change({ amount })}
        autoFocus={!head}
      />
      <TextField
        label="What was it for?"
        icon="text-short"
        value={draft.description}
        onChangeText={(description) => change({ description })}
        maxLength={200}
      />
      <SplitEditor
        people={people}
        draft={draft.split}
        onChange={(split) => change({ split })}
        total={total.ok ? total.value : null}
      />
      {draft.severalPayers ? (
        people.map(({ id, name }) => (
          <AmountField
            key={id}
            label={`Paid by ${name}`}
            value={draft.paidTexts[id] ?? ''}
            onChangeText={(text) => change({ paidTexts: { ...draft.paidTexts, [id]: text } })}
          />
        ))
      ) : (
        <Chips
          label="Paid by"
          options={people.map(({ id, name }) => ({ value: id, label: name, personId: id }))}
          selected={[draft.payer]}
          onPress={(payer) => change({ payer })}
        />
      )}
      <Toggle
        label="Several people paid"
        value={draft.severalPayers}
        onChange={(severalPayers) => change({ severalPayers })}
      />
      <DateField label="Date" value={draft.date} onChange={(date) => change({ date })} />
      <Chips
        label="Category"
        options={CATEGORY_OPTIONS}
        selected={[draft.category]}
        onPress={(category) => change({ category })}
      />
      <TextField
        label="Note (optional)"
        icon="note-text-outline"
        value={draft.note}
        onChangeText={(note) => change({ note })}
        maxLength={500}
        multiline
      />
      <TextField
        label="Tags (optional, separated by commas)"
        icon="tag-outline"
        value={draft.tags}
        onChangeText={(tags) => change({ tags })}
        autoCapitalize="none"
      />
      {head && (
        <>
          <TextField
            label="Why are you changing it?"
            hint="The others can see this."
            value={reason}
            onChangeText={setReason}
            maxLength={300}
          />
          <AppText variant="caption" color="textMuted">
            The earlier version stays in the history. Payments do not change, but balances do.
          </AppText>
        </>
      )}
      <Failure message={failure} />
      <Button
        icon="check"
        label={head ? 'Save change' : 'Save'}
        busy={busy}
        onPress={() => void save()}
      />
    </Screen>
  );
}
