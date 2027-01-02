import { CalendarClock, Pause, Play, Plus, Repeat2 } from 'lucide-react';
import { useState } from 'react';

import {
  CATEGORIES,
  CATEGORY_IDS,
  addYears,
  formatDate,
  isAllowed,
  parseAmount,
  splitValueText,
  type Category,
  type Template,
} from '@domain';

import {
  useTemplates,
  useWaitingBills,
  useMe,
  type GroupView,
  type WaitingBill,
} from '../data/groups';
import { useToday } from '../data/hooks';
import type { WithId } from '../data/live';
import { calculateSplit, plainAmount, type SplitDraft } from '../data/split';
import { useCommand } from '../data/use-command';
import { AmountInput } from '../ui/amount';
import { CategoryTile } from '../ui/category';
import {
  Button,
  Chips,
  Empty,
  Field,
  IconTile,
  Item,
  Money,
  Problem,
  Section,
  Segments,
} from '../ui/parts';
import { ReasonSheet, Sheet } from '../ui/sheet';
import { SplitEditor } from '../ui/split';

const CATEGORY_CHOICES = CATEGORY_IDS.map((id) => [id, CATEGORIES[id]] as const);

function BillSheet({
  view,
  bill,
  onClose,
}: {
  view: GroupView;
  bill: WithId<Template> | null;
  onClose: () => void;
}) {
  const { uid } = useMe();
  const today = useToday();
  const [name, setName] = useState(bill?.name ?? '');
  const [mode, setMode] = useState<'fixed' | 'variable'>(bill?.mode ?? 'fixed');
  const [amount, setAmount] = useState(bill?.amount ? plainAmount(bill.amount) : '');
  const [category, setCategory] = useState<Category>(bill?.category ?? 'rent');
  const [payer, setPayer] = useState(bill?.payerId ?? uid);
  const [day, setDay] = useState(String(bill?.dayOfMonth ?? Number(today.slice(8))));
  const [startsOn, setStartsOn] = useState(bill?.startsOn ?? today);
  const [endsOn, setEndsOn] = useState(bill?.endsOn ?? '');
  const people = view.active.map(({ id, displayName }) => ({
    id,
    name: displayName,
    label: view.nameOf(id),
  }));
  const [edited, setSplit] = useState<SplitDraft | null>(() =>
    bill
      ? {
          method: bill.splitMethod,
          participants: Object.keys(bill.splitInput).filter((id) =>
            view.active.some((member) => member.id === id),
          ),
          texts: Object.fromEntries(
            Object.entries(bill.splitInput).map(([id, value]) => [
              id,
              splitValueText(bill.splitMethod, value),
            ]),
          ),
        }
      : null,
  );
  const split: SplitDraft = edited ?? {
    method: 'equal',
    participants: people.map(({ id }) => id),
    texts: {},
  };
  const { busy, problem, setProblem, run } = useCommand();

  const total = amount ? parseAmount(amount) : null;
  const known = total?.ok ? total.value : null;
  // A bill with a changing amount is checked with an example amount.
  const result = calculateSplit(known ?? (mode === 'variable' ? 100_000 : null), split);

  const save = async (close: () => void) => {
    if (!name.trim()) return setProblem('Give the bill a name.');
    if (total && !total.ok) return setProblem(total.message);
    if (mode === 'fixed' && known === null) return setProblem('Enter the amount.');
    const dayOfMonth = Number(day);
    if (!Number.isInteger(dayOfMonth) || dayOfMonth < 1 || dayOfMonth > 31) {
      return setProblem('The day of the month is from 1 to 31.');
    }
    if (endsOn && endsOn < startsOn) return setProblem('The end is before the start.');
    if (!result.ok) return setProblem(result.message);
    const done = await run('saveTemplate', {
      groupId: view.id,
      name,
      mode,
      amount: known,
      category,
      payerId: payer,
      splitMethod: split.method,
      splitInput: result.value.values,
      dayOfMonth,
      startsOn,
      endsOn: endsOn || null,
      templateId: bill?.id ?? null,
      expectedVersion: bill?.version ?? null,
    });
    if (done.status === 'done') close();
  };

  const setState = async (state: 'active' | 'paused' | 'ended', close: () => void) => {
    if (!bill) return;
    const done = await run('setTemplateState', { groupId: view.id, templateId: bill.id, state });
    if (done.status === 'done') close();
  };

  return (
    <Sheet title={bill ? 'Monthly bill' : 'New monthly bill'} onClose={onClose}>
      {(close) => (
        <>
          <div className="card">
            <Field
              label="Name"
              placeholder="Rent, Wi-Fi, maid…"
              value={name}
              maxLength={60}
              onChange={(event) => setName(event.target.value)}
            />
          </div>
          <Segments
            label="Amount"
            options={[
              ['fixed', 'Same every month'],
              ['variable', 'Changes'],
            ]}
            value={mode}
            onChange={(next) => {
              setMode(next);
              if (next === 'variable' && (split.method === 'exact' || split.method === 'custom')) {
                setSplit({ ...split, method: 'equal', texts: {} });
              }
            }}
          />
          <AmountInput
            label={mode === 'fixed' ? 'Amount' : 'Usual amount (optional)'}
            value={amount}
            onChange={setAmount}
          />
          {mode === 'variable' && (
            <p className="small muted center">
              Each month someone enters the real amount before it is added.
            </p>
          )}
          <Section title="Category">
            <Chips
              label="Category"
              options={CATEGORY_CHOICES}
              value={category}
              onChange={setCategory}
            />
          </Section>
          <Section title="Who pays it">
            <Chips
              label="Paid by"
              options={people.map(({ id, label }) => [id, label] as const)}
              value={payer}
              onChange={setPayer}
            />
          </Section>
          <SplitEditor
            people={people}
            total={known}
            value={split}
            result={result.ok && known !== null ? result.value : null}
            onChange={setSplit}
            changing={mode === 'variable'}
          />
          <div className="card">
            <Field
              label="Day of the month"
              inputMode="numeric"
              value={day}
              onChange={(event) => setDay(event.target.value.replace(/\D/g, '').slice(0, 2))}
            />
            <Field
              label="First month"
              type="date"
              min={addYears(today, -2)}
              max={addYears(today, 2)}
              value={startsOn}
              onChange={(event) => setStartsOn(event.target.value || today)}
            />
            <Field
              label="Ends on (optional)"
              type="date"
              min={startsOn}
              value={endsOn}
              onChange={(event) => setEndsOn(event.target.value)}
            />
          </div>
          <Problem>{problem ?? (result.ok ? null : result.message)}</Problem>
          <Button wide busy={busy} onClick={() => void save(close)}>
            {bill ? 'Save bill' : 'Add bill'}
          </Button>
          {bill && bill.state !== 'ended' && (
            <div className="actions">
              <Button
                look="neutral"
                icon={bill.state === 'paused' ? Play : Pause}
                onClick={() => void setState(bill.state === 'paused' ? 'active' : 'paused', close)}
              >
                {bill.state === 'paused' ? 'Resume' : 'Pause'}
              </Button>
              <Button look="text-danger" onClick={() => void setState('ended', close)}>
                End bill
              </Button>
            </div>
          )}
        </>
      )}
    </Sheet>
  );
}

function WaitingSheet({
  view,
  bill,
  canSkip,
  onClose,
}: {
  view: GroupView;
  bill: WaitingBill;
  canSkip: boolean;
  onClose: () => void;
}) {
  const [amount, setAmount] = useState('');
  const [skipping, setSkipping] = useState(false);
  const { busy, problem, setProblem, run } = useCommand();

  if (skipping) {
    return (
      <ReasonSheet
        title="Skip this month"
        message={`${bill.name} of ${formatDate(bill.dueOn)} is not added.`}
        confirm="Skip it"
        suggestions={['Already paid', 'No bill this month']}
        busy={busy}
        problem={problem}
        onClose={onClose}
        onConfirm={async (reason) => {
          const done = await run('skipOccurrence', {
            groupId: view.id,
            occurrenceId: bill.id,
            reason,
          });
          return done.status === 'done';
        }}
      />
    );
  }
  return (
    <Sheet title={bill.name} onClose={onClose}>
      {(close) => (
        <>
          <p className="muted center">Due {formatDate(bill.dueOn)}</p>
          <AmountInput label="Amount of this month" value={amount} onChange={setAmount} autoFocus />
          <Problem>{problem}</Problem>
          <Button
            wide
            busy={busy}
            onClick={async () => {
              const total = parseAmount(amount);
              if (!total.ok) return setProblem(total.message);
              const done = await run(
                'confirmOccurrence',
                { groupId: view.id, occurrenceId: bill.id, amount: total.value },
                { label: bill.name, amount: total.value },
              );
              if (done.status !== 'failed') close();
            }}
          >
            Add to the group
          </Button>
          {canSkip && (
            <Button look="neutral" wide onClick={() => setSkipping(true)}>
              Skip this month
            </Button>
          )}
        </>
      )}
    </Sheet>
  );
}

const STATE = { active: '', paused: 'Paused', ended: 'Ended' } as const;

export function Bills({ view }: { view: GroupView }) {
  const templates = useTemplates(view.id);
  const waiting = useWaitingBills([view.id]);
  const canManage = isAllowed('A4', view.me.role, {
    archived: view.group.status === 'archived',
    conditionMet: true,
  });
  const [editing, setEditing] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const bills = [...(templates.data ?? [])].sort(
    (a, b) =>
      Number(a.state === 'ended') - Number(b.state === 'ended') || a.name.localeCompare(b.name),
  );
  const chosen = bills.find(({ id }) => id === editing);
  const due = waiting.find(({ id }) => id === confirming);

  return (
    <div className="stack loose">
      {waiting.length > 0 && (
        <Section title="Waiting for you">
          <div className="card">
            {waiting.map((bill) => (
              <Item
                key={bill.id}
                start={<IconTile icon={CalendarClock} hue="#b98900" />}
                title={bill.name}
                detail={`Due ${formatDate(bill.dueOn)} · ${bill.state === 'pendingAmount' ? 'enter the amount' : 'check who was there'}`}
                onClick={() => setConfirming(bill.id)}
                chevron
              />
            ))}
          </div>
        </Section>
      )}
      {templates.data && bills.length === 0 && (
        <Empty icon={Repeat2} title="No monthly bills">
          Rent, Wi-Fi and other bills that come every month can add themselves.
        </Empty>
      )}
      {bills.length > 0 && (
        <div className="card">
          {bills.map((bill) => (
            <Item
              key={bill.id}
              start={<CategoryTile category={bill.category} />}
              title={bill.name}
              detail={
                STATE[bill.state] ||
                (bill.nextDueOn ? `Next on ${formatDate(bill.nextDueOn)}` : 'No more dates')
              }
              end={
                bill.amount ? <Money paise={bill.amount} /> : <span className="muted">varies</span>
              }
              endDetail={bill.mode === 'variable' && bill.amount ? 'usually' : undefined}
              onClick={canManage && bill.state !== 'ended' ? () => setEditing(bill.id) : undefined}
            />
          ))}
        </div>
      )}
      {canManage ? (
        <Button look="soft" icon={Plus} wide onClick={() => setEditing('new')}>
          Add a monthly bill
        </Button>
      ) : (
        <p className="small muted center">The owner and admins set up monthly bills.</p>
      )}
      {(editing === 'new' || chosen) && (
        <BillSheet view={view} bill={chosen ?? null} onClose={() => setEditing(null)} />
      )}
      {due && (
        <WaitingSheet
          view={view}
          bill={due}
          canSkip={canManage}
          onClose={() => setConfirming(null)}
        />
      )}
    </div>
  );
}
