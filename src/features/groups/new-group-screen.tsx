import { useRouter } from 'expo-router';
import { useState } from 'react';

import { Button } from '@/components/button';
import { TextField } from '@/components/form';
import { EmptyState } from '@/components/layout';
import { Screen } from '@/components/screen';
import { Failure } from '@/components/state-views';
import { useCommand } from '@/features/data/use-command';

export function NewGroupScreen() {
  const router = useRouter();
  const { busy, failure, setFailure, run } = useCommand();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');

  const create = async () => {
    if (name.trim() === '') return setFailure('Enter a name for the group.');
    const result = await run('create_group', {
      name: name.trim(),
      description: description.trim(),
    });
    if (result !== null) router.replace(`/group/${String(result.group_id)}`);
  };

  return (
    <Screen title="New group">
      <EmptyState
        icon="account-multiple-plus-outline"
        title="Who do you share with?"
        message="Name the group first. You can invite people in the next step."
      />
      <TextField
        label="Name"
        hint="For example Flat 302"
        icon="home-outline"
        value={name}
        onChangeText={setName}
        maxLength={80}
      />
      <TextField
        icon="text"
        label="Description (optional)"
        value={description}
        onChangeText={setDescription}
        maxLength={500}
        multiline
      />
      <Failure message={failure} />
      <Button icon="check" label="Create group" busy={busy} onPress={() => void create()} />
    </Screen>
  );
}
