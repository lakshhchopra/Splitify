import Constants from 'expo-constants';
import { useState } from 'react';

import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { TextField } from '@/components/form';
import { Row, Section } from '@/components/layout';
import { Failure } from '@/components/state-views';
import { toIsoDate } from '@/domain/dates';
import { toCsv, toJson } from '@/domain/export';
import { useSession } from '@/features/auth/session-context';
import { useSignOut } from '@/features/auth/use-sign-out';
import { useData } from '@/features/data/data-context';
import { DataScreen } from '@/features/data/data-screen';
import { useAction, useCommand } from '@/features/data/use-command';
import { formatTime } from '@/features/format';

import { shareFile } from './export-file';

export function ProfileScreen() {
  const { state } = useSession();
  const { snapshot, lastSyncedAt } = useData();
  const { busy, signOut } = useSignOut();
  const email = state.status === 'authenticated' ? state.user.email : null;
  const name = snapshot.people.find((p) => p.id === snapshot.me)?.name ?? '';

  return (
    <DataScreen>
      <AppText variant="title">Profile</AppText>
      {email !== null && <AppText color="textMuted">{email}</AppText>}
      <NameForm key={name} name={name} />
      <Section>
        <Row title="My spending" href="/spending" />
        <Row title="Privacy" href="/privacy" />
        <Row title="Delete my account" href="/account" />
      </Section>
      <Export />
      <Button label="Sign out" variant="secondary" busy={busy} onPress={() => void signOut()} />
      <AppText variant="caption" color="textMuted">
        {`Version ${Constants.expoConfig?.version ?? 'unknown'}`}
      </AppText>
      {lastSyncedAt !== null && (
        <AppText variant="caption" color="textMuted">
          {`Last synced ${formatTime(new Date(lastSyncedAt).toISOString())}`}
        </AppText>
      )}
    </DataScreen>
  );
}

function NameForm({ name: current }: { readonly name: string }) {
  const { busy, failure, setFailure, run } = useCommand();
  const [name, setName] = useState(current);
  const save = () => {
    if (name.trim() === '') return setFailure('Enter your name.');
    void run('update_profile', { name: name.trim() });
  };
  return (
    <>
      <TextField label="Your name" value={name} onChangeText={setName} maxLength={60} />
      <Failure message={failure} />
      {name.trim() !== current && <Button label="Save name" busy={busy} onPress={save} />}
    </>
  );
}

function Export() {
  const { snapshot } = useData();
  const { busy, failure, perform } = useAction();
  const fileName = (type: string) => `splitify-${toIsoDate(Date.now())}.${type}`;
  return (
    <Section title="Export">
      <AppText variant="caption" color="textMuted">
        The file is not encrypted. Share it only with people or apps that you trust.
      </AppText>
      <Failure message={failure} />
      <Button
        label="Spreadsheet (CSV)"
        variant="secondary"
        busy={busy}
        onPress={() => void perform(() => shareFile(fileName('csv'), toCsv(snapshot), 'text/csv'))}
      />
      <Button
        label="All my data (JSON)"
        variant="secondary"
        busy={busy}
        onPress={() =>
          void perform(() =>
            shareFile(
              fileName('json'),
              toJson(snapshot, new Date().toISOString()),
              'application/json',
            ),
          )
        }
      />
    </Section>
  );
}
