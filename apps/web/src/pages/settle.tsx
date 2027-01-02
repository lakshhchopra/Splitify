import { HandCoins, Users } from 'lucide-react';
import { useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';

import {
  MAX_YEARS_BACK,
  PAYMENT_METHODS,
  PAYMENT_METHOD_IDS,
  addYears,
  parseAmount,
  payableAmount,
  suggestSettlements,
  type PaymentMethod,
} from '@domain';

import { useGroup, useMe, type GroupView } from '../data/groups';
import { useToday } from '../data/hooks';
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
  Segments,
} from '../ui/parts';
import { toast } from '../ui/toast';

const METHODS = PAYMENT_METHOD_IDS.map((id) => [id, PAYMENT_METHODS[id]] as const);

function Form({ view }: { view: GroupView }) {
  const { uid } = useMe();
  const today = useToday();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { ledger, group } = view;
  const suggested = (
    group.simplify ? suggestSettlements(ledger.positions(ledger.people())) : ledger.transfers()
  ).filter(({ from, to }) => from === uid || to === uid);
  // Everyone with whom money can move: the people here, and those who left with something open.
  const others = [...new Set([...view.active.map(({ id }) => id), ...ledger.people()])].filter(
    (id) => id !== uid,
  );

  const [pair, setPair] = useState(() => {
    const from = params.get('payer');
    const to = params.get('payee');
    if (from && to && (from === uid || to === uid)) return { from, to };
    const first = suggested[0];
    return first ? { from: first.from, to: first.to } : { from: uid, to: others[0] ?? '' };
  });
  /** `null` means: all that is owed. */
  const [typed, setTyped] = useState<string | null>(null);
  const [method, setMethod] = useState<PaymentMethod | null>(null);
  const [reference, setReference] = useState('');
  const [date, setDate] = useState(today);
  const { busy, problem, setProblem, run } = useCommand();

  const paying = pair.from === uid;
  const other = paying ? pair.to : pair.from;
  const owed = pair.to ? payableAmount(ledger, pair.from, pair.to, group.simplify) : 0;
  const amount = typed ?? (owed > 0 ? plainAmount(owed) : '');
  const choose = (from: string, to: string) => {
    setPair({ from, to });
    setTyped(null);
    setProblem(null);
  };

  if (others.length === 0) {
    return (
      <Empty icon={Users} title="Nobody else is here yet">
        Invite your flatmates first.
      </Empty>
    );
  }

  const save = async () => {
    const parsed = parseAmount(amount);
    if (!parsed.ok) return setProblem(parsed.message);
    if (parsed.value > owed) {
      return setProblem(
        owed === 0
          ? 'Nothing is owed in this direction.'
          : `Only ${rupees(owed)} is owed. Enter that or less.`,
      );
    }
    if (method === null) return setProblem('Choose how it was paid.');
    const done = await run(
      'recordSettlement',
      {
        groupId: view.id,
        payerId: pair.from,
        payeeId: pair.to,
        amount: parsed.value,
        method,
        reference: reference.trim(),
        note: '',
        occurredOn: date,
      },
      { label: `Payment with ${view.fullName(other)}`, amount: parsed.value },
    );
    if (done.status === 'failed') return;
    toast(done.status === 'queued' ? 'Saved on this device.' : 'Payment recorded');
    void navigate(`/groups/${view.id}?tab=balances`, { replace: true, viewTransition: true });
  };

  return (
    <form
      className="stack loose"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      {suggested.length > 0 && (
        <Section title="Open between you and others">
          <div className="card">
            {suggested.map(({ from, to, amount: value }) => {
              const id = from === uid ? to : from;
              const selected = pair.from === from && pair.to === to;
              return (
                <Item
                  key={`${from}|${to}`}
                  start={<Avatar id={id} name={view.fullName(id)} />}
                  title={
                    from === uid ? `Pay ${view.fullName(to)}` : `${view.fullName(from)} pays you`
                  }
                  detail={selected ? 'Selected' : undefined}
                  end={<Money paise={value} className={from === uid ? 'owe' : 'owed'} />}
                  onClick={() => choose(from, to)}
                />
              );
            })}
          </div>
        </Section>
      )}

      <div className="stack">
        <Segments
          label="Direction"
          options={[
            ['pay', 'I paid'],
            ['receive', 'I got paid'],
          ]}
          value={paying ? 'pay' : 'receive'}
          onChange={(next) => (next === 'pay' ? choose(uid, other) : choose(other, uid))}
        />
        <Chips
          label={paying ? 'Paid to' : 'Paid by'}
          options={others.map((id) => [id, view.fullName(id)] as const)}
          value={other}
          onChange={(id) => (paying ? choose(uid, id) : choose(id, uid))}
        />
      </div>

      <div className="stack">
        <AmountInput label="Amount" value={amount} onChange={setTyped} />
        <p className="small muted center">
          {owed === 0
            ? 'Nothing is owed in this direction.'
            : `${rupees(owed)} is open. Part payments are fine.`}
        </p>
      </div>

      <Section title="How was it paid?">
        <Chips<PaymentMethod | ''>
          label="Method"
          options={METHODS}
          value={method ?? ''}
          onChange={(next) => setMethod(next === '' ? null : next)}
        />
      </Section>

      <div className="card">
        <Field
          label="Date"
          type="date"
          min={addYears(today, -MAX_YEARS_BACK)}
          max={today}
          value={date}
          onChange={(event) => setDate(event.target.value || today)}
        />
        <Field
          label="Reference (optional)"
          placeholder="UPI reference"
          value={reference}
          maxLength={100}
          onChange={(event) => setReference(event.target.value)}
        />
      </div>

      <div className="save-bar">
        <Problem>{problem}</Problem>
        <Button type="submit" wide busy={busy} icon={HandCoins} disabled={owed === 0}>
          Record payment
        </Button>
        <p className="tiny muted center">Splitify records payments. It does not move money.</p>
      </div>
    </form>
  );
}

export function Settle() {
  const { groupId = '' } = useParams();
  const view = useGroup(groupId);
  return (
    <Page title="Settle up" back={`/groups/${groupId}`} head={false}>
      {view ? (
        <Form key={view.id} view={view} />
      ) : view === undefined ? (
        <Loading />
      ) : (
        <Empty icon={Users} title="This group is not available" />
      )}
    </Page>
  );
}
