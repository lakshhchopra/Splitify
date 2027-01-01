import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';

import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { Chips, DateField, LargeAmountField, TextField } from '@/components/form';
import { Notice } from '@/components/layout';
import { Screen } from '@/components/screen';
import { Failure } from '@/components/state-views';
import { useGoBack } from '@/components/use-go-back';
import { toIsoDate } from '@/domain/dates';
import { parseAmount } from '@/domain/entry';
import type { Category, Debt } from '@/domain/records';
import { personName } from '@/domain/views';
import { useSnapshot } from '@/features/data/data-context';
import { useCommand } from '@/features/data/use-command';
import { CATEGORY_OPTIONS } from '@/features/category-icons';

const DIRECTIONS = [
  { value: 'lent', label: 'They owe me', icon: 'arrow-bottom-left' },
  { value: 'borrowed', label: 'I owe them', icon: 'arrow-top-right' },
] as const;
const KINDS = [
  { value: 'loan', label: 'Money was lent' },
  { value: 'on_behalf', label: 'Something was paid for the other' },
] as const;

/** A debt between two people. No group sees it. */
export function DebtFormScreen() {
  const { person: startPerson } = useLocalSearchParams<{ person?: string }>();
  const goBack = useGoBack();
  const snapshot = useSnapshot();
  const { busy, failure, setFailure, run } = useCommand();
  const [person, setPerson] = useState(startPerson ?? null);
  const [direction, setDirection] = useState<'lent' | 'borrowed'>('lent');
  const [kind, setKind] = useState<Debt['kind']>('loan');
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<Category>('other');
  const [date, setDate] = useState(() => toIsoDate(Date.now()));

  const activeGroups = new Set(
    snapshot.groups.filter((g) => g.status === 'active').map((g) => g.id),
  );
  const people = new Set(
    snapshot.members
      .filter((m) => m.status === 'active' && activeGroups.has(m.group_id))
      .map((m) => m.person_id)
      .filter((id) => id !== snapshot.me),
  );

  const save = async () => {
    if (person === null || !people.has(person)) return setFailure('Choose a person.');
    const parsed = parseAmount(amount);
    if (!parsed.ok) return setFailure(parsed.message);
    if (description.trim() === '') return setFailure('Enter what this is for.');
    const me = snapshot.me ?? '';
    const result = await run('create_debt', {
      lender_id: direction === 'lent' ? me : person,
      borrower_id: direction === 'lent' ? person : me,
      amount: parsed.value,
      kind,
      description: description.trim(),
      category: kind === 'on_behalf' ? category : 'other',
      occurred_on: date,
    });
    if (result !== null) goBack();
  };

  return (
    <Screen title="Personal debt">
      <Notice icon="lock-outline">
        Only you and the other person can see this. It is not part of any group.
      </Notice>
      {people.size === 0 ? (
        <AppText>You can add a personal debt with someone who is in a group with you.</AppText>
      ) : (
        <>
          <Chips
            label="With"
            options={[...people].map((id) => ({
              value: id,
              label: personName(snapshot, id),
              personId: id,
            }))}
            selected={person === null ? [] : [person]}
            onPress={setPerson}
          />
          <Chips
            label="Who owes"
            options={DIRECTIONS}
            selected={[direction]}
            onPress={setDirection}
          />
          <LargeAmountField label="Amount (₹)" value={amount} onChangeText={setAmount} />
          <TextField
            label="What is it for?"
            value={description}
            onChangeText={setDescription}
            maxLength={200}
          />
          <Chips label="Why" options={KINDS} selected={[kind]} onPress={setKind} />
          {kind === 'on_behalf' && (
            <Chips
              label="Category"
              options={CATEGORY_OPTIONS}
              selected={[category]}
              onPress={setCategory}
            />
          )}
          <DateField label="Date" value={date} onChange={setDate} />
          <Failure message={failure} />
          <Button icon="check" label="Save debt" busy={busy} onPress={() => void save()} />
        </>
      )}
    </Screen>
  );
}
