import { Archive, Plus, Users } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';

import { useGroups, useMe, type GroupView } from '../data/groups';
import { useCommand } from '../data/use-command';
import { Page } from '../ui/page';
import { Avatar, Button, Empty, Field, Item, Loading, Money, Problem, Section } from '../ui/parts';
import { Sheet } from '../ui/sheet';

export function GroupRows({ groups }: { groups: readonly GroupView[] }) {
  return (
    <div className="card">
      {groups.map((view) => (
        <Item
          key={view.id}
          start={<Avatar id={view.id} name={view.group.name} size={44} />}
          title={view.group.name}
          detail={`${view.active.length} ${view.active.length === 1 ? 'person' : 'people'}`}
          end={
            view.position === 0 ? (
              <span className="muted small">settled</span>
            ) : (
              <Money paise={view.position} tone />
            )
          }
          endDetail={view.position > 0 ? 'you are owed' : view.position < 0 ? 'you owe' : undefined}
          to={`/groups/${view.id}`}
        />
      ))}
    </div>
  );
}

function NewGroupSheet({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [created, setCreated] = useState<string | null>(null);
  const { memberships } = useMe();
  const navigate = useNavigate();
  const { busy, problem, setProblem, run } = useCommand();
  // The group appears a moment after the server made it.
  const ready = created !== null && memberships.some(({ id }) => id === created);
  useEffect(() => {
    if (!ready) return;
    // The group goes into the history first, so that "Back" from the invitation leads to it.
    void Promise.resolve(navigate(`/groups/${created}`, { replace: true })).then(() =>
      navigate(`/groups/${created}/settings?invite=1`),
    );
  }, [ready, created, navigate]);

  return (
    <Sheet title="New group" onClose={onClose}>
      <form
        className="stack"
        onSubmit={async (event) => {
          event.preventDefault();
          if (!name.trim()) return setProblem('Give the group a name.');
          const done = await run('createGroup', { name, description });
          if (done.status === 'done') setCreated(done.result.groupId);
        }}
      >
        <div className="card">
          <Field
            label="Name"
            placeholder="Flat 4B, Goa trip…"
            value={name}
            maxLength={80}
            onChange={(event) => setName(event.target.value)}
          />
          <Field
            label="About (optional)"
            value={description}
            maxLength={500}
            onChange={(event) => setDescription(event.target.value)}
          />
        </div>
        <Problem>{problem}</Problem>
        <Button type="submit" wide busy={busy || created !== null}>
          Create group
        </Button>
      </form>
    </Sheet>
  );
}

export function Groups() {
  const groups = useGroups();
  const [params, setParams] = useSearchParams();
  const creating = params.has('new');
  const open = (next: boolean) => setParams(next ? { new: '1' } : {}, { replace: true });
  const active = groups?.filter(({ group }) => group.status === 'active') ?? [];
  const archived = groups?.filter(({ group }) => group.status === 'archived') ?? [];

  return (
    <Page
      title="Groups"
      action={
        <button type="button" className="round" aria-label="New group" onClick={() => open(true)}>
          <Plus size={22} aria-hidden />
        </button>
      }
    >
      {groups === null ? (
        <Loading />
      ) : (
        <div className="stack loose">
          {groups.length === 0 && (
            <Empty
              icon={Users}
              title="No groups yet"
              action={<Button onClick={() => open(true)}>Create a group</Button>}
            >
              Create one for your flat, or open an invite link that someone sent you.
            </Empty>
          )}
          {active.length > 0 && <GroupRows groups={active} />}
          {archived.length > 0 && (
            <Section title="Archived">
              <GroupRows groups={archived} />
            </Section>
          )}
          {archived.length > 0 && (
            <p className="small muted center">
              <Archive size={14} aria-hidden /> Archived groups can be read, not changed.
            </p>
          )}
        </div>
      )}
      {creating && <NewGroupSheet onClose={() => open(false)} />}
    </Page>
  );
}
