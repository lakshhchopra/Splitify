import { useState } from 'react';

import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { TextField } from '@/components/form';
import { Row, Section } from '@/components/layout';
import { Failure } from '@/components/state-views';
import { personName } from '@/domain/views';
import { confirm } from '@/features/confirm';
import { useCommand } from '@/features/data/use-command';
import { formatTime } from '@/features/format';
import { useGroup } from '@/features/groups/use-group';

export function Comments({
  rootId,
  groupId,
}: {
  readonly rootId: string;
  readonly groupId: string;
}) {
  const context = useGroup(groupId);
  const { busy, failure, setFailure, run } = useCommand();
  const [text, setText] = useState('');
  if (context === null) return null;
  const { snapshot, can } = context;
  const comments = snapshot.comments
    .filter((c) => c.expense_root_id === rootId && c.deleted_at === null)
    .sort((a, b) => a.created_at.localeCompare(b.created_at));
  const waiting = snapshot.outbox.filter(
    (i) => i.type === 'add_comment' && i.payload.expense_root_id === rootId && i.state !== 'acked',
  );

  const send = async () => {
    if (text.trim() === '') return setFailure('Write a comment first.');
    const payload = { group_id: groupId, expense_root_id: rootId, body: text.trim() };
    if ((await run('add_comment', payload)) !== null) setText('');
  };
  const remove = async (id: string) => {
    if (await confirm('Delete this comment?', 'This cannot be undone.', 'Delete')) {
      await run('delete_comment', { comment_id: id });
    }
  };

  return (
    <Section title="Comments">
      {comments.map(({ id, body, author_id: author, created_at: at }) => (
        <Comment
          key={id}
          body={body}
          person={{ id: author, name: personName(snapshot, author) }}
          details={`${personName(snapshot, author)}, ${formatTime(at)}`}
          onDelete={author === snapshot.me && can('A3') ? () => void remove(id) : undefined}
        />
      ))}
      {waiting.map(({ opId, payload }) => (
        <Row key={opId} title={String(payload.body)} subtitle="Not sent yet" href="/unsent" />
      ))}
      <Failure message={failure} />
      {can('A3') && (
        <>
          <TextField
            label="Add a comment"
            value={text}
            onChangeText={setText}
            maxLength={1000}
            multiline
          />
          <Button
            label="Send"
            icon="send-outline"
            variant="secondary"
            busy={busy}
            onPress={() => void send()}
          />
        </>
      )}
      {!can('A3') && comments.length === 0 && <AppText color="textMuted">No comments.</AppText>}
    </Section>
  );
}

interface CommentProps {
  readonly body: string;
  readonly person: { readonly id: string; readonly name: string };
  readonly details: string;
  readonly onDelete?: () => void;
}

function Comment({ body, person, details, onDelete }: CommentProps) {
  return (
    <>
      <Row person={person} title={body} subtitle={details} />
      {onDelete && <Button label="Delete my comment" variant="secondary" onPress={onDelete} />}
    </>
  );
}
