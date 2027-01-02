import {
  ChartColumn,
  Download,
  FileJson,
  HandCoins,
  LogOut,
  Pencil,
  ReceiptText,
  ShieldCheck,
  Smartphone,
  Trash2,
} from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';

import { formatDate, toIsoDate } from '@domain';

import { rupees } from '../data/split';
import { exportCsv, exportJson } from '../data/export';
import { useDebts, useGroups, useMe, useStatements } from '../data/groups';
import { useInstall, useToday } from '../data/hooks';
import { useOutbox } from '../data/outbox';
import { confirmIdentity, signOut } from '../data/session';
import { settings, type Theme } from '../data/settings';
import { useCommand } from '../data/use-command';
import { Page } from '../ui/page';
import { Avatar, Button, Field, IconTile, Item, Problem, Section, Segments } from '../ui/parts';
import { Sheet } from '../ui/sheet';
import { toast } from '../ui/toast';

function NameSheet({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState(useMe().profile.displayName);
  const { busy, problem, setProblem, run } = useCommand();
  return (
    <Sheet title="Your name" onClose={onClose}>
      {(close) => (
        <form
          className="stack"
          onSubmit={async (event) => {
            event.preventDefault();
            if (!name.trim()) return setProblem('Enter your name.');
            const done = await run('updateProfile', { displayName: name });
            if (done.status === 'done') close();
          }}
        >
          <div className="card">
            <Field
              label="Name"
              value={name}
              maxLength={60}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <Problem>{problem}</Problem>
          <Button type="submit" wide busy={busy}>
            Save
          </Button>
        </form>
      )}
    </Sheet>
  );
}

function SignOutSheet({ unsent, onClose }: { unsent: number; onClose: () => void }) {
  return (
    <Sheet title="Sign out?" onClose={onClose}>
      {(close) => (
        <>
          <p className="muted">
            {unsent > 0
              ? `${unsent} ${unsent === 1 ? 'change was' : 'changes were'} not sent yet. Signing out throws ${unsent === 1 ? 'it' : 'them'} away.`
              : 'The copy of your data on this device is removed.'}
          </p>
          <Button look="danger" wide onClick={() => void signOut()}>
            {unsent > 0 ? 'Discard and sign out' : 'Sign out'}
          </Button>
          <Button look="neutral" wide onClick={close}>
            Cancel
          </Button>
        </>
      )}
    </Sheet>
  );
}

function DeleteSheet({ onClose }: { onClose: () => void }) {
  const [deleting, setDeleting] = useState(false);
  const { busy, problem, setProblem, run } = useCommand();

  const remove = async () => {
    setProblem(null);
    setDeleting(true);
    try {
      // Opens Google once more. Must run straight from the button.
      await confirmIdentity();
      const done = await run('deleteAccount', {});
      if (done.status === 'done') await signOut();
    } catch {
      setProblem('Google did not confirm that it is you. Please try again.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <Sheet title="Delete account" onClose={onClose}>
      <p className="muted">
        Your name, email and sign-in are removed for good. This cannot be undone. In groups you
        appear as “Former member”, and past expenses stay.
      </p>
      <p className="muted">You must first settle up in every group and personal debt.</p>
      <Problem>{problem}</Problem>
      <Button look="danger" wide busy={busy || deleting} onClick={() => void remove()}>
        Sign in again and delete
      </Button>
    </Sheet>
  );
}

function StatementsSheet({ onClose }: { onClose: () => void }) {
  const statements = useStatements();
  const list = [...(statements.data ?? [])].sort((a, b) => b.createdAt - a.createdAt);
  return (
    <Sheet title="Groups you left" onClose={onClose}>
      {list.length === 0 && <p className="muted center">Nothing here.</p>}
      {list.map((statement) => (
        <Section
          key={statement.id}
          title={`${statement.groupName} · ${formatDate(toIsoDate(statement.createdAt))}`}
        >
          <div className="card">
            {statement.lines.length === 0 ? (
              <Item title="Everything was settled" />
            ) : (
              statement.lines.map((line) => (
                <Item
                  key={line.name}
                  title={line.amount > 0 ? `You owed ${line.name}` : `${line.name} owed you`}
                  end={`${rupees(Math.abs(line.amount))}`}
                />
              ))
            )}
          </div>
        </Section>
      ))}
    </Sheet>
  );
}

type SheetName = 'name' | 'signOut' | 'delete' | 'statements';

export function Profile() {
  const { uid, profile } = useMe();
  const today = useToday();
  const navigate = useNavigate();
  const groups = useGroups();
  const debts = useDebts();
  const unsent = useOutbox().length;
  const install = useInstall();
  const [sheet, setSheet] = useState<SheetName | null>(null);
  const [theme, setTheme] = useState<Theme>(settings.theme);
  const go = (to: string) => () => void navigate(to, { viewTransition: true });

  const save = (kind: 'csv' | 'json') => () => {
    if (!groups || !debts) return;
    const job =
      kind === 'csv'
        ? exportCsv(uid, groups, debts, today)
        : exportJson(profile, groups, debts, today);
    job.catch(() => toast('The export did not work. Check the connection.'));
  };

  return (
    <Page title="Profile">
      <div className="stack loose">
        <div className="card">
          <Item
            start={<Avatar id={uid} name={profile.displayName} size={52} />}
            title={profile.displayName}
            detail={profile.email}
            end={<Pencil size={18} className="muted" aria-label="Change name" />}
            onClick={() => setSheet('name')}
          />
        </div>

        <Section title="Appearance">
          <Segments<Theme>
            label="Theme"
            options={[
              ['system', 'Automatic'],
              ['light', 'Light'],
              ['dark', 'Dark'],
            ]}
            value={theme}
            onChange={(next) => {
              settings.theme = next;
              setTheme(next);
            }}
          />
        </Section>

        <Section title="Your money">
          <div className="card">
            <Item
              start={<IconTile icon={ChartColumn} />}
              title="Spending"
              onClick={go('/analytics')}
              chevron
            />
            <Item
              start={<IconTile icon={HandCoins} />}
              title="People"
              onClick={go('/people')}
              chevron
            />
            <Item
              start={<IconTile icon={ReceiptText} />}
              title="Groups you left"
              onClick={() => setSheet('statements')}
              chevron
            />
          </div>
        </Section>

        <Section title="Your data">
          <div className="card">
            <Item
              start={<IconTile icon={Download} />}
              title="Export to a spreadsheet"
              detail="CSV file"
              onClick={save('csv')}
            />
            <Item
              start={<IconTile icon={FileJson} />}
              title="Download everything"
              detail="JSON file"
              onClick={save('json')}
            />
            <Item
              start={<IconTile icon={ShieldCheck} />}
              title="Privacy notice"
              onClick={go('/privacy')}
              chevron
            />
          </div>
        </Section>

        <Section title="App">
          <div className="card">
            {install ? (
              <Item
                start={<IconTile icon={Smartphone} />}
                title="Add to home screen"
                detail="Open Splitify like an app"
                onClick={install}
              />
            ) : (
              <Item
                start={<IconTile icon={Smartphone} />}
                title="Add to home screen"
                detail="In your browser menu, choose “Add to Home screen”."
              />
            )}
            <Item
              start={<IconTile icon={LogOut} hue="var(--muted)" />}
              title="Sign out"
              onClick={() => setSheet('signOut')}
              chevron
            />
            <Item
              start={<IconTile icon={Trash2} hue="var(--danger)" />}
              title="Delete account"
              onClick={() => setSheet('delete')}
              chevron
            />
          </div>
        </Section>
      </div>
      {sheet === 'name' && <NameSheet onClose={() => setSheet(null)} />}
      {sheet === 'signOut' && <SignOutSheet unsent={unsent} onClose={() => setSheet(null)} />}
      {sheet === 'delete' && <DeleteSheet onClose={() => setSheet(null)} />}
      {sheet === 'statements' && <StatementsSheet onClose={() => setSheet(null)} />}
    </Page>
  );
}
