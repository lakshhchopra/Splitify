import {
  Banknote,
  HandCoins,
  Plus,
  ReceiptText,
  Scale,
  Send,
  Settings2,
  UserPlus,
  Users,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';

import {
  PAYMENT_METHODS,
  activeSettlements,
  formatDate,
  formatDay,
  formatMonth,
  isAllowed,
  suggestSettlements,
  type ExpenseRecord,
  type Settlement,
} from '@domain';

import { rupees } from '../data/split';
import { useGroup, useMe, watchRecords, watchSettlements, type GroupView } from '../data/groups';
import { useLatest, useToday } from '../data/hooks';
import { useLive, type WithId } from '../data/live';
import { useOutbox } from '../data/outbox';
import { settings } from '../data/settings';
import { remind } from '../data/share';
import { useCommand } from '../data/use-command';
import { CategoryTile } from '../ui/category';
import { Hero } from '../ui/hero';
import { Page } from '../ui/page';
import {
  Avatar,
  Avatars,
  Button,
  Empty,
  IconTile,
  Item,
  Loading,
  Money,
  Problem,
  Section,
  Segments,
} from '../ui/parts';
import { ReasonSheet, Sheet } from '../ui/sheet';
import { Spending } from './analytics';
import { Bills } from './group-bills';

type Tab = 'expenses' | 'balances' | 'bills' | 'summary';
const TABS: readonly (readonly [Tab, string])[] = [
  ['expenses', 'Expenses'],
  ['balances', 'Balances'],
  ['bills', 'Monthly'],
  ['summary', 'Spending'],
];
const STEP = 40;

function ExpenseRow({ view, record }: { view: GroupView; record: WithId<ExpenseRecord> }) {
  const { uid } = useMe();
  const today = useToday();
  const paid = record.netPaid[uid] ?? 0;
  const share = record.netShares[uid] ?? 0;
  const effect = paid - share;
  const payers = Object.keys(record.paid);
  const who =
    payers.length === 1 ? `${view.nameOf(payers[0] ?? '')} paid` : `${payers.length} people paid`;
  return (
    <Item
      start={<CategoryTile category={record.category} />}
      title={record.description}
      detail={`${formatDay(record.occurredOn, today)} · ${who} ${rupees(record.total)}${record.refunded > 0 ? ' · refunded' : ''}`}
      end={
        effect !== 0 ? (
          <Money paise={effect} tone />
        ) : (
          <span className="small muted">{share > 0 ? 'even' : 'not you'}</span>
        )
      }
      endDetail={effect > 0 ? 'you lent' : effect < 0 ? 'you owe' : undefined}
      to={`/groups/${view.id}/records/${record.id}`}
    />
  );
}

function PaymentSheet({
  view,
  payment,
  onClose,
}: {
  view: GroupView;
  payment: WithId<Settlement>;
  onClose: () => void;
}) {
  const { uid } = useMe();
  const [deleting, setDeleting] = useState(false);
  const { busy, problem, run } = useCommand();
  const party = payment.payerId === uid || payment.payeeId === uid;
  const allowed = isAllowed(party ? 'A9' : 'A8', view.me.role, {
    archived: view.group.status === 'archived',
    conditionMet: party,
  });

  if (deleting) {
    return (
      <ReasonSheet
        title="Delete payment"
        message="The amount becomes owed again. The payment stays in the history."
        confirm="Delete payment"
        suggestions={['Recorded by mistake', 'Money did not arrive', 'Wrong amount']}
        busy={busy}
        problem={problem}
        onClose={onClose}
        onConfirm={async (reason) => {
          const done = await run('deleteSettlement', {
            groupId: view.id,
            settlementId: payment.id,
            reason,
          });
          return done.status === 'done';
        }}
      />
    );
  }
  return (
    <Sheet title="Payment" onClose={onClose}>
      <div className="center">
        <p className="display">
          <Money paise={payment.amount} />
        </p>
        <p className="muted">
          {view.nameOf(payment.payerId)} paid {view.nameOf(payment.payeeId).replace(/^You$/, 'you')}
        </p>
      </div>
      <div className="card">
        <Item title="Date" end={formatDate(payment.occurredOn)} />
        <Item title="Method" end={PAYMENT_METHODS[payment.method]} />
        {payment.reference && <Item title="Reference" end={payment.reference} />}
        {payment.note && <Item title="Note" detail={payment.note} />}
        <Item title="Recorded by" end={view.nameOf(payment.createdBy)} />
      </div>
      {allowed && (
        <Button look="text-danger" wide onClick={() => setDeleting(true)}>
          Delete payment
        </Button>
      )}
    </Sheet>
  );
}

function ExpensesTab({ view }: { view: GroupView }) {
  const { uid } = useMe();
  const today = useToday();
  const [max, setMax] = useState(STEP);
  const live = useLive(watchRecords(view.id, max));
  const records = useLatest(live.data);
  const settlements = useLive(watchSettlements(view.id));
  const waiting = useOutbox().filter(
    ({ groupId, type }) => groupId === view.id && type === 'createExpense',
  );
  const [openPayment, setOpenPayment] = useState<string | null>(null);

  if (live.error) return <Problem>This list could not be loaded. Check the connection.</Problem>;
  if (!records) return <Loading />;

  const more = records.length >= max;
  // Payments older than the oldest expense that is shown wait for "Show older".
  const oldest = more ? (records.at(-1)?.occurredOn ?? '') : '';
  const payments = activeSettlements(settlements.data ?? []).filter(
    ({ occurredOn }) => occurredOn >= oldest,
  );
  const rows = [
    ...records.map((record) => ({ date: record.occurredOn, at: record.createdAt, record })),
    ...payments.map((payment) => ({ date: payment.occurredOn, at: payment.createdAt, payment })),
  ].sort((a, b) => (a.date === b.date ? b.at - a.at : a.date < b.date ? 1 : -1));
  const months = new Map<string, typeof rows>();
  for (const row of rows) {
    const month = row.date.slice(0, 7);
    months.set(month, [...(months.get(month) ?? []), row]);
  }
  const selected = settlements.data?.find(({ id }) => id === openPayment);

  return (
    <div className="stack loose">
      {waiting.length > 0 && (
        <Section title="Waiting to be sent">
          <div className="card">
            {waiting.map((item) => (
              <Item
                key={item.opId}
                start={<IconTile icon={ReceiptText} hue="var(--muted)" />}
                title={item.label}
                detail={item.problem ?? 'Saved on this device'}
                end={item.amount === null ? undefined : <Money paise={item.amount} />}
              />
            ))}
          </div>
        </Section>
      )}
      {rows.length === 0 && (
        <Empty icon={ReceiptText} title="No expenses yet">
          Add the first one. Old bills can be added too, with their own date.
        </Empty>
      )}
      {[...months].map(([month, list]) => (
        <Section
          key={month}
          title={month === today.slice(0, 7) ? 'This month' : formatMonth(month)}
        >
          <div className="card">
            {list.map((row) =>
              'record' in row ? (
                <ExpenseRow key={row.record.id} view={view} record={row.record} />
              ) : (
                <Item
                  key={row.payment.id}
                  start={<IconTile icon={Banknote} />}
                  title={`${view.nameOf(row.payment.payerId)} paid ${row.payment.payeeId === uid ? 'you' : view.fullName(row.payment.payeeId)}`}
                  detail={`${formatDay(row.payment.occurredOn, today)} · ${PAYMENT_METHODS[row.payment.method]}`}
                  end={<Money paise={row.payment.amount} />}
                  onClick={() => setOpenPayment(row.payment.id)}
                />
              ),
            )}
          </div>
        </Section>
      ))}
      {more && (
        <Button look="neutral" wide onClick={() => setMax(max + STEP)}>
          Show older
        </Button>
      )}
      {selected && (
        <PaymentSheet view={view} payment={selected} onClose={() => setOpenPayment(null)} />
      )}
    </div>
  );
}

function BalancesTab({ view }: { view: GroupView }) {
  const { uid } = useMe();
  const { ledger, group } = view;
  const involved = ledger.people();
  const transfers = group.simplify
    ? suggestSettlements(ledger.positions(involved))
    : ledger.transfers();

  if (involved.size === 0) {
    return (
      <Empty icon={Scale} title="All settled up">
        Nobody owes anybody in this group.
      </Empty>
    );
  }
  const positions = [...ledger.positions(involved)]
    .filter(([, amount]) => amount !== 0)
    .sort(([, a], [, b]) => b - a);

  return (
    <div className="stack loose">
      <Section title={group.simplify ? 'Fewest payments' : 'Who pays whom'}>
        <div className="card">
          {transfers.map(({ from, to, amount }) => (
            <div key={`${from}|${to}`} className="item">
              <Avatar id={from} name={view.fullName(from)} />
              <span className="grow">
                <span className="strong ellipsis" style={{ display: 'block' }}>
                  {from === uid
                    ? `You pay ${view.fullName(to)}`
                    : to === uid
                      ? `${view.fullName(from)} pays you`
                      : `${view.fullName(from)} pays ${view.fullName(to)}`}
                </span>
                <Money paise={amount} className={to === uid ? 'owed' : from === uid ? 'owe' : ''} />
              </span>
              {to === uid && (
                <button
                  type="button"
                  className="round"
                  aria-label={`Remind ${view.fullName(from)}`}
                  onClick={() => void remind(view.fullName(from), amount, group.name)}
                >
                  <Send size={18} aria-hidden />
                </button>
              )}
              {(from === uid || to === uid) && group.status === 'active' && (
                <Link
                  className="button soft small-size"
                  to={`/groups/${view.id}/settle?payer=${from}&payee=${to}`}
                >
                  Settle
                </Link>
              )}
            </div>
          ))}
        </div>
      </Section>
      <Section title="Balances">
        <div className="card">
          {positions.map(([id, amount]) => (
            <Item
              key={id}
              start={<Avatar id={id} name={view.fullName(id)} />}
              title={view.nameOf(id)}
              end={<Money paise={amount} tone />}
              endDetail={
                amount > 0 ? (id === uid ? 'are owed' : 'is owed') : id === uid ? 'owe' : 'owes'
              }
            />
          ))}
        </div>
      </Section>
    </div>
  );
}

function Content({ view }: { view: GroupView }) {
  const { uid } = useMe();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const tab = TABS.find(([key]) => key === params.get('tab'))?.[0] ?? 'expenses';
  const debts = [...view.ledger.debtsOf(uid).values()];
  const owe = debts.reduce((sum, amount) => sum + Math.max(0, amount), 0);
  const owed = debts.reduce((sum, amount) => sum + Math.max(0, -amount), 0);
  const archived = view.group.status === 'archived';
  const settingsPath = `/groups/${view.id}/settings`;

  return (
    <Page
      title={view.group.name}
      back="/groups"
      action={
        <Link className="round" to={settingsPath} aria-label="Members and settings" viewTransition>
          <Settings2 size={20} aria-hidden />
        </Link>
      }
    >
      <div className="stack loose">
        <div className="stack">
          <Hero owed={owed} owe={owe} overall={false} />
          <button
            type="button"
            className="row"
            style={{ padding: '0 4px', textAlign: 'left' }}
            onClick={() => void navigate(settingsPath, { viewTransition: true })}
          >
            <Avatars
              people={view.active.map(({ id, displayName }) => ({ id, name: displayName }))}
              ring="var(--bg)"
            />
            <span className="small muted">
              {view.active.length} {view.active.length === 1 ? 'person' : 'people'}
            </span>
          </button>
          {archived ? (
            <p className="notice">This group is archived. It can be read, not changed.</p>
          ) : (
            <div className="actions">
              <Link className="action" to={`/groups/${view.id}/add`}>
                <Plus size={22} aria-hidden />
                Add expense
              </Link>
              <Link className="action" to={`/groups/${view.id}/settle`}>
                <HandCoins size={22} aria-hidden />
                Settle up
              </Link>
              <Link className="action" to={`${settingsPath}?invite=1`}>
                <UserPlus size={22} aria-hidden />
                Invite
              </Link>
            </div>
          )}
        </div>
        <Segments
          label="View"
          options={TABS}
          value={tab}
          onChange={(next) => setParams({ tab: next }, { replace: true, preventScrollReset: true })}
        />
        {tab === 'expenses' && <ExpensesTab view={view} />}
        {tab === 'balances' && <BalancesTab view={view} />}
        {tab === 'bills' && <Bills view={view} />}
        {tab === 'summary' && <Spending groups={[view]} debts={[]} />}
      </div>
    </Page>
  );
}

export function GroupPage() {
  const { groupId = '' } = useParams();
  const view = useGroup(groupId);
  const found = Boolean(view);
  useEffect(() => {
    if (found) settings.lastGroup = groupId;
  }, [found, groupId]);

  if (view) return <Content key={view.id} view={view} />;
  return (
    <Page title="Group" back="/groups">
      {view === undefined ? (
        <Loading />
      ) : (
        <Empty icon={Users} title="This group is not available">
          You may have left it, or the link is old.
        </Empty>
      )}
    </Page>
  );
}
