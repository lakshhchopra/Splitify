import Constants from 'expo-constants';
import {
  createContext,
  use,
  useCallback,
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { AppState } from 'react-native';

import { AppText } from '@/components/app-text';
import { Button } from '@/components/button';
import { LoadingView, MessageView } from '@/components/state-views';
import { AppOutdatedError } from '@/data/local/migrations';
import type { DataState, SyncEngine } from '@/data/sync/sync-engine';
import type { Snapshot } from '@/domain/records';
import { clearExports } from '@/features/profile/export-file';
import type { Services } from '@/services';

import { OnboardingScreen } from './onboarding-screen';

interface DataContextValue extends DataState {
  readonly snapshot: Snapshot;
  readonly engine: SyncEngine;
  readonly remote: Services['remote'];
}

const DataContext = createContext<DataContextValue | null>(null);

const SYNC_INTERVAL_MS = 60_000;

interface DataProviderProps {
  readonly services: Services;
  readonly userId: string;
  /** Lets a person leave when their local data cannot be opened. */
  readonly onReset: () => void;
  readonly children: ReactNode;
}

type OpenState = SyncEngine | 'opening' | 'outdated' | { readonly failure: string };

/** Opens the signed-in person's encrypted database and keeps it up to date. */
export function DataProvider({ services, userId, onReset, children }: DataProviderProps) {
  const [state, setState] = useState<OpenState>('opening');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    let opened: SyncEngine | undefined;
    services.openData(userId).then(
      (engine) => {
        opened = engine;
        if (active) setState(engine);
        else void engine.stop();
      },
      (error: unknown) =>
        active &&
        setState(error instanceof AppOutdatedError ? 'outdated' : { failure: String(error) }),
    );
    return () => {
      active = false;
      void opened?.stop();
    };
  }, [services, userId, attempt]);

  useEffect(() => {
    clearExports();
    return clearExports;
  }, []);

  if (state === 'opening') return <LoadingView label="Opening your data" />;
  if (state === 'outdated') return <UpdateNeeded />;
  if ('failure' in state) {
    return (
      <MessageView
        title="Your data could not be opened"
        message="The encrypted data on this phone could not be read. Try again. If this keeps happening, delete the data on this phone and sign in again."
      >
        <AppText variant="caption" color="textMuted">
          {state.failure}
        </AppText>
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
  return (
    <SyncedData engine={state} remote={services.remote} onSignOut={onReset}>
      {children}
    </SyncedData>
  );
}

function UpdateNeeded() {
  return (
    <MessageView
      title="Update needed"
      message="This version of the app is too old. Install the latest version to continue."
    />
  );
}

interface SyncedDataProps {
  readonly engine: SyncEngine;
  readonly remote: Services['remote'];
  readonly onSignOut: () => void;
  readonly children: ReactNode;
}

function SyncedData({ engine, remote, onSignOut, children }: SyncedDataProps) {
  const state = useSyncExternalStore(engine.subscribe, engine.getState);
  const { snapshot, lastSyncedAt, phase } = state;
  const me = snapshot?.me ?? null;

  useEffect(() => {
    const syncIfVisible = () => {
      if (AppState.currentState === 'active') void engine.sync();
    };
    void engine.sync();
    const timer = setInterval(syncIfVisible, SYNC_INTERVAL_MS);
    const subscription = AppState.addEventListener('change', syncIfVisible);
    return () => {
      clearInterval(timer);
      subscription.remove();
    };
  }, [engine]);

  useEffect(
    () => (me === null ? undefined : remote.onNotice(me, () => void engine.sync())),
    [engine, remote, me],
  );

  const value = useMemo(
    () => (snapshot === null ? null : { ...state, snapshot, engine, remote }),
    [state, snapshot, engine, remote],
  );

  const installed = Constants.expoConfig?.android?.versionCode ?? Number.MAX_SAFE_INTEGER;
  if (snapshot !== null && snapshot.min_version_code > installed) return <UpdateNeeded />;
  if (value === null || lastSyncedAt === null) {
    if (phase === 'idle' || phase === 'syncing') return <LoadingView label="Getting your data" />;
    return (
      <MessageView
        title="We could not get your data"
        message="The first start needs a connection. Check your internet and try again."
      >
        <Button label="Try again" onPress={() => void engine.sync()} />
        <Button label="Sign out" variant="secondary" onPress={onSignOut} />
      </MessageView>
    );
  }
  if (me === null) {
    return (
      <OnboardingScreen
        onAccept={async (name) => {
          await remote.acceptTerms(name);
          await engine.sync();
        }}
        onSignOut={onSignOut}
      />
    );
  }
  return <DataContext value={value}>{children}</DataContext>;
}

export function useData(): DataContextValue {
  const value = use(DataContext);
  if (value === null) throw new Error('useData must be used inside DataProvider');
  return value;
}

export function useSnapshot(): Snapshot {
  return useData().snapshot;
}

/** Pull-to-refresh. Background syncs do not show the spinner. */
export function useRefresh() {
  const { engine } = useData();
  const [refreshing, setRefreshing] = useState(false);
  const onRefresh = useCallback(() => {
    setRefreshing(true);
    void engine.sync().finally(() => setRefreshing(false));
  }, [engine]);
  return { refreshing, onRefresh };
}
