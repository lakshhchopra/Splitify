import {
  CalendarClock,
  CloudUpload,
  HandCoins,
  Link2,
  Mail,
  Plus,
  TriangleAlert,
  UserPlus,
  Users,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router';

import { formatDate } from '@domain';

import { rupees } from '../data/split';
import { useFeed } from '../data/feed';
import {
  toPeople,
  useDebts,
  useGroups,
  useMe,
  useWaitingBills,
  type GroupView,
} from '../data/groups';
import { discard, retry, useOutbox } from '../data/outbox';
import { listMyInvitations, type MyInvitation } from '../data/send';
import { settings } from '../data/settings';
import { useCommand } from '../data/use-command';
import { FeedRows } from '../ui/feed';
import { Hero } from '../ui/hero';
import { Page } from '../ui/page';
import { Avatar, Button, Empty, IconTile, Item, Loading, Problem, Section } from '../ui/parts';
import { PeopleRows } from './people';
import { GroupRows } from './groups';

/** Invitations to my email address. Asked for once, then again after a while. */
let cached: { at: number; list: readonly MyInvitation[] } | null = null;
const FRESH_MS = 60_000;
/** After joining, the list is asked for again. */
const forgetInvitations = () => {
  cached = null;
};

function useEmailInvitations() {
  const [list, setList] = useState<readonly MyInvitation[]>(cached?.list ?? []);
  const count = useMe().memberships.length;
  useEffect(() => {
    if (cached && Date.now() - cached.at < FRESH_MS) return;
    let current = true;
    listMyInvitations().then(
      ({ invitations }) => {
        cached = { at: Date.now(), list: invitations };
        if (current) setList(invitations);
      },
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [count]);
  return list;
}

/** Things that wait for me: invitations, requests, bills and changes that were not sent. */
function Attention({ groups }: { groups: readonly GroupView[] }) {
  const invitations = useEmailInvitations();
  const bills = useWaitingBills(groups.map(({ id }) => id));
  const waiting = useOutbox();
  const navigate = useNavigate();
  const { run, busy, problem } = useCommand();
  const requests = groups.filter(({ pending, me }) => pending.length > 0 && me.role !== 'member');

  if (!invitations.length && !bills.length && !waiting.length && !requests.length) return null;

  const accept = async (invitationId: string) => {
    const done = await run('redeemInvitation', { invitationId });
    if (done.status !== 'done') return;
    forgetInvitations();
    void navigate(done.result.status === 'active' ? `/groups/${done.result.groupId}` : '/groups');
  };

  return (
    <Section title="Needs you">
      <div className="card">
        {invitations.map(({ invitationId, groupName, invitedBy }) => (
          <div key={invitationId} className="item">
            <IconTile icon={Mail} />
            <span className="grow">
              <span className="strong ellipsis" style={{ display: 'block' }}>
                {groupName}
              </span>
              <span className="small muted ellipsis" style={{ display: 'block' }}>
                {invitedBy} invited you
              </span>
            </span>
            <Button small busy={busy} onClick={() => void accept(invitationId)}>
              Join
            </Button>
          </div>
        ))}
        {requests.map((view) => (
          <Item
            key={view.id}
            start={<IconTile icon={UserPlus} />}
            title={`${view.pending.length} waiting to join`}
            detail={view.group.name}
            to={`/groups/${view.id}/settings`}
            chevron
          />
        ))}
        {bills.map((bill) => (
          <Item
            key={`${bill.groupId}/${bill.id}`}
            start={<IconTile icon={CalendarClock} hue="#b98900" />}
            title={bill.name}
            detail={`Due ${formatDate(bill.dueOn)} · ${bill.state === 'pendingAmount' ? 'enter the amount' : 'check it'}`}
            to={`/groups/${bill.groupId}?tab=bills`}
            chevron
          />
        ))}
        {waiting.map((item) => (
          <div key={item.opId} className="item">
            <IconTile
              icon={item.problem ? TriangleAlert : CloudUpload}
              hue={item.problem ? 'var(--danger)' : 'var(--muted)'}
            />
            <span className="grow">
              <span className="strong ellipsis" style={{ display: 'block' }}>
                {item.label}
                {item.amount !== null && ` · ${rupees(item.amount)}`}
              </span>
              <span className="small muted" style={{ display: 'block' }}>
                {item.problem ?? 'Waiting to be sent'}
              </span>
            </span>
            {item.problem && (
              <>
                <Button small look="soft" onClick={() => void retry(item.opId)}>
                  Retry
                </Button>
                <Button small look="text-danger" onClick={() => void discard(item.opId)}>
                  Discard
                </Button>
              </>
            )}
          </div>
        ))}
      </div>
      <Problem>{problem}</Problem>
    </Section>
  );
}

export function Home() {
  const { uid, profile } = useMe();
  const groups = useGroups();
  const debts = useDebts();
  const feed = useFeed(uid, groups ?? [], debts ?? [], 5);
  const first = profile.displayName.split(' ')[0] ?? profile.displayName;
  const title = `Hi, ${first}`;

  if (groups === null || debts === null) {
    return (
      <Page title={title}>
        <Loading />
      </Page>
    );
  }

  const people = toPeople(uid, groups, debts);
  const owed = people.reduce((sum, { total }) => sum + Math.max(0, total), 0);
  const owe = people.reduce((sum, { total }) => sum + Math.max(0, -total), 0);
  const open = groups.filter(({ group }) => group.status === 'active');
  const main = open.find(({ id }) => id === settings.lastGroup) ?? open[0];
  const unsettled = people.filter(({ total }) => total !== 0);
  const empty = groups.length === 0 && debts.length === 0;

  return (
    <Page
      title={title}
      action={
        <Link to="/profile" className="round" aria-label="Your profile">
          <Avatar id={uid} name={profile.displayName} size={36} />
        </Link>
      }
    >
      <div className="stack loose">
        {empty ? (
          <>
            <Attention groups={groups} />
            <Empty
              icon={Users}
              title="Start with your flat"
              action={
                <Link className="button primary" to="/groups?new=1">
                  <Plus size={19} aria-hidden /> Create a group
                </Link>
              }
            >
              Make a group and share its invite link. If someone sent you a link, just open it.
            </Empty>
          </>
        ) : (
          <>
            <Hero owed={owed} owe={owe} overall />
            <div className="actions">
              <Link className="action" to={main ? `/groups/${main.id}/add` : '/groups?new=1'}>
                <Plus size={22} aria-hidden />
                Add expense
              </Link>
              <Link className="action" to={main ? `/groups/${main.id}/settle` : '/people'}>
                <HandCoins size={22} aria-hidden />
                Settle up
              </Link>
              <Link
                className="action"
                to={main ? `/groups/${main.id}/settings?invite=1` : '/groups?new=1'}
              >
                <Link2 size={22} aria-hidden />
                Invite
              </Link>
            </div>
            <Attention groups={groups} />
            {unsettled.length > 0 && (
              <Section
                title="People"
                action={
                  <Link className="small strong owed" to="/people">
                    See all
                  </Link>
                }
              >
                <PeopleRows people={unsettled.slice(0, 4)} />
              </Section>
            )}
            {open.length > 0 && (
              <Section
                title="Groups"
                action={
                  <Link className="small strong owed" to="/groups">
                    See all
                  </Link>
                }
              >
                <GroupRows groups={open.slice(0, 3)} />
              </Section>
            )}
            {feed.events.length > 0 && (
              <Section
                title="Recent"
                action={
                  <Link className="small strong owed" to="/activity">
                    See all
                  </Link>
                }
              >
                <FeedRows events={feed.events} />
              </Section>
            )}
          </>
        )}
      </div>
    </Page>
  );
}
