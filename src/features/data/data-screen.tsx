import type { ReactNode } from 'react';

import { AppText } from '@/components/app-text';
import { Screen } from '@/components/screen';

import { useData, useRefresh } from './data-context';

const PROBLEMS = {
  offline: 'You are offline. Showing the last saved data.',
  session: 'Your session needs attention. Sign out and sign in again.',
  error: 'Syncing did not work. Pull down to try again.',
  idle: null,
  syncing: null,
} as const;

/** A page that shows synced data: it can be refreshed, and it says when the data may be old. */
export function DataScreen({ children }: { readonly children: ReactNode }) {
  const problem = PROBLEMS[useData().phase];
  return (
    <Screen {...useRefresh()}>
      {problem !== null && (
        <AppText variant="caption" color="textMuted" accessibilityLiveRegion="polite">
          {problem}
        </AppText>
      )}
      {children}
    </Screen>
  );
}
