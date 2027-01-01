import { Notice } from '@/components/layout';
import { Screen, type ScreenProps } from '@/components/screen';

import { useData, useRefresh } from './data-context';

const PROBLEMS = {
  offline: 'You are offline. Showing the last saved data.',
  session: 'Your session needs attention. Sign out and sign in again.',
  error: 'Syncing did not work. Pull down to try again.',
  idle: null,
  syncing: null,
} as const;

type DataScreenProps = Omit<ScreenProps, 'refreshing' | 'onRefresh' | 'centered'>;

/** A page that shows synced data: it can be refreshed, and it says when the data may be old. */
export function DataScreen({ children, ...props }: DataScreenProps) {
  const { phase } = useData();
  const problem = PROBLEMS[phase];
  return (
    <Screen {...props} {...useRefresh()}>
      {problem !== null && (
        <Notice icon={phase === 'offline' ? 'cloud-off-outline' : 'alert-circle-outline'}>
          {problem}
        </Notice>
      )}
      {children}
    </Screen>
  );
}
