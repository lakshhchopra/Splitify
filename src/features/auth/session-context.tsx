import {
  createContext,
  use,
  useEffect,
  useMemo,
  useSyncExternalStore,
  type ReactNode,
} from 'react';

import type { SessionController, SessionState } from './session-controller';

interface SessionContextValue {
  readonly state: SessionState;
  readonly controller: SessionController;
}

const SessionContext = createContext<SessionContextValue | null>(null);

interface SessionProviderProps {
  readonly controller: SessionController;
  readonly children: ReactNode;
}

export function SessionProvider({ controller, children }: SessionProviderProps) {
  const state = useSyncExternalStore(controller.subscribe, controller.getState);
  useEffect(() => {
    void controller.start();
  }, [controller]);
  const value = useMemo(() => ({ state, controller }), [state, controller]);
  return <SessionContext value={value}>{children}</SessionContext>;
}

export function useSession(): SessionContextValue {
  const value = use(SessionContext);
  if (value === null) throw new Error('useSession must be used inside SessionProvider');
  return value;
}
