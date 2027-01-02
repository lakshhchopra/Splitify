import { Link2, Users } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router';

import { useMe } from '../data/groups';
import { previewInvitation, type InvitationPreview } from '../data/send';
import { pendingInvitation } from '../data/settings';
import { useCommand } from '../data/use-command';
import { Avatar, Button, Empty, Loading, Problem } from '../ui/parts';

export function Join() {
  const [token] = useState(pendingInvitation.get);
  const [preview, setPreview] = useState<InvitationPreview | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [joined, setJoined] = useState<string | null>(null);
  const [waiting, setWaiting] = useState(false);
  const { memberships } = useMe();
  const navigate = useNavigate();
  const { busy, problem, run } = useCommand();

  useEffect(() => {
    document.title = 'Invitation · Splitify';
    if (!token) return;
    let current = true;
    previewInvitation(token).then(
      (next) => {
        if (current) setPreview(next);
      },
      (error: Error) => {
        if (current) setFailed(error.message);
      },
    );
    return () => {
      current = false;
    };
  }, [token]);

  // The group appears a moment after the server added me.
  const ready =
    joined !== null && memberships.some(({ id, status }) => id === joined && status === 'active');
  useEffect(() => {
    if (ready) void navigate(`/groups/${joined}`, { replace: true, viewTransition: true });
  }, [ready, joined, navigate]);

  const leave = (to: string) => {
    pendingInvitation.clear();
    void navigate(to, { replace: true });
  };

  const join = async () => {
    if (!token) return;
    const done = await run('redeemInvitation', { token });
    if (done.status !== 'done') return;
    pendingInvitation.clear();
    if (done.result.status === 'pending') setWaiting(true);
    else setJoined(done.result.groupId);
  };

  const home = (
    <Button look="neutral" onClick={() => leave('/')}>
      Go to Home
    </Button>
  );

  return (
    <main className="landing">
      <div />
      {!token ? (
        <Empty icon={Link2} title="Open an invite link" action={home}>
          This page works with the link that someone sends you.
        </Empty>
      ) : failed ? (
        <Empty icon={Link2} title="This invitation does not work" action={home}>
          {failed} Ask for a new link.
        </Empty>
      ) : waiting ? (
        <Empty icon={Users} title="Waiting for approval" action={home}>
          An owner or admin of {preview?.groupName} lets you in.
        </Empty>
      ) : !preview ? (
        <Loading rows={2} />
      ) : (
        <div className="card pad stack center" style={{ justifyItems: 'center' }}>
          <Avatar id={preview.groupId} name={preview.groupName} size={72} />
          <h1 className="title">{preview.groupName}</h1>
          <p className="muted">
            {preview.memberCount} {preview.memberCount === 1 ? 'person' : 'people'}
          </p>
          {preview.myStatus === 'active' ? (
            <>
              <p className="muted">You are already in this group.</p>
              <Button wide onClick={() => leave(`/groups/${preview.groupId}`)}>
                Open the group
              </Button>
            </>
          ) : preview.myStatus === 'pending' ? (
            <>
              <p className="muted">Your request is waiting for approval.</p>
              {home}
            </>
          ) : (
            <>
              {preview.requireApproval && (
                <p className="small muted">An owner or admin approves new people.</p>
              )}
              <Problem>{problem}</Problem>
              <Button wide busy={busy || joined !== null} onClick={() => void join()}>
                Join group
              </Button>
              <Button look="neutral" wide onClick={() => leave('/')}>
                Not now
              </Button>
            </>
          )}
        </div>
      )}
      <div />
    </main>
  );
}
