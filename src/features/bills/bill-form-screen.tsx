import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';

import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { AmountField, Chips, DateField, TextField } from '@/components/form';
import { Header } from '@/components/layout';
import { Screen } from '@/components/screen';
import { Failure } from '@/components/state-views';
import { useGoBack } from '@/components/use-go-back';
import { toIsoDate } from '@/domain/dates';
import { amountText, parseAmount, previewShares } from '@/domain/entry';
import type { Category, Template } from '@/domain/records';
import { activeMembers, personName } from '@/domain/views';
import { confirm } from '@/features/confirm';
import { MissingScreen } from '@/features/data/missing-screen';
import { useCommand } from '@/features/data/use-command';
import { CATEGORY_OPTIONS } from '@/features/expenses/expense-form-screen';
import { SplitEditor, draftFromValues, readSplit } from '@/features/expenses/split-editor';
import { useGroup } from '@/features/groups/use-group';

const MODES = [
  { value: 'fixed', label: 'Same every month' },
  { value: 'variable', label: 'Different every month' },
] as const;

/** Without a known amount, only these methods can describe a split. */
const VARIABLE_METHODS = ['equal', 'percentage', 'shares'] as const;

export function BillFormScreen() {
  const { template: id } = useLocalSearchParams<{ template?: string }>();
  const context = useGroup();
  const template = context?.snapshot.templates.find((t) => t.id === id);
  if (context === null || (id !== undefined && template === undefined)) return <MissingScreen />;
  return <BillForm key={template?.version} template={template} />;
}

function BillForm({ template }: { readonly template?: Template }) {
  const goBack = useGoBack();
  const context = useGroup();
  const { busy, failure, setFailure, run } = useCommand();
  const [name, setName] = useState(template?.name ?? '');
  const [mode, setMode] = useState<Template['mode']>(template?.mode ?? 'fixed');
  const [amount, setAmount] = useState(
    template?.amount_minor ? amountText(template.amount_minor) : '',
  );
  const [payer, setPayer] = useState(template?.payer_id ?? context?.me ?? '');
  const [category, setCategory] = useState((template?.category ?? 'rent') as Category);
  const [day, setDay] = useState(String(template?.day_of_month ?? 1));
  const [startsOn, setStartsOn] = useState(() => template?.starts_on ?? toIsoDate(Date.now()));
  const [split, setSplit] = useState(() =>
    template
      ? draftFromValues(template.split_method, template.split_values)
      : {
          method: 'equal' as const,
          participants: context ? activeMembers(context.snapshot, context.group.id) : [],
          texts: {},
        },
  );
  if (context === null) return <MissingScreen />;
  const { group, snapshot } = context;
  const members = activeMembers(snapshot, group.id);
  const people = members.map((id) => ({ id, name: personName(snapshot, id) }));
  const fixed = mode === 'fixed';
  const total = parseAmount(amount);

  const changeMode = (next: Template['mode']) => {
    setMode(next);
    if (next === 'variable' && (split.method === 'exact' || split.method === 'custom')) {
      setSplit({ ...split, method: 'equal', texts: {} });
    }
  };

  const save = async () => {
    if (name.trim() === '') return setFailure('Enter a name for the bill.');
    if (fixed && !total.ok) return setFailure(total.message);
    if (!/^([1-9]|[12]\d|3[01])$/.test(day.trim())) {
      return setFailure('The day must be a number from 1 to 31.');
    }
    // Someone who has left since is not shown, and is removed from the bill by saving it.
    const current = {
      ...split,
      participants: split.participants.filter((p) => members.includes(p)),
    };
    if (!members.includes(payer)) return setFailure('Choose who pays the bill.');
    const values = readSplit(current);
    if (!values.ok) return setFailure(values.message);
    // A sample amount is enough to check percentages and shares.
    const sample = fixed && total.ok ? total.value : 10_000;
    const shares = previewShares(sample, current.method, values.value);
    if (!shares.ok) return setFailure(shares.message);

    const result = await run('save_template', {
      group_id: group.id,
      ...(template && { template_id: template.id, expected_version: template.version }),
      name: name.trim(),
      mode,
      amount: fixed && total.ok ? total.value : null,
      payer_id: payer,
      category,
      split_method: current.method,
      split_values: values.value,
      day_of_month: Number(day),
      starts_on: startsOn,
      ends_on: template?.ends_on ?? null,
    });
    if (result !== null) goBack();
  };

  return (
    <Screen>
      <Header title={template ? template.name : 'New monthly bill'} />
      <TextField
        label="Name"
        placeholder="For example Rent"
        value={name}
        onChangeText={setName}
        maxLength={60}
      />
      <Chips label="Amount" options={MODES} selected={[mode]} onPress={changeMode} />
      {fixed ? (
        <AmountField label="Amount every month (₹)" value={amount} onChangeText={setAmount} />
      ) : (
        <AppText variant="caption" color="textMuted">
          On the due day, the app asks for the amount of that month.
        </AppText>
      )}
      <TextField
        label="Day of the month"
        hint="In a shorter month, day 31 means the last day."
        value={day}
        onChangeText={setDay}
        keyboardType="number-pad"
        maxLength={2}
      />
      {!template && <DateField label="Starts on" value={startsOn} onChange={setStartsOn} />}
      <Chips
        label="Paid by"
        options={people.map(({ id, name: label }) => ({ value: id, label }))}
        selected={[payer]}
        onPress={setPayer}
      />
      <SplitEditor
        people={people}
        draft={split}
        onChange={setSplit}
        total={fixed && total.ok ? total.value : null}
        {...(!fixed && { methods: VARIABLE_METHODS })}
      />
      <Chips
        label="Category"
        options={CATEGORY_OPTIONS}
        selected={[category]}
        onPress={setCategory}
      />
      <Failure message={failure} />
      <Button label="Save bill" busy={busy} onPress={() => void save()} />
      {template && <BillState template={template} />}
    </Screen>
  );
}

function BillState({ template }: { readonly template: Template }) {
  const goBack = useGoBack();
  const { busy, failure, run } = useCommand();
  const setState = (state: Template['state']) =>
    run('set_template_state', {
      template_id: template.id,
      state,
      expected_version: template.version,
    });
  const end = async () => {
    const sure = await confirm(
      'End this bill?',
      'No more expenses are created from it. This cannot be undone.',
      'End bill',
    );
    if (sure && (await setState('ended')) !== null) goBack();
  };
  const paused = template.state === 'paused';
  return (
    <>
      <Failure message={failure} />
      <Button
        label={paused ? 'Continue this bill' : 'Pause this bill'}
        variant="secondary"
        busy={busy}
        onPress={() => void setState(paused ? 'active' : 'paused')}
      />
      <Button label="End this bill" variant="secondary" busy={busy} onPress={() => void end()} />
    </>
  );
}
