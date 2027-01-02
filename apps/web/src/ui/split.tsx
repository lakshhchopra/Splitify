import type { SplitMethod } from '@domain';

import { equalAmounts, startTexts, type SplitDraft, type SplitResult } from '../data/split';

import { Avatar, Money, Segments } from './parts';

export interface Choice {
  readonly id: string;
  /** The name in the list, "You" for me. */
  readonly label: string;
  readonly name: string;
}

const METHODS: readonly (readonly [SplitMethod, string])[] = [
  ['equal', 'Equal'],
  ['exact', 'Amounts'],
  ['percentage', '%'],
  ['shares', 'Shares'],
  ['custom', '+ / −'],
];

const HINTS: Record<SplitMethod, string> = {
  equal: '',
  exact: 'What each person pays.',
  percentage: 'Each person’s part. Together they make 100.',
  shares: 'For example 2 for someone who had twice as much.',
  custom: 'Extra or less for one person. The rest is split equally.',
};

interface SplitEditorProps {
  readonly people: readonly Choice[];
  readonly total: number | null;
  readonly value: SplitDraft;
  readonly result: SplitResult | null;
  readonly onChange: (value: SplitDraft) => void;
  /** The amount changes every time, so no method with fixed amounts can work. */
  readonly changing?: boolean;
}

/** "Who was there?" and how much each of them pays. */
export function SplitEditor(props: SplitEditorProps) {
  const { people, total, value, result, onChange, changing = false } = props;
  const methods = changing
    ? METHODS.filter(([key]) => key !== 'exact' && key !== 'custom')
    : METHODS;
  const { method, participants, texts } = value;
  const chosen = new Set(participants);
  const everyone = participants.length === people.length;
  /** Keeps the order of the list, whatever order people are tapped in. */
  const inOrder = (ids: ReadonlySet<string>) =>
    people.filter(({ id }) => ids.has(id)).map(({ id }) => id);

  const toggle = (id: string) => {
    const next = new Set(chosen);
    if (!next.delete(id)) next.add(id);
    const added = next.has(id) && method === 'shares' ? { [id]: '1' } : {};
    onChange({ ...value, participants: inOrder(next), texts: { ...texts, ...added } });
  };

  const choose = (next: SplitMethod) =>
    onChange({
      ...value,
      method: next,
      texts:
        next === 'exact' && total !== null && participants.length > 0
          ? equalAmounts(total, participants)
          : startTexts(next, participants),
    });

  return (
    <div className="stack">
      <div className="card pad">
        <div className="spread">
          <span className="strong">Who was there?</span>
          <button
            type="button"
            className="small strong owed"
            onClick={() =>
              onChange({ ...value, participants: everyone ? [] : people.map(({ id }) => id) })
            }
          >
            {everyone ? 'Clear' : 'Everyone'}
          </button>
        </div>
        <div className="people" style={{ marginTop: 6 }}>
          {people.map(({ id, label, name }) => (
            <button
              key={id}
              type="button"
              className="person"
              aria-pressed={chosen.has(id)}
              onClick={() => toggle(id)}
            >
              <Avatar id={id} name={name} size={50} />
              <span className="ellipsis">{label}</span>
              <small>
                {!chosen.has(id) ? (
                  'was away'
                ) : result?.shares ? (
                  <Money paise={result.shares.get(id) ?? 0} />
                ) : (
                  'pays'
                )}
              </small>
            </button>
          ))}
        </div>
      </div>

      <Segments label="How to split" options={methods} value={method} onChange={choose} />

      {method !== 'equal' && participants.length > 0 && (
        <>
          <p className="small muted" style={{ padding: '0 6px' }}>
            {HINTS[method]}
          </p>
          <div className="card">
            {people
              .filter(({ id }) => chosen.has(id))
              .map(({ id, label, name }) => (
                <label key={id} className="item">
                  <Avatar id={id} name={name} />
                  <span className="grow">
                    <span className="strong ellipsis" style={{ display: 'block' }}>
                      {label}
                    </span>
                    {result?.shares && method !== 'exact' && (
                      <span className="small muted">
                        pays <Money paise={result.shares.get(id) ?? 0} />
                      </span>
                    )}
                  </span>
                  <input
                    className="value-input"
                    aria-label={`${METHODS.find(([key]) => key === method)?.[1]} for ${label}`}
                    inputMode={method === 'custom' ? 'text' : 'decimal'}
                    placeholder={method === 'percentage' ? '0 %' : '0'}
                    value={texts[id] ?? ''}
                    onChange={(event) =>
                      onChange({ ...value, texts: { ...texts, [id]: event.target.value } })
                    }
                  />
                </label>
              ))}
          </div>
        </>
      )}
    </div>
  );
}
