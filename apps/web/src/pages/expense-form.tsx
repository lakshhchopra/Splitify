import { ChevronRight, Users } from 'lucide-react';
import { useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router';

import {
  CATEGORIES,
  CATEGORY_IDS,
  MAX_YEARS_BACK,
  addDays,
  addYears,
  formatDay,
  parseAmount,
  parsePaid,
  splitValueText,
  type Category,
  type CommandInput,
  type ExpenseRecord,
} from '@domain';

import { useGroup, useMe, type GroupView } from '../data/groups';
import { useToday } from '../data/hooks';
import { useLive, watchDoc } from '../data/live';
import { calculateSplit, plainAmount, type SplitDraft, rupees } from '../data/split';
import { suggestCategory } from '../data/suggest';
import { useCommand } from '../data/use-command';
import { AmountInput } from '../ui/amount';
import { CategoryTile } from '../ui/category';
import { Page } from '../ui/page';
import { Avatar, Button, Empty, Field, Item, Loading, Money, Problem } from '../ui/parts';
import { ReasonSheet, Sheet } from '../ui/sheet';
import { SplitEditor, type Choice } from '../ui/split';
import { toast } from '../ui/toast';

/** Each payer with the text of their amount. One payer with an empty text paid everything. */
type Payers = Readonly<Record<string, string>>;

const singlePayer = (payers: Payers): string | null => {
  const ids = Object.keys(payers);
  return ids.length === 1 && payers[ids[0] ?? ''] === '' ? (ids[0] ?? null) : null;
};

function startPayers(record: ExpenseRecord | null, uid: string): Payers {
  if (!record) return { [uid]: '' };
  const entries = Object.entries(record.paid);
  return entries.length === 1
    ? { [entries[0]?.[0] ?? uid]: '' }
    : Object.fromEntries(entries.map(([id, paise]) => [id, plainAmount(paise)]));
}

function PayerSheet({
  people,
  total,
  payers,
  onChange,
  onClose,
}: {
  people: readonly Choice[];
  total: number | null;
  payers: Payers;
  onChange: (payers: Payers) => void;
  onClose: () => void;
}) {
  const single = singlePayer(payers);
  const [several, setSeveral] = useState(single === null);
  const paid = total !== null && several ? parsePaid(total, payers) : null;

  return (
    <Sheet title="Who paid?" onClose={onClose}>
      {(close) => (
        <>
          <div className="card">
            {people.map(({ id, label, name }) =>
              several ? (
                <label key={id} className="item">
                  <Avatar id={id} name={name} />
                  <span className="grow strong ellipsis">{label}</span>
                  <input
                    className="value-input"
                    aria-label={`Amount paid by ${label}`}
                    inputMode="decimal"
                    placeholder="0"
                    value={payers[id] ?? ''}
                    onChange={(event) => onChange({ ...payers, [id]: event.target.value })}
                  />
                </label>
              ) : (
                <Item
                  key={id}
                  start={<Avatar id={id} name={name} />}
                  title={label}
                  end={single === id ? <span className="owed strong">✓</span> : undefined}
                  onClick={() => {
                    onChange({ [id]: '' });
                    close();
                  }}
                />
              ),
            )}
          </div>
          {several && <Problem>{paid && !paid.ok ? paid.message : null}</Problem>}
          {several ? (
            <>
              <Button wide onClick={close} disabled={paid !== null && !paid.ok}>
                Done
              </Button>
              <Button
                look="neutral"
                wide
                onClick={() => {
                  onChange({ [people[0]?.id ?? '']: '' });
                  setSeveral(false);
                }}
              >
                One person paid
              </Button>
            </>
          ) : (
            <Button
              look="neutral"
              wide
              onClick={() => {
                onChange(single && total !== null ? { [single]: plainAmount(total) } : {});
                setSeveral(true);
              }}
            >
              Several people paid
            </Button>
          )}
        </>
      )}
    </Sheet>
  );
}

function CategorySheet({
  value,
  onChange,
  onClose,
}: {
  value: Category;
  onChange: (category: Category) => void;
  onClose: () => void;
}) {
  return (
    <Sheet title="Category" onClose={onClose}>
      {(close) => (
        <div className="choices" role="radiogroup" aria-label="Category">
          {CATEGORY_IDS.map((id) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={id === value}
              className="choice"
              onClick={() => {
                onChange(id);
                close();
              }}
            >
              <CategoryTile category={id} />
              {CATEGORIES[id]}
            </button>
          ))}
        </div>
      )}
    </Sheet>
  );
}

interface FormProps {
  readonly view: GroupView;
  /** The expense that is being edited. */
  readonly original: ExpenseRecord | null;
  /** An earlier expense to start from. */
  readonly copy: ExpenseRecord | null;
  readonly recordId: string | undefined;
}

function Form({ view, original, copy, recordId }: FormProps) {
  const { uid } = useMe();
  const today = useToday();
  const navigate = useNavigate();
  const from = original ?? copy;

  // New expenses have the people who are here now. An edit may keep people who have left.
  const carried = original
    ? new Set([...Object.keys(original.paid), ...Object.keys(original.shares)])
    : new Set<string>();
  const ids = [
    ...view.active.map(({ id }) => id),
    ...[...carried].filter((id) => !view.active.some((member) => member.id === id)),
  ];
  const people: Choice[] = ids.map((id) => ({
    id,
    name: view.fullName(id),
    label: view.nameOf(id),
  }));
  const here = (id: string) => ids.includes(id);

  const [amount, setAmount] = useState(from ? plainAmount(from.total) : '');
  const [description, setDescription] = useState(from?.description ?? '');
  const [chosen, setCategory] = useState<Category | null>(from?.category ?? null);
  const [occurredOn, setDate] = useState(original?.occurredOn ?? today);
  const [note, setNote] = useState(from?.note ?? '');
  const [tags, setTags] = useState(from?.tags.join(', ') ?? '');
  const [payers, setPayers] = useState<Payers>(() => {
    const start = startPayers(from, uid);
    return Object.keys(start).every(here) ? start : { [uid]: '' };
  });
  const [edited, setSplit] = useState<SplitDraft | null>(() =>
    from
      ? {
          method: from.splitMethod,
          participants: Object.keys(from.splitInput).filter(here),
          texts: Object.fromEntries(
            Object.entries(from.splitInput).map(([id, value]) => [
              id,
              splitValueText(from.splitMethod, value),
            ]),
          ),
        }
      : null,
  );
  // Until someone changes it, "who was there" is everyone, also a person who joins just now.
  const split: SplitDraft = edited ?? {
    method: 'equal',
    participants: view.active.map(({ id }) => id),
    texts: {},
  };
  const [sheet, setSheet] = useState<'payer' | 'category' | 'reason' | null>(null);
  const { busy, problem, setProblem, run } = useCommand();

  const category = chosen ?? suggestCategory(description) ?? 'other';
  const parsed = amount ? parseAmount(amount) : null;
  const total = parsed?.ok ? parsed.value : null;
  const result = calculateSplit(total, split);
  const only = singlePayer(payers);
  const paid =
    total === null
      ? null
      : only !== null
        ? ({ ok: true, value: { [only]: total } } as const)
        : parsePaid(total, payers);
  const tagList = tags
    .split(',')
    .map((tag) => tag.trim().toLowerCase())
    .filter(Boolean);

  const live = parsed && !parsed.ok ? parsed.message : !result.ok ? result.message : null;

  const build = (): CommandInput<'createExpense'> | null => {
    const fail = (message: string) => {
      setProblem(message);
      return null;
    };
    if (total === null) return fail(parsed && !parsed.ok ? parsed.message : 'Enter an amount.');
    if (!description.trim()) return fail('Say what it was for.');
    if (!result.ok) return fail(result.message);
    if (!paid?.ok) return fail(paid?.message ?? 'Choose who paid.');
    if (tagList.length > 5 || tagList.some((tag) => tag.length > 30)) {
      return fail('Use up to 5 tags, each up to 30 characters.');
    }
    return {
      groupId: view.id,
      total,
      description: description.trim(),
      note: note.trim(),
      category,
      tags: tagList,
      occurredOn,
      splitMethod: split.method,
      splitInput: result.value.values,
      paid: paid.value,
    };
  };

  const save = async () => {
    const payload = build();
    if (!payload) return;
    if (original) return setSheet('reason');
    const done = await run('createExpense', payload, {
      label: payload.description,
      amount: payload.total,
    });
    if (done.status === 'failed') return;
    toast(
      done.status === 'queued'
        ? 'Saved on this device. It is sent when you are online.'
        : `Added ${payload.description}`,
    );
    void navigate(`/groups/${view.id}`, { replace: true, viewTransition: true });
  };

  const shares = result.ok ? result.value.shares : null;
  const amounts = shares ? [...shares.values()] : [];
  const evenly = amounts.length > 0 && Math.max(...amounts) - Math.min(...amounts) <= 1;

  return (
    <>
      <form
        className="stack"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <AmountInput label="Amount" value={amount} onChange={setAmount} autoFocus={!from} />

        <div className="card">
          <Field
            label="What for?"
            placeholder="Dinner, milk, electricity…"
            value={description}
            maxLength={200}
            enterKeyHint="done"
            onChange={(event) => setDescription(event.target.value)}
          />
          <Item
            start={<CategoryTile category={category} />}
            title={CATEGORIES[category]}
            detail="Category"
            onClick={() => setSheet('category')}
            chevron
          />
          <Item
            start={<Avatar id={only ?? uid} name={view.fullName(only ?? uid)} />}
            title={
              only !== null
                ? `Paid by ${view.nameOf(only).replace(/^You$/, 'you')}`
                : `${Object.values(payers).filter((text) => text.trim() !== '').length} people paid`
            }
            detail="Tap to change"
            onClick={() => setSheet('payer')}
            chevron
          />
        </div>

        <div className="card">
          <Field
            label={`Date · ${formatDay(occurredOn, today)}`}
            type="date"
            // Old bills are welcome.
            min={addYears(today, -MAX_YEARS_BACK)}
            max={addDays(today, 1)}
            value={occurredOn}
            onChange={(event) => setDate(event.target.value || today)}
          />
        </div>

        <SplitEditor
          people={people}
          total={total}
          value={split}
          result={result.ok ? result.value : null}
          onChange={setSplit}
        />

        <details>
          <summary className="strong owed" style={{ padding: '8px 6px', cursor: 'pointer' }}>
            Note and tags <ChevronRight size={16} aria-hidden style={{ verticalAlign: -3 }} />
          </summary>
          <div className="card">
            <Field
              label="Note"
              value={note}
              maxLength={500}
              onChange={(event) => setNote(event.target.value)}
            />
            <Field
              label="Tags, separated by commas"
              value={tags}
              onChange={(event) => setTags(event.target.value)}
            />
          </div>
        </details>

        <div className="save-bar">
          <Problem>{problem ?? live}</Problem>
          <p className="small muted center" aria-live="polite">
            {shares && evenly ? (
              <>
                <Money paise={amounts[0] ?? 0} className="strong" /> each · {amounts.length}{' '}
                {amounts.length === 1 ? 'person' : 'people'}
              </>
            ) : shares ? (
              `${amounts.length} people`
            ) : (
              'Only the people who were there pay.'
            )}
          </p>
          <Button type="submit" wide busy={busy}>
            {original ? 'Save changes' : total ? `Add ${rupees(total)}` : 'Add expense'}
          </Button>
        </div>
      </form>
      {/* Outside the form: one of them has a form of its own. */}
      {sheet === 'payer' && (
        <PayerSheet
          people={people}
          total={total}
          payers={payers}
          onChange={setPayers}
          onClose={() => setSheet(null)}
        />
      )}
      {sheet === 'category' && (
        <CategorySheet value={category} onChange={setCategory} onClose={() => setSheet(null)} />
      )}
      {sheet === 'reason' && original && recordId && (
        <ReasonSheet
          title="Save changes"
          message="Everyone in the group sees that this was changed, and why."
          confirm="Save changes"
          suggestions={['Wrong amount', 'Wrong people', 'Wrong date', 'Typing mistake']}
          busy={busy}
          problem={problem}
          onClose={() => setSheet(null)}
          onConfirm={async (reason) => {
            const payload = build();
            if (!payload) return false;
            const done = await run('reviseExpense', {
              ...payload,
              recordId,
              expectedHeadId: original.headId,
              reason,
            });
            if (done.status !== 'done') return false;
            toast('Saved');
            void navigate(`/groups/${view.id}/records/${recordId}`, { replace: true });
            return true;
          }}
        />
      )}
    </>
  );
}

export function ExpenseForm() {
  const { groupId = '', recordId } = useParams();
  const view = useGroup(groupId);
  const copyOf = (useLocation().state as { copyOf?: string } | null)?.copyOf;
  const source = recordId ?? copyOf;
  const record = useLive(
    source ? watchDoc<ExpenseRecord>(`groups/${groupId}/records/${source}`) : null,
  );
  const title = recordId ? 'Edit expense' : 'Add expense';
  const back = `/groups/${groupId}`;
  const loading = view === undefined || (source && record.data === undefined && !record.error);

  return (
    <Page title={title} back={back} head={false}>
      {loading ? (
        <Loading />
      ) : view === null || (recordId && record.data?.status !== 'active') ? (
        <Empty icon={Users} title="This cannot be changed">
          It may have been deleted, or you are no longer in the group.
        </Empty>
      ) : view.group.status === 'archived' ? (
        <Empty icon={Users} title="This group is archived">
          Nothing can be added while it is archived.
        </Empty>
      ) : (
        <Form
          key={source ?? 'new'}
          view={view}
          original={recordId ? (record.data ?? null) : null}
          copy={recordId ? null : (record.data ?? null)}
          recordId={recordId}
        />
      )}
    </Page>
  );
}
