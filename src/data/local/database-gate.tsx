import { useEffect, useState, type ReactNode } from 'react';

import { Button } from '@/components/button';
import { LoadingView, MessageView } from '@/components/state-views';

import type { LocalDatabase } from './local-database';
import { AppOutdatedError } from './migrations';

interface DatabaseGateProps {
  readonly localDatabase: Pick<LocalDatabase, 'open'>;
  readonly userId: string;
  /** Lets a person leave when their local data cannot be opened. */
  readonly onReset: () => void;
  readonly children: ReactNode;
}

type OpenState = 'opening' | 'open' | 'outdated' | 'failed';

/** Shows its children only when the signed-in user's encrypted database is open. */
export function DatabaseGate({ localDatabase, userId, onReset, children }: DatabaseGateProps) {
  const [state, setState] = useState<OpenState>('opening');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    localDatabase.open(userId).then(
      () => active && setState('open'),
      (error: unknown) =>
        active && setState(error instanceof AppOutdatedError ? 'outdated' : 'failed'),
    );
    return () => {
      active = false;
    };
  }, [localDatabase, userId, attempt]);

  if (state === 'open') return children;
  if (state === 'opening') return <LoadingView label="Opening your data" />;
  if (state === 'outdated') {
    return (
      <MessageView
        title="Update needed"
        message="A newer version of the app was used on this phone. Install the latest version to continue."
      />
    );
  }
  return (
    <MessageView
      title="Your data could not be opened"
      message="The encrypted data on this phone could not be read. Try again. If this keeps happening, delete the data on this phone and sign in again."
    >
      <Button
        label="Try again"
        onPress={() => {
          setState('opening');
          setAttempt((value) => value + 1);
        }}
      />
      <Button label="Delete data and sign out" variant="danger" onPress={onReset} />
    </MessageView>
  );
}
