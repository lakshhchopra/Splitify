import {
  Archive,
  Check,
  Copy,
  Crown,
  Download,
  History,
  Link2,
  LogOut,
  Mail,
  Share2,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';

import { formatDate, isAllowed, toIsoDate, type ActionId, type Role } from '@domain';

import { rupees } from '../data/split';
import { exportCsv } from '../data/export';
import { useAudit, useGroup, useInvitations, useMe, type GroupView } from '../data/groups';
import { useNow, useToday } from '../data/hooks';
import { copy, newToken, share } from '../data/share';
import { useCommand } from '../data/use-command';
import { Page } from '../ui/page';
import {
  Avatar,
  Button,
  Empty,
  Field,
  IconTile,
  Item,
  Loading,
  Problem,
  Section,
  Switch,
} from '../ui/parts';
import { ReasonSheet, Sheet } from '../ui/sheet';
import { toast } from '../ui/toast';

const ROLE: Record<Role, string> = { owner: 'Owner', admin: 'Admin', member: 'Member' };
const LINK_DAYS = 7;
const LINK_USES = 5;
const EMAIL_DAYS = 14;

const AUDIT: Record<string, string> = {
  'group.created': 'created the group',
  'group.changed': 'changed the group details',
  'group.archived': 'archived the group',
  'group.unarchived': 'opened the group again',
  'invitation.created': 'made an invitation',
  'invitation.revoked': 'withdrew an invitation',
  'member.joined': 'joined',
  'member.asked': 'asked to join',
  'member.accepted': 'accepted a request',
  'member.declined': 'declined a request',
  'member.left': 'left',
  'member.removed': 'removed someone',
  'role.admin': 'made someone an admin',
  'role.member': 'removed admin rights',
  'owner.changed': 'handed over ownership',
  'expense.created': 'added an expense',
  'expense.changed': 'changed an expense',
  'expense.deleted': 'deleted an expense',
  'expense.refunded': 'recorded a refund',
  'refund.undone': 'undid a refund',
  'payment.recorded': 'recorded a payment',
  'payment.deleted': 'deleted a payment',
  'bill.created': 'added a monthly bill',
  'bill.changed': 'changed a monthly bill',
  'bill.confirmed': 'entered a monthly bill',
  'bill.skipped': 'skipped a monthly bill',
  'bill.active': 'resumed a monthly bill',
  'bill.paused': 'paused a monthly bill',
  'bill.ended': 'ended a monthly bill',
  'receipt.deleted': 'deleted a receipt',
};

function InviteSection({ view }: { view: GroupView }) {
  const { busy, problem, setProblem, run } = useCommand();
  const [link, setLink] = useState<{ url: string; qr: string } | null>(null);
  const [email, setEmail] = useState('');
  const invitations = useInvitations(view.id);
  const now = useNow();
  const open = (invitations.data ?? []).filter(
    ({ revokedAt, uses, maxUses, expiresAt }) =>
      revokedAt === null && uses < maxUses && expiresAt > now,
  );

  const createLink = async () => {
    const { token, tokenHash } = await newToken();
    const done = await run('createInvitation', {
      kind: 'link',
      groupId: view.id,
      tokenHash,
      days: LINK_DAYS,
      maxUses: LINK_USES,
    });
    if (done.status !== 'done') return;
    const url = `${location.origin}/join#${token}`;
    const { toDataURL } = await import('qrcode');
    setLink({ url, qr: await toDataURL(url, { margin: 0, width: 480 }) });
  };

  const invite = async () => {
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setProblem('Enter an email address.');
    const done = await run('createInvitation', {
      kind: 'email',
      groupId: view.id,
      email: email.trim(),
      days: EMAIL_DAYS,
    });
    if (done.status !== 'done') return;
    setEmail('');
    toast('Invited. It shows when they sign in with that address.');
  };

  return (
    <Section title="Invite people">
      <div className="stack">
        {link ? (
          <div className="card pad stack">
            <div className="qr">
              <img src={link.qr} alt="QR code of the invite link" />
            </div>
            <p className="small muted center">
              Let them scan this, or send the link. It works {LINK_USES} times for {LINK_DAYS} days.
              It is shown only now.
            </p>
            <div className="actions">
              <Button
                icon={Share2}
                onClick={() => void share(`Join ${view.group.name} on Splitify`, link.url)}
              >
                Share
              </Button>
              <Button look="neutral" icon={Copy} onClick={() => void copy(link.url)}>
                Copy
              </Button>
            </div>
          </div>
        ) : (
          <Button icon={Link2} wide busy={busy} onClick={() => void createLink()}>
            Create an invite link
          </Button>
        )}
        <form
          className="write"
          onSubmit={(event) => {
            event.preventDefault();
            void invite();
          }}
        >
          <Mail size={19} className="muted" aria-hidden />
          <input
            type="email"
            aria-label="Email address to invite"
            placeholder="or invite by email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
          <Button type="submit" small look="soft" busy={busy} disabled={!email}>
            Invite
          </Button>
        </form>
        <Problem>{problem}</Problem>
        {open.length > 0 && (
          <div className="card">
            {open.map((invitation) => (
              <div key={invitation.id} className="item flat">
                <span className="grow">
                  <span className="strong" style={{ display: 'block' }}>
                    {invitation.kind === 'link' ? 'Invite link' : 'Email invitation'}
                  </span>
                  <span className="small muted">
                    Until {formatDate(toIsoDate(invitation.expiresAt))}
                    {invitation.kind === 'link' &&
                      ` · used ${invitation.uses} of ${invitation.maxUses}`}
                  </span>
                </span>
                <Button
                  small
                  look="text-danger"
                  onClick={() => void run('revokeInvitation', { invitationId: invitation.id })}
                >
                  Withdraw
                </Button>
              </div>
            ))}
          </div>
        )}
      </div>
    </Section>
  );
}

function Requests({ view }: { view: GroupView }) {
  const { busy, problem, run } = useCommand();
  const decide = (personId: string, accept: boolean) =>
    void run('decideJoin', { groupId: view.id, personId, accept });
  return (
    <Section title="Waiting to join">
      <div className="card">
        {view.pending.map(({ id, displayName }) => (
          <div key={id} className="item">
            <Avatar id={id} name={displayName} />
            <span className="grow strong ellipsis">{displayName}</span>
            <button
              type="button"
              className="round"
              aria-label={`Decline ${displayName}`}
              disabled={busy}
              onClick={() => decide(id, false)}
            >
              <X size={18} aria-hidden />
            </button>
            <button
              type="button"
              className="round"
              aria-label={`Accept ${displayName}`}
              disabled={busy}
              onClick={() => decide(id, true)}
            >
              <Check size={18} className="owed" aria-hidden />
            </button>
          </div>
        ))}
      </div>
      <Problem>{problem}</Problem>
    </Section>
  );
}

type MemberStep = 'menu' | 'remove' | 'owner';

function MemberSheet({
  view,
  personId,
  onClose,
}: {
  view: GroupView;
  personId: string;
  onClose: () => void;
}) {
  const [step, setStep] = useState<MemberStep>('menu');
  const [typed, setTyped] = useState('');
  const { busy, problem, run } = useCommand();
  const person = view.people.get(personId);
  if (!person) return null;
  const archived = view.group.status === 'archived';
  const can = (action: ActionId) =>
    isAllowed(action, view.me.role, { archived, conditionMet: true });
  const name = person.displayName;

  if (step === 'remove') {
    return (
      <ReasonSheet
        title={`Remove ${name}`}
        message={`${name} loses access at once. Earlier expenses stay, and ${name} gets a summary of what was open.`}
        confirm="Remove from the group"
        suggestions={['Moved out', 'Added by mistake']}
        busy={busy}
        problem={problem}
        onClose={onClose}
        onConfirm={async (reason) => {
          const done = await run('removeMember', { groupId: view.id, personId, reason });
          return done.status === 'done';
        }}
      />
    );
  }

  return (
    <Sheet title={name} onClose={onClose}>
      {(close) =>
        step === 'owner' ? (
          <>
            <p className="muted">
              {name} becomes the owner and you become an admin. Type “{view.group.name}” to confirm.
            </p>
            <div className="card">
              <Field
                label="Name of the group"
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
              />
            </div>
            <Problem>{problem}</Problem>
            <Button
              wide
              icon={Crown}
              busy={busy}
              disabled={typed !== view.group.name}
              onClick={async () => {
                const done = await run('transferOwnership', {
                  groupId: view.id,
                  personId,
                  groupName: typed,
                });
                if (done.status === 'done') close();
              }}
            >
              Make {name} the owner
            </Button>
          </>
        ) : (
          <>
            {person.role === 'member' && can('A18') && (
              <Button
                look="neutral"
                wide
                busy={busy}
                onClick={async () => {
                  const done = await run('changeRole', {
                    groupId: view.id,
                    personId,
                    role: 'admin',
                  });
                  if (done.status === 'done') close();
                }}
              >
                Make admin
              </Button>
            )}
            {person.role === 'admin' && can('A19') && (
              <Button
                look="neutral"
                wide
                busy={busy}
                onClick={async () => {
                  const done = await run('changeRole', {
                    groupId: view.id,
                    personId,
                    role: 'member',
                  });
                  if (done.status === 'done') close();
                }}
              >
                Remove admin rights
              </Button>
            )}
            {can('A20') && (
              <Button look="neutral" wide icon={Crown} onClick={() => setStep('owner')}>
                Make owner
              </Button>
            )}
            <Button look="text-danger" wide onClick={() => setStep('remove')}>
              Remove from the group
            </Button>
            <Problem>{problem}</Problem>
          </>
        )
      }
    </Sheet>
  );
}

function Details({ view }: { view: GroupView }) {
  const { group } = view;
  const [name, setName] = useState(group.name);
  const [description, setDescription] = useState(group.description);
  const [requireApproval, setApproval] = useState(group.requireApproval);
  const [simplify, setSimplify] = useState(group.simplify);
  const { busy, problem, setProblem, run } = useCommand();
  const changed =
    name !== group.name ||
    description !== group.description ||
    requireApproval !== group.requireApproval ||
    simplify !== group.simplify;

  return (
    <Section title="Group">
      <form
        className="stack"
        onSubmit={async (event) => {
          event.preventDefault();
          if (!name.trim()) return setProblem('Give the group a name.');
          const done = await run('updateGroup', {
            groupId: view.id,
            name,
            description,
            requireApproval,
            simplify,
            expectedVersion: group.version,
          });
          if (done.status === 'done') toast('Saved');
        }}
      >
        <div className="card">
          <Field
            label="Name"
            value={name}
            maxLength={80}
            onChange={(e) => setName(e.target.value)}
          />
          <Field
            label="About"
            value={description}
            maxLength={500}
            onChange={(e) => setDescription(e.target.value)}
          />
          <Switch
            label="Simplify debts"
            detail="Suggests the fewest payments. Totals stay the same."
            checked={simplify}
            onChange={setSimplify}
          />
          <Switch
            label="Approve new people"
            detail="An owner or admin accepts each person who joins."
            checked={requireApproval}
            onChange={setApproval}
          />
        </div>
        <Problem>{problem}</Problem>
        {changed && (
          <Button type="submit" wide busy={busy}>
            Save changes
          </Button>
        )}
      </form>
    </Section>
  );
}

function AuditSheet({ view, onClose }: { view: GroupView; onClose: () => void }) {
  const audit = useAudit(view.id);
  return (
    <Sheet title="History of changes" onClose={onClose}>
      {!audit.data ? (
        <Loading />
      ) : (
        <div className="card">
          {audit.data.map((event) => (
            <Item
              key={event.id}
              title={`${view.nameOf(event.actorId)} ${AUDIT[event.action] ?? event.action}`}
              detail={`${formatDate(toIsoDate(event.createdAt))}${event.reason ? ` · ${event.reason}` : ''}`}
            />
          ))}
        </div>
      )}
    </Sheet>
  );
}

type Confirm = 'leave' | 'archive' | null;

function ConfirmSheet({
  view,
  kind,
  onClose,
}: {
  view: GroupView;
  kind: 'leave' | 'archive';
  onClose: () => void;
}) {
  const { busy, problem, run } = useCommand();
  const navigate = useNavigate();
  const leaving = kind === 'leave';
  const archiving = view.group.status === 'active';
  const open = view.ledger.people().size > 0;
  const title = leaving
    ? `Leave ${view.group.name}?`
    : archiving
      ? 'Archive this group?'
      : 'Open this group again?';

  return (
    <Sheet title={title} onClose={onClose}>
      {(close) => (
        <>
          <p className="muted">
            {leaving
              ? 'You can leave once you owe nothing and nobody owes you. Past expenses stay.'
              : archiving
                ? `Nothing can be added while it is archived.${open ? ' Some balances are still open.' : ''}`
                : 'People can add expenses again.'}
          </p>
          <Problem>{problem}</Problem>
          <Button
            wide
            look={leaving || archiving ? 'danger' : 'primary'}
            busy={busy}
            onClick={async () => {
              const done = leaving
                ? await run('leaveGroup', { groupId: view.id })
                : await run('setGroupArchived', { groupId: view.id, archived: archiving });
              if (done.status !== 'done') return;
              close();
              if (leaving) void navigate('/groups', { replace: true });
            }}
          >
            {leaving ? 'Leave group' : archiving ? 'Archive' : 'Open again'}
          </Button>
        </>
      )}
    </Sheet>
  );
}

function Content({ view }: { view: GroupView }) {
  const { uid } = useMe();
  const today = useToday();
  const [params] = useSearchParams();
  const invite = useRef<HTMLDivElement>(null);
  const [member, setMember] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [history, setHistory] = useState(false);
  const archived = view.group.status === 'archived';
  const can = (action: ActionId) =>
    isAllowed(action, view.me.role, { archived, conditionMet: true });
  const invited = params.has('invite');
  useEffect(() => {
    if (invited) invite.current?.scrollIntoView({ block: 'start' });
  }, [invited]);

  /** Whether the sheet of this person would offer anything. */
  const manageable = (id: string, role: Role) =>
    id !== uid &&
    role !== 'owner' &&
    (can('A16') || can('A17')) &&
    (role === 'member' || can('A17'));

  return (
    <div className="stack loose">
      {can('A14') && (
        <div ref={invite}>
          <InviteSection view={view} />
        </div>
      )}
      {can('A15') && view.pending.length > 0 && <Requests view={view} />}
      <Section title={`${view.active.length} ${view.active.length === 1 ? 'person' : 'people'}`}>
        <div className="card">
          {view.active.map(({ id, displayName, role }) => {
            const balance = view.ledger.position(id);
            return (
              <Item
                key={id}
                start={<Avatar id={id} name={displayName} />}
                title={view.nameOf(id)}
                detail={
                  balance === 0
                    ? ROLE[role]
                    : `${ROLE[role]} · ${balance > 0 ? 'is owed' : 'owes'} ${rupees(Math.abs(balance))}`
                }
                onClick={manageable(id, role) ? () => setMember(id) : undefined}
                chevron={manageable(id, role)}
              />
            );
          })}
        </div>
        {!can('A14') && !archived && (
          <p className="small muted" style={{ padding: '8px 6px 0' }}>
            Ask the owner or an admin to invite someone.
          </p>
        )}
      </Section>
      {can('A12') && <Details key={view.group.version} view={view} />}
      <Section title="More">
        <div className="card">
          <Item
            start={<IconTile icon={Download} />}
            title="Export to a spreadsheet"
            detail="CSV file of this group"
            onClick={() => {
              exportCsv(uid, [view], [], today).catch(() => toast('The export did not work.'));
            }}
          />
          {can('A23') && (
            <Item
              start={<IconTile icon={History} />}
              title="History of changes"
              onClick={() => setHistory(true)}
              chevron
            />
          )}
          {isAllowed('A13', view.me.role, { archived, conditionMet: true }) && (
            <Item
              start={<IconTile icon={Archive} />}
              title={archived ? 'Open this group again' : 'Archive this group'}
              onClick={() => setConfirm('archive')}
              chevron
            />
          )}
          {view.me.role !== 'owner' && (
            <Item
              start={<IconTile icon={LogOut} hue="var(--danger)" />}
              title="Leave group"
              onClick={() => setConfirm('leave')}
              chevron
            />
          )}
        </div>
        {view.me.role === 'owner' && view.active.length > 1 && (
          <p className="small muted" style={{ padding: '8px 6px 0' }}>
            To leave, first make someone else the owner.
          </p>
        )}
      </Section>
      {member && <MemberSheet view={view} personId={member} onClose={() => setMember(null)} />}
      {confirm && <ConfirmSheet view={view} kind={confirm} onClose={() => setConfirm(null)} />}
      {history && <AuditSheet view={view} onClose={() => setHistory(false)} />}
    </div>
  );
}

export function GroupSettings() {
  const { groupId = '' } = useParams();
  const view = useGroup(groupId);
  return (
    <Page title="Members and settings" back={`/groups/${groupId}`}>
      {view ? (
        <Content key={view.id} view={view} />
      ) : view === undefined ? (
        <Loading />
      ) : (
        <Empty icon={Archive} title="This group is not available" />
      )}
    </Page>
  );
}
