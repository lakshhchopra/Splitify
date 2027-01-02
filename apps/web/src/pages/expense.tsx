import { Camera, Copy, Pencil, Send, Trash2, Undo2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';

import {
  CATEGORIES,
  formatDate,
  isAllowed,
  parseAmount,
  toIsoDate,
  type ActionId,
  type Attachment,
  type Entry,
  type ExpenseRecord,
} from '@domain';

import { rupees } from '../data/split';
import { useExpense, useGroup, useMe, type GroupView } from '../data/groups';
import { loadReceipt, shrinkPhoto, uploadPhoto } from '../data/image';
import type { WithId } from '../data/live';
import { useCommand } from '../data/use-command';
import { AmountInput } from '../ui/amount';
import { CategoryTile } from '../ui/category';
import { Page } from '../ui/page';
import { Avatar, Button, Empty, Item, Loading, Money, Problem, Section } from '../ui/parts';
import { ReasonSheet, Sheet } from '../ui/sheet';
import { toast } from '../ui/toast';

const METHOD = {
  equal: 'split equally',
  exact: 'by amounts',
  percentage: 'by percentages',
  shares: 'by shares',
  custom: 'equally, with extras',
} as const;

const RECEIPT_STATE = { pending: 'Checking…', failed: 'Not accepted' } as const;

function Photo({
  groupId,
  attachment,
  onOpen,
}: {
  groupId: string;
  attachment: WithId<Attachment>;
  onOpen: (url: string | null) => void;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const ready = attachment.status === 'uploaded';
  useEffect(() => {
    if (!ready) return;
    let current = true;
    loadReceipt(groupId, attachment.id).then(
      (next) => {
        if (current) setUrl(next);
      },
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [ready, groupId, attachment.id]);

  return (
    <button type="button" className="photo" aria-label="Open receipt" onClick={() => onOpen(url)}>
      {url ? (
        <img src={url} alt="Receipt" />
      ) : (
        <span>
          {attachment.status === 'failed'
            ? RECEIPT_STATE.failed
            : attachment.status === 'pending'
              ? RECEIPT_STATE.pending
              : 'Loading…'}
        </span>
      )}
    </button>
  );
}

function Receipts({
  view,
  record,
  attachments,
  canDelete,
}: {
  view: GroupView;
  record: WithId<ExpenseRecord>;
  attachments: readonly WithId<Attachment>[];
  canDelete: (uploadedBy: string) => boolean;
}) {
  const [uploading, setUploading] = useState(false);
  const [open, setOpen] = useState<{ id: string; url: string | null } | null>(null);
  const [removing, setRemoving] = useState(false);
  const { busy, problem, setProblem, run } = useCommand();
  const active = view.group.status === 'active';
  const chosen = attachments.find(({ id }) => id === open?.id);

  const add = async (file: File) => {
    setUploading(true);
    setProblem(null);
    try {
      const photo = await shrinkPhoto(file);
      const done = await run('createAttachment', {
        groupId: view.id,
        recordId: record.id,
        sizeBytes: photo.size,
      });
      if (done.status === 'done') await uploadPhoto(done.result.path, photo);
    } catch (error) {
      setProblem(
        error instanceof Error && !('code' in error)
          ? error.message
          : 'The photo could not be uploaded. Check the connection and try again.',
      );
    } finally {
      setUploading(false);
    }
  };

  if (!active && attachments.length === 0) return null;
  return (
    <Section title="Receipts">
      <div className="photos">
        {attachments.map((attachment) => (
          <Photo
            key={attachment.id}
            groupId={view.id}
            attachment={attachment}
            onOpen={(url) => setOpen({ id: attachment.id, url })}
          />
        ))}
        {active && attachments.length < 5 && (
          <label className="photo" style={{ cursor: 'pointer' }}>
            <span>
              {uploading ? <span className="spinner" /> : <Camera size={22} aria-hidden />}
              <br />
              Add photo
            </span>
            <input
              type="file"
              accept="image/*"
              className="visually-hidden"
              disabled={uploading}
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = '';
                if (file) void add(file);
              }}
            />
          </label>
        )}
      </div>
      <Problem>{problem}</Problem>
      {open && chosen && !removing && (
        <Sheet title="Receipt" onClose={() => setOpen(null)}>
          {open.url && (
            <img src={open.url} alt="Receipt" style={{ width: '100%', borderRadius: 18 }} />
          )}
          {chosen.status === 'failed' && <p className="notice warn">{chosen.failure}</p>}
          <p className="small muted center">
            Added by {view.nameOf(chosen.uploadedBy)}. A photo is not proof of a payment.
          </p>
          {canDelete(chosen.uploadedBy) && (
            <Button look="text-danger" wide icon={Trash2} onClick={() => setRemoving(true)}>
              Delete receipt
            </Button>
          )}
        </Sheet>
      )}
      {open && chosen && removing && (
        <ReasonSheet
          title="Delete receipt"
          message="The photo is removed for everyone."
          confirm="Delete receipt"
          suggestions={['Wrong photo', 'Not needed']}
          busy={busy}
          problem={problem}
          onClose={() => {
            setRemoving(false);
            setOpen(null);
          }}
          onConfirm={async (reason) => {
            const done = await run('deleteAttachment', {
              groupId: view.id,
              attachmentId: chosen.id,
              reason,
            });
            return done.status === 'done';
          }}
        />
      )}
    </Section>
  );
}

function Comments({
  view,
  recordId,
  comments,
}: {
  view: GroupView;
  recordId: string;
  comments: readonly { id: string; authorId: string; body: string; createdAt: number }[];
}) {
  const { uid } = useMe();
  const [body, setBody] = useState('');
  const { busy, problem, run } = useCommand();
  const active = view.group.status === 'active';

  const send = async () => {
    if (!body.trim()) return;
    const done = await run(
      'addComment',
      { groupId: view.id, recordId, body: body.trim() },
      { label: 'Comment' },
    );
    if (done.status !== 'failed') setBody('');
    if (done.status === 'queued') toast('The comment is sent when you are online.');
  };

  if (!active && comments.length === 0) return null;
  return (
    <Section title="Comments">
      <div className="stack">
        {comments.map((comment) => (
          <div key={comment.id} className={comment.authorId === uid ? 'mine' : ''}>
            <p
              className="tiny muted"
              style={{
                padding: '0 6px 2px',
                textAlign: comment.authorId === uid ? 'right' : 'left',
              }}
            >
              {view.nameOf(comment.authorId)} · {formatDate(toIsoDate(comment.createdAt))}
              {comment.authorId === uid && active && (
                <>
                  {' · '}
                  <button
                    type="button"
                    className="owe"
                    onClick={() =>
                      void run('deleteComment', { groupId: view.id, commentId: comment.id })
                    }
                  >
                    Delete
                  </button>
                </>
              )}
            </p>
            <div className="bubble">{comment.body}</div>
          </div>
        ))}
        {active && (
          <form
            className="write"
            onSubmit={(event) => {
              event.preventDefault();
              void send();
            }}
          >
            <input
              aria-label="Comment"
              placeholder="Add a comment"
              value={body}
              maxLength={1000}
              enterKeyHint="send"
              onChange={(event) => setBody(event.target.value)}
            />
            <button
              type="submit"
              className="round"
              aria-label="Send"
              disabled={busy || !body.trim()}
            >
              <Send size={18} aria-hidden />
            </button>
          </form>
        )}
        <Problem>{problem}</Problem>
      </div>
    </Section>
  );
}

function RefundSheet({
  view,
  record,
  onClose,
}: {
  view: GroupView;
  record: WithId<ExpenseRecord>;
  onClose: () => void;
}) {
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const { busy, problem, setProblem, run } = useCommand();
  const left = record.total - record.refunded;

  return (
    <Sheet title="Money came back" onClose={onClose}>
      {(close) => (
        <form
          className="stack"
          onSubmit={async (event) => {
            event.preventDefault();
            const parsed = parseAmount(amount);
            if (!parsed.ok) return setProblem(parsed.message);
            if (parsed.value > left) return setProblem(`Only ${rupees(left)} is left.`);
            if (reason.trim().length < 3) return setProblem('Say what came back.');
            const done = await run('refundExpense', {
              groupId: view.id,
              recordId: record.id,
              expectedHeadId: record.headId,
              amount: parsed.value,
              reason,
            });
            if (done.status === 'done') close();
          }}
        >
          <p className="muted">
            For a return or a discount. Everyone’s part gets smaller in proportion.
          </p>
          <AmountInput label="Refunded amount" value={amount} onChange={setAmount} autoFocus />
          <div className="card">
            <label className="field">
              <span className="field-label">What came back?</span>
              <input value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} />
            </label>
          </div>
          <Problem>{problem}</Problem>
          <Button type="submit" wide busy={busy}>
            Record refund
          </Button>
        </form>
      )}
    </Sheet>
  );
}

function History({
  view,
  record,
  entries,
  canUndo,
}: {
  view: GroupView;
  record: WithId<ExpenseRecord>;
  entries: readonly WithId<Entry>[];
  canUndo: boolean;
}) {
  const [undoing, setUndoing] = useState<string | null>(null);
  const { busy, problem, run } = useCommand();
  const changes = new Set(entries.filter((e) => e.kind === 'revision').map((e) => e.seq));
  const undone = new Set(entries.filter((e) => e.kind === 'reversal').map((e) => e.targetId));
  const shown = entries.filter((e) => !(e.kind === 'reversal' && changes.has(e.seq))).reverse();

  const text = (entry: Entry) => {
    const who = view.nameOf(entry.createdBy);
    if (entry.kind === 'expense') return `${who} added ${rupees(entry.total)}`;
    if (entry.kind === 'revision') return `${who} changed it to ${rupees(entry.total)}`;
    if (entry.kind === 'refund') return `${who} recorded ${rupees(entry.total)} back`;
    return entry.sign === 1 ? `${who} undid a refund` : `${who} deleted it`;
  };

  return (
    <Section title="History">
      <div className="card">
        {shown.map((entry) => (
          <div key={entry.id} className="item flat">
            <span className="grow">
              <span className="strong" style={{ display: 'block' }}>
                {text(entry)}
              </span>
              <span className="small muted">
                {formatDate(toIsoDate(entry.createdAt))}
                {entry.reason ? ` · ${entry.reason}` : ''}
              </span>
            </span>
            {canUndo && entry.kind === 'refund' && !undone.has(entry.id) && (
              <Button small look="soft" icon={Undo2} onClick={() => setUndoing(entry.id)}>
                Undo
              </Button>
            )}
          </div>
        ))}
      </div>
      {undoing && (
        <ReasonSheet
          title="Undo the refund"
          message="The amounts go back to what they were before it."
          confirm="Undo refund"
          suggestions={['Recorded by mistake']}
          busy={busy}
          problem={problem}
          onClose={() => setUndoing(null)}
          onConfirm={async (reason) => {
            const done = await run('undoRefund', { groupId: view.id, entryId: undoing, reason });
            return done.status === 'done';
          }}
        />
      )}
      <p className="tiny muted" style={{ padding: '8px 6px 0' }}>
        Added by {view.nameOf(record.authorId)}. Nothing in the history can be changed.
      </p>
    </Section>
  );
}

function Content({ view, recordId }: { view: GroupView; recordId: string }) {
  const { uid } = useMe();
  const navigate = useNavigate();
  const { record, entries, comments, attachments } = useExpense(view.id, recordId);
  const [sheet, setSheet] = useState<'delete' | 'refund' | null>(null);
  const { busy, problem, run } = useCommand();

  if (record.data === undefined && !record.error) return <Loading />;
  const expense = record.data;
  if (!expense) {
    return <Empty icon={Trash2} title="This expense is not available" />;
  }

  const archived = view.group.status === 'archived';
  const mine = expense.authorId === uid;
  const authorIsMember = view.people.get(expense.authorId)?.role === 'member';
  /** My own records, or those that my role lets me change. */
  const can = (own: ActionId, others: ActionId, author = mine, ofMember = authorIsMember) =>
    isAllowed(author ? own : others, view.me.role, {
      archived,
      conditionMet: author ? true : ofMember,
    });
  const deleted = expense.status === 'deleted';
  const canEdit = !deleted && expense.refunded === 0 && can('A5', 'A7');
  const canRefund = !deleted && expense.refunded < expense.total && can('A6', 'A7');
  const canDelete = !deleted && expense.refunded === 0 && can('A6', 'A7');
  const amounts = (values: Record<string, number>) =>
    Object.entries(values)
      .filter(([, amount]) => amount !== 0)
      .sort(([a], [b]) => (a === uid ? -1 : b === uid ? 1 : 0));

  return (
    <div className="stack loose">
      <div className="center stack" style={{ justifyItems: 'center', gap: 6 }}>
        <CategoryTile category={expense.category} size={56} />
        <p className="heading">{expense.description}</p>
        <p className="display">
          <Money paise={expense.total - expense.refunded} />
        </p>
        <p className="muted small">
          {formatDate(expense.occurredOn)} · {CATEGORIES[expense.category]} ·{' '}
          {METHOD[expense.splitMethod]}
          {expense.revisedAt ? ' · changed' : ''}
        </p>
        {expense.tags.length > 0 && (
          <p className="small muted">{expense.tags.map((tag) => `#${tag}`).join(' ')}</p>
        )}
      </div>

      {deleted && <p className="notice warn">This expense was deleted. It does not count.</p>}
      {expense.refunded > 0 && (
        <p className="notice">
          {rupees(expense.refunded)} of {rupees(expense.total)} was refunded.
        </p>
      )}
      {expense.note && <p className="card pad">{expense.note}</p>}

      {!deleted && (
        <>
          <Section title="Paid by">
            <div className="card">
              {amounts(expense.netPaid).map(([id, amount]) => (
                <Item
                  key={id}
                  start={<Avatar id={id} name={view.fullName(id)} />}
                  title={view.nameOf(id)}
                  end={<Money paise={amount} />}
                />
              ))}
            </div>
          </Section>
          <Section title="Who was there">
            <div className="card">
              {amounts(expense.netShares).map(([id, amount]) => (
                <Item
                  key={id}
                  start={<Avatar id={id} name={view.fullName(id)} />}
                  title={view.nameOf(id)}
                  end={<Money paise={amount} className={id === uid ? 'owe' : ''} />}
                />
              ))}
            </div>
          </Section>
        </>
      )}

      {!archived && !deleted && (
        <div className="actions">
          {canEdit && (
            <Link className="action" to={`/groups/${view.id}/records/${recordId}/edit`}>
              <Pencil size={20} aria-hidden />
              Edit
            </Link>
          )}
          <Link className="action" to={`/groups/${view.id}/add`} state={{ copyOf: recordId }}>
            <Copy size={20} aria-hidden />
            Add again
          </Link>
          {canRefund && (
            <button type="button" className="action" onClick={() => setSheet('refund')}>
              <Undo2 size={20} aria-hidden />
              Refund
            </button>
          )}
          {canDelete && (
            <button type="button" className="action" onClick={() => setSheet('delete')}>
              <Trash2 size={20} aria-hidden className="owe" />
              Delete
            </button>
          )}
        </div>
      )}
      {expense.refunded > 0 && !archived && (
        <p className="small muted center">To change or delete it, undo the refund first.</p>
      )}

      <Receipts
        view={view}
        record={{ ...expense, id: recordId }}
        attachments={attachments}
        canDelete={(uploadedBy) =>
          can('A10', 'A11', uploadedBy === uid, view.people.get(uploadedBy)?.role === 'member')
        }
      />
      <Comments view={view} recordId={recordId} comments={comments} />
      <History
        view={view}
        record={{ ...expense, id: recordId }}
        entries={entries}
        canUndo={!deleted && can('A6', 'A7')}
      />

      {sheet === 'refund' && (
        <RefundSheet
          view={view}
          record={{ ...expense, id: recordId }}
          onClose={() => setSheet(null)}
        />
      )}
      {sheet === 'delete' && (
        <ReasonSheet
          title="Delete expense"
          message="It stops counting for everyone. The history keeps a record of it."
          confirm="Delete expense"
          suggestions={['Added twice', 'Added by mistake', 'Did not happen']}
          busy={busy}
          problem={problem}
          onClose={() => setSheet(null)}
          onConfirm={async (reason) => {
            const done = await run('deleteExpense', {
              groupId: view.id,
              recordId,
              expectedHeadId: expense.headId,
              reason,
            });
            if (done.status !== 'done') return false;
            toast('Expense deleted');
            void navigate(`/groups/${view.id}`, { replace: true });
            return true;
          }}
        />
      )}
    </div>
  );
}

export function ExpensePage() {
  const { groupId = '', recordId = '' } = useParams();
  const view = useGroup(groupId);
  return (
    <Page title="Expense" back={`/groups/${groupId}`} head={false}>
      {view ? (
        <Content key={recordId} view={view} recordId={recordId} />
      ) : view === undefined ? (
        <Loading />
      ) : (
        <Empty icon={Trash2} title="This expense is not available" />
      )}
    </Page>
  );
}
