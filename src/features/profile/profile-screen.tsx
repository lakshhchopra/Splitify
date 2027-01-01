import Constants from 'expo-constants';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { TextField } from '@/components/form';
import { Avatar } from '@/components/icon';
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

import { spacing } from '@/theme/tokens';

import { shareFile } from './export-file';

export function ProfileScreen() {
  const { state } = useSession();
  const { snapshot, lastSyncedAt } = useData();
  const { busy, signOut } = useSignOut();
  const email = state.status === 'authenticated' ? state.user.email : null;
  const name = snapshot.people.find((p) => p.id === snapshot.me)?.name ?? '';

  return (
    <DataScreen main title="Profile">
      <View style={styles.person}>
        <Avatar id={snapshot.me ?? ''} name={name} size={80} />
        <AppText variant="heading">{name}</AppText>
        {email !== null && <AppText color="textMuted">{email}</AppText>}
      </View>
      <NameForm key={name} name={name} />
      <Section>
        <Row icon="chart-donut" title="My spending" href="/spending" />
        <Row icon="shield-lock-outline" title="Privacy" href="/privacy" />
        <Row
          icon="account-remove-outline"
          tone="danger"
          title="Delete my account"
          href="/account"
        />
      </Section>
      <Export />
      <Button
        icon="logout"
        label="Sign out"
        variant="secondary"
        busy={busy}
        onPress={() => void signOut()}
      />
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
      <TextField
        label="Your name"
        icon="account-outline"
        value={name}
        onChangeText={setName}
        maxLength={60}
      />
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
        icon="file-delimited-outline"
        label="Spreadsheet (CSV)"
        variant="secondary"
        busy={busy}
        onPress={() => void perform(() => shareFile(fileName('csv'), toCsv(snapshot), 'text/csv'))}
      />
      <Button
        icon="code-json"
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

const styles = StyleSheet.create({
  person: { alignItems: 'center', gap: spacing.xs, paddingBottom: spacing.sm },
});
