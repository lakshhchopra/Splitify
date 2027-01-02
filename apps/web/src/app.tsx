import type { User } from 'firebase/auth';
import { CircleAlert } from 'lucide-react';
import { useEffect, useMemo, useRef } from 'react';
import { createBrowserRouter, Navigate, Outlet, useLocation } from 'react-router';

import type { UserGroup } from '@domain';

import { MeContext, watchMemberships, watchProfile, type Me } from './data/groups';
import { useOnline } from './data/hooks';
import { useLive, type WithId } from './data/live';
import { startOutbox } from './data/outbox';
import { useSession } from './data/session';
import { pendingInvitation, settings } from './data/settings';
import { Activity } from './pages/activity';
import { Analytics } from './pages/analytics';
import { DebtForm, DebtPage } from './pages/debts';
import { ExpensePage } from './pages/expense';
import { ExpenseForm } from './pages/expense-form';
import { GroupPage } from './pages/group';
import { GroupSettings } from './pages/group-settings';
import { Groups } from './pages/groups';
import { Home } from './pages/home';
import { Join } from './pages/join';
import { DeletionInfo, Privacy } from './pages/legal';
import { People, PersonPage } from './pages/people';
import { Profile } from './pages/profile';
import { Settle } from './pages/settle';
import { Landing, Onboarding } from './pages/welcome';
import { Shell } from './shell';
import { Button, Empty, FullScreenLoading } from './ui/parts';
import { toast, Toasts } from './ui/toast';

function Crash() {
  return (
    <main className="main plain">
      <Empty
        icon={CircleAlert}
        title="Something went wrong"
        action={<Button onClick={() => location.assign('/')}>Start again</Button>}
      >
        Your data is safe. Check the connection and try again.
      </Empty>
    </main>
  );
}

/** Says so when someone else took me out of a group while the app was open. */
function useRemovalNotice(memberships: readonly WithId<UserGroup>[] | undefined) {
  const before = useRef<ReadonlySet<string> | null>(null);
  useEffect(() => {
    if (!memberships) return;
    for (const { id, name, status } of memberships) {
      if (status === 'removed' && before.current?.has(id)) toast(`You are no longer in ${name}.`);
    }
    before.current = new Set(
      memberships.filter(({ status }) => status === 'active').map(({ id }) => id),
    );
  }, [memberships]);
}

/** Loads who I am. Nothing else of the app shows before this. */
function Account({ user }: { user: User }) {
  const { uid } = user;
  const profile = useLive(watchProfile(uid));
  const memberships = useLive(watchMemberships(uid));
  const online = useOnline();
  const { pathname } = useLocation();

  useEffect(() => {
    settings.lastUser = uid;
    return startOutbox();
  }, [uid]);
  useRemovalNotice(memberships.data);

  const me = useMemo<Me | null>(
    () =>
      profile.data && memberships.data
        ? { uid, profile: profile.data, memberships: memberships.data, offline: !online }
        : null,
    [uid, profile.data, memberships.data, online],
  );

  if (me === null) {
    if (profile.error ?? memberships.error) return <Crash />;
    if (profile.data === null && !profile.fromCache) return <Onboarding user={user} />;
    return <FullScreenLoading />;
  }
  return (
    <MeContext value={me}>
      {pendingInvitation.get() !== null && pathname !== '/join' ? (
        <Navigate to="/join" replace />
      ) : (
        <Outlet />
      )}
    </MeContext>
  );
}

/** Everything below needs a signed-in person. */
function Gate() {
  const session = useSession();
  if (session.status === 'loading') return <FullScreenLoading />;
  if (session.status === 'signedOut') return <Landing />;
  return <Account key={session.user.uid} user={session.user} />;
}

const Root = () => (
  <>
    <Outlet />
    <Toasts />
  </>
);

/** A page that hides the navigation, because it has its own button at the bottom. */
const PLAIN = { plain: true };

export const router = createBrowserRouter([
  {
    Component: Root,
    ErrorBoundary: Crash,
    children: [
      { path: '/privacy', Component: Privacy },
      { path: '/delete-account', Component: DeletionInfo },
      {
        Component: Gate,
        children: [
          { path: '/join', Component: Join },
          {
            Component: Shell,
            children: [
              { path: '/', Component: Home },
              { path: '/home', element: <Navigate to="/" replace /> },
              { path: '/groups', Component: Groups },
              { path: '/groups/:groupId', Component: GroupPage },
              { path: '/groups/:groupId/settings', Component: GroupSettings },
              { path: '/groups/:groupId/add', Component: ExpenseForm, handle: PLAIN },
              { path: '/groups/:groupId/records/:recordId', Component: ExpensePage },
              {
                path: '/groups/:groupId/records/:recordId/edit',
                Component: ExpenseForm,
                handle: PLAIN,
              },
              { path: '/groups/:groupId/settle', Component: Settle, handle: PLAIN },
              { path: '/people', Component: People },
              { path: '/people/:personId', Component: PersonPage },
              { path: '/debts/new', Component: DebtForm, handle: PLAIN },
              { path: '/debts/:debtId', Component: DebtPage },
              { path: '/activity', Component: Activity },
              { path: '/analytics', Component: Analytics },
              { path: '/profile', Component: Profile },
              { path: '*', element: <Navigate to="/" replace /> },
            ],
          },
        ],
      },
    ],
  },
]);
