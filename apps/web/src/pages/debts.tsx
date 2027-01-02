import { HandCoins, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';

import {
  CATEGORIES,
  CATEGORY_IDS,
  MAX_YEARS_BACK,
  PAYMENT_METHODS,
  PAYMENT_METHOD_IDS,
  addDays,
  addYears,
  formatDate,
  parseAmount,
  type Category,
  type Debt,
  type PaymentMethod,
} from '@domain';

import { debtPosition, useDebtEntries, useDebts, useGroups, useMe } from '../data/groups';
import { useToday } from '../data/hooks';
import type { WithId } from '../data/live';
import { plainAmount, rupees } from '../data/split';
import { useCommand } from '../data/use-command';
import { AmountInput } from '../ui/amount';
import { Page } from '../ui/page';
import {
  Avatar,
  Button,
  Chips,
  Empty,
  Field,
  Item,
  Loading,
  Money,
  Problem,
  Section,
} from '../ui/parts';
import { ReasonSheet, Sheet } from '../ui/sheet';
import { toast } from '../ui/toast';

type Phrase = 'lent' | 'borrowed' | 'paidFor' | 'paidForMe';
const PHRASES: readonly (readonly [Phrase, string])[] = [
  ['lent', 'I lent money'],
  ['borrowed', 'I borrowed'],
  ['paidFor', 'I paid for them'],
  ['paidForMe', 'They paid for me'],
];
const METHODS = PAYMENT_METHOD_IDS.map((id) => [id, PAYMENT_METHODS[id]] as const);
const CATEGORY_CHOICES = CATEGORY_IDS.map((id) => [id, CATEGORIES[id]] as const);

export function DebtForm() {
  const { uid } = useMe();
  const today = useToday();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const groups = useGroups();
  const [chosen, setPerson] = useState(params.get('person') ?? '');
  const [phrase, setPhrase] = useState<Phrase>('lent');
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<Category>('other');
  const [date, setDate] = useState(today);
  const { busy, problem, setProblem, run } = useCommand();

  const others = new Map<string, string>();
  for (const view of groups ?? []) {
    if (view.group.status !== 'active') continue;
    for (const { id, displayName } of view.active) if (id !== uid) others.set(id, displayName);
  }
  const person = others.has(chosen) ? chosen : others.size === 1 ? [...others.keys()][0]! : '';
  const onBehalf = phrase === 'paidFor' || phrase === 'paidForMe';

  const save = async () => {
    const parsed = parseAmount(amount);
    if (!person) return setProblem('Choose the person.');
    if (!parsed.ok) return setProblem(parsed.message);
    if (!description.trim()) return setProblem('Say what it was for.');
    const done = await run(
      'createDebt',
      {
        personId: person,
        iOwe: phrase === 'borrowed' || phrase === 'paidForMe',
        kind: onBehalf ? 'onBehalf' : 'loan',
        amount: parsed.value,
        description: description.trim(),
        category: onBehalf ? category : 'other',
        occurredOn: date,
      },
      { label: description.trim(), amount: parsed.value },
    );
    if (done.status === 'failed') return;
    toast(done.status === 'queued' ? 'Saved on this device.' : 'Recorded');
    void navigate(`/people/${person}`, { replace: true, viewTransition: true });
  };

  return (
    <Page title="Between two people" back="/people" head={false}>
      {groups === null ? (
        <Loading />
      ) : others.size === 0 ? (
        <Empty icon={HandCoins} title="Share a group first">
          You can record money between you and someone who shares a group with you.
        </Empty>
      ) : (
        <form
          className="stack loose"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <AmountInput label="Amount" value={amount} onChange={setAmount} autoFocus />
          <Section title="With">
            <Chips
              label="Person"
              options={[...others].map(([id, name]) => [id, name] as const)}
              value={person}
              onChange={setPerson}
            />
          </Section>
          <Section title="What happened?">
            <Chips label="What happened" options={PHRASES} value={phrase} onChange={setPhrase} />
          </Section>
          <div className="card">
            <Field
              label="What for?"
              value={description}
              maxLength={200}
              onChange={(event) => setDescription(event.target.value)}
            />
            <Field
              label="Date"
              type="date"
              min={addYears(today, -MAX_YEARS_BACK)}
              max={addDays(today, 1)}
              value={date}
              onChange={(event) => setDate(event.target.value || today)}
            />
          </div>
          {onBehalf && (
            <Section title="Category">
              <Chips
                label="Category"
                options={CATEGORY_CHOICES}
                value={category}
                onChange={setCategory}
              />
            </Section>
          )}
          <div className="save-bar">
            <Problem>{problem}</Problem>
            <Button type="submit" wide busy={busy}>
              Save
            </Button>
            <p className="tiny muted center">Only the two of you can see this.</p>
          </div>
        </form>
      )}
    </Page>
  );
}

function RepaySheet({ debt, onClose }: { debt: WithId<Debt>; onClose: () => void }) {
  const today = useToday();
  const left = debt.principal - debt.repaid;
  const [amount, setAmount] = useState(plainAmount(left));
  const [method, setMethod] = useState<PaymentMethod | ''>('');
  const [date, setDate] = useState(today);
  const { busy, problem, setProblem, run } = useCommand();

  return (
    <Sheet title="Money paid back" onClose={onClose}>
      {(close) => (
        <form
          className="stack"
          onSubmit={async (event) => {
            event.preventDefault();
            const parsed = parseAmount(amount);
            if (!parsed.ok) return setProblem(parsed.message);
            if (parsed.value > left) return setProblem(`Only ${rupees(left)} is left.`);
            if (!method) return setProblem('Choose how it was paid.');
            const done = await run(
              'recordRepayment',
              { debtId: debt.id, amount: parsed.value, method, occurredOn: date },
              { label: `Repayment: ${debt.description}`, amount: parsed.value },
            );
            if (done.status !== 'failed') close();
          }}
        >
          <AmountInput label="Amount" value={amount} onChange={setAmount} />
          <Chips<PaymentMethod | ''>
            label="Method"
            options={METHODS}
            value={method}
            onChange={setMethod}
          />
          <div className="card">
            <Field
              label="Date"
              type="date"
              min={addYears(today, -MAX_YEARS_BACK)}
              max={today}
              value={date}
              onChange={(event) => setDate(event.target.value || today)}
            />
          </div>
          <Problem>{problem}</Problem>
          <Button type="submit" wide busy={busy}>
            Record
          </Button>
        </form>
      )}
    </Sheet>
  );
}

function Content({ debt }: { debt: WithId<Debt> }) {
  const { uid } = useMe();
  const entries = useDebtEntries(debt.id);
  const [sheet, setSheet] = useState<'repay' | 'cancel' | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const { busy, problem, run } = useCommand();
  const other = debt.parties.find((id) => id !== uid) ?? '';
  const name = debt.names[other] ?? 'Former member';
  const position = debtPosition(debt, uid);
  const lender = debt.lenderId === uid;
  const rows = [...(entries.data ?? [])].sort((a, b) => b.createdAt - a.createdAt);
  const reversed = new Set(rows.map((row) => row.reversesId));

  return (
    <div className="stack loose">
      <div className="center stack" style={{ justifyItems: 'center', gap: 4 }}>
        <Avatar id={other} name={name} size={64} />
        <p className="heading">{debt.description}</p>
        <p className="muted small">
          {debt.status === 'cancelled'
            ? 'Cancelled'
            : position === 0
              ? 'Paid back in full'
              : lender
                ? `${name} owes you`
                : `You owe ${name}`}
        </p>
        <p className="display">
          <Money paise={debt.status === 'open' ? position : debt.principal} tone={position !== 0} />
        </p>
        <p className="small muted">
          {rupees(debt.repaid)} of {rupees(debt.principal)} paid back ·{' '}
          {formatDate(debt.occurredOn)}
        </p>
        <div className="meter" style={{ width: 'min(100%, 260px)' }}>
          <i style={{ width: `${(debt.repaid / debt.principal) * 100}%` }} />
        </div>
      </div>

      {debt.status === 'open' && (
        <Button wide icon={HandCoins} onClick={() => setSheet('repay')}>
          Record money paid back
        </Button>
      )}

      {rows.length > 0 && (
        <Section title="History">
          <div className="card">
            {rows.map((row) => (
              <Item
                key={row.id}
                title={
                  row.kind === 'repayment'
                    ? `${rupees(row.amount)} paid back`
                    : row.kind === 'reversal'
                      ? `A repayment of ${rupees(row.amount)} was deleted`
                      : 'Cancelled'
                }
                detail={`${formatDate(row.occurredOn)}${row.method ? ` · ${PAYMENT_METHODS[row.method]}` : ''}${row.reason ? ` · ${row.reason}` : ''}`}
                end={
                  row.kind === 'repayment' &&
                  !reversed.has(row.id) &&
                  debt.status !== 'cancelled' ? (
                    <button
                      type="button"
                      className="round"
                      aria-label="Delete this repayment"
                      onClick={() => setRemoving(row.id)}
                    >
                      <Trash2 size={17} aria-hidden />
                    </button>
                  ) : undefined
                }
              />
            ))}
          </div>
        </Section>
      )}

      {debt.createdBy === uid && debt.status === 'open' && debt.repaid === 0 && (
        <Button look="text-danger" wide onClick={() => setSheet('cancel')}>
          Cancel this
        </Button>
      )}

      {sheet === 'repay' && <RepaySheet debt={debt} onClose={() => setSheet(null)} />}
      {sheet === 'cancel' && (
        <ReasonSheet
          title="Cancel this debt"
          message={`It stops counting for both of you. ${name} can see that you cancelled it.`}
          confirm="Cancel the debt"
          suggestions={['Recorded by mistake', 'Gift, no need to pay back']}
          busy={busy}
          problem={problem}
          onClose={() => setSheet(null)}
          onConfirm={async (reason) =>
            (await run('cancelDebt', { debtId: debt.id, reason })).status === 'done'
          }
        />
      )}
      {removing && (
        <ReasonSheet
          title="Delete repayment"
          message="The amount becomes owed again."
          confirm="Delete repayment"
          suggestions={['Recorded by mistake', 'Money did not arrive']}
          busy={busy}
          problem={problem}
          onClose={() => setRemoving(null)}
          onConfirm={async (reason) => {
            const done = await run('deleteRepayment', {
              debtId: debt.id,
              entryId: removing,
              reason,
            });
            return done.status === 'done';
          }}
        />
      )}
    </div>
  );
}

export function DebtPage() {
  const { debtId = '' } = useParams();
  const debts = useDebts();
  const debt = debts?.find(({ id }) => id === debtId);
  return (
    <Page title="Personal" back="/people" head={false}>
      {debts === null ? (
        <Loading />
      ) : debt ? (
        <Content key={debt.id} debt={debt} />
      ) : (
        <Empty icon={HandCoins} title="This is not available" />
      )}
    </Page>
  );
}
