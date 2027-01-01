import { Chips, TextField } from '@/components/form';
import type { IconName } from '@/components/icon';
import { Notice, Row, Section } from '@/components/layout';
import type { Paise } from '@/domain/accounting';
import { parseSplit, previewShares, splitValueText, type Parsed } from '@/domain/entry';
import { SPLIT_METHODS, type SplitMethod } from '@/domain/records';
import { rupees } from '@/features/format';

export interface SplitDraft {
  readonly method: SplitMethod;
  readonly participants: readonly string[];
  /** What was typed for each person. Its meaning depends on the method. */
  readonly texts: Readonly<Record<string, string>>;
}

const METHOD_LABELS: Record<SplitMethod, string> = {
  equal: 'Equally',
  exact: 'Exact amounts',
  percentage: 'Percentages',
  shares: 'Shares',
  custom: 'Equal, with adjustments',
};

const METHOD_ICONS: Record<SplitMethod, IconName> = {
  equal: 'equal',
  exact: 'currency-inr',
  percentage: 'percent-outline',
  shares: 'chart-pie',
  custom: 'plus-minus-variant',
};

const VALUE_LABELS: Record<Exclude<SplitMethod, 'equal'>, string> = {
  exact: 'amount',
  percentage: 'percent',
  shares: 'shares',
  custom: 'extra (+) or less (-)',
};

export function draftFromValues(
  method: SplitMethod,
  values: Readonly<Record<string, number>>,
): SplitDraft {
  return {
    method,
    participants: Object.keys(values),
    texts: Object.fromEntries(
      Object.entries(values).map(([id, value]) => [id, splitValueText(method, value)]),
    ),
  };
}

export const readSplit = (draft: SplitDraft): Parsed<Record<string, number>> =>
  parseSplit(draft.method, draft.participants, draft.texts);

interface SplitEditorProps {
  readonly people: readonly { readonly id: string; readonly name: string }[];
  readonly draft: SplitDraft;
  readonly onChange: (draft: SplitDraft) => void;
  /** Null while no valid amount was entered. */
  readonly total: Paise | null;
  readonly methods?: readonly SplitMethod[];
}

export function SplitEditor({
  people,
  draft,
  onChange,
  total,
  methods = SPLIT_METHODS,
}: SplitEditorProps) {
  const { method, participants, texts } = draft;
  const toggle = (id: string) =>
    onChange({
      ...draft,
      participants: participants.includes(id)
        ? participants.filter((other) => other !== id)
        : [...participants, id],
      texts: { ...texts, [id]: texts[id] ?? startText(method) },
    });
  const changeMethod = (next: SplitMethod) => {
    if (next === method) return;
    const start = participants.map((id) => [id, startText(next)]);
    onChange({ ...draft, method: next, texts: Object.fromEntries(start) });
  };
  const values = readSplit(draft);
  const shares = total !== null && values.ok ? previewShares(total, method, values.value) : null;

  return (
    <>
      <Chips
        multiple
        label="Who took part"
        options={people.map(({ id, name }) => ({ value: id, label: name, personId: id }))}
        selected={participants}
        onPress={toggle}
      />
      <Chips
        label="Split"
        options={methods.map((value) => ({
          value,
          label: METHOD_LABELS[value],
          icon: METHOD_ICONS[value],
        }))}
        selected={[method]}
        onPress={changeMethod}
      />
      {method !== 'equal' &&
        people
          .filter(({ id }) => participants.includes(id))
          .map(({ id, name }) => (
            <TextField
              key={id}
              label={`${name}: ${VALUE_LABELS[method]}`}
              // The number keyboard of some phones has no minus key.
              keyboardType={method === 'custom' ? 'numbers-and-punctuation' : 'decimal-pad'}
              value={texts[id] ?? ''}
              onChangeText={(text) => onChange({ ...draft, texts: { ...texts, [id]: text } })}
            />
          ))}
      {!values.ok && <Notice icon="information-outline">{values.message}</Notice>}
      {shares !== null && !shares.ok && (
        <Notice icon="information-outline">{shares.message}</Notice>
      )}
      {shares !== null && shares.ok && (
        <Section title="Each person pays">
          {people
            .filter(({ id }) => shares.value.has(id))
            .map(({ id, name }) => (
              <Row
                key={id}
                person={{ id, name }}
                title={name}
                value={rupees(shares.value.get(id) ?? 0)}
              />
            ))}
        </Section>
      )}
    </>
  );
}

const startText = (method: SplitMethod) => (method === 'shares' ? '1' : '');
