import {
  ChartColumn,
  CircleUser,
  HandCoins,
  History,
  House,
  Plus,
  Receipt,
  UserPlus,
  Users,
  WifiOff,
} from 'lucide-react';
import { useState } from 'react';
import {
  Link,
  NavLink,
  Outlet,
  ScrollRestoration,
  useMatch,
  useMatches,
  useNavigate,
} from 'react-router';

import { useGroups, useMe } from './data/groups';
import { settings } from './data/settings';
import { Avatar, IconTile, Item } from './ui/parts';
import { Sheet } from './ui/sheet';

const TABS = [
  ['/', 'Home', House],
  ['/groups', 'Groups', Users],
  ['/activity', 'Activity', History],
  ['/profile', 'Profile', CircleUser],
] as const;

const SIDE = [
  ...TABS.slice(0, 3),
  ['/people', 'People', HandCoins],
  ['/analytics', 'Spending', ChartColumn],
  TABS[3],
] as const;

/** What can be added from any page. */
function AddSheet({ onClose }: { onClose: () => void }) {
  const groups = useGroups();
  const navigate = useNavigate();
  const current = useMatch('/groups/:groupId/*')?.params.groupId ?? settings.lastGroup;
  const open = (groups ?? [])
    .filter(({ group }) => group.status === 'active')
    .sort((a, b) => Number(b.id === current) - Number(a.id === current));
  return (
    <Sheet title="Add" onClose={onClose}>
      {(close) => {
        const go = (to: string) => () => {
          close();
          void navigate(to, { viewTransition: true });
        };
        return (
          <>
            {open.length > 0 && (
              <div>
                <p className="small muted" style={{ padding: '0 6px 8px' }}>
                  A shared expense in
                </p>
                <div className="card">
                  {open.map((view) => (
                    <Item
                      key={view.id}
                      start={<Avatar id={view.id} name={view.group.name} />}
                      title={view.group.name}
                      detail={`${view.active.length} people`}
                      onClick={go(`/groups/${view.id}/add`)}
                      chevron
                    />
                  ))}
                </div>
              </div>
            )}
            <div className="card">
              <Item
                start={<IconTile icon={Receipt} />}
                title="Money between two people"
                detail="A loan, or something paid for one person"
                onClick={go('/debts/new')}
                chevron
              />
              <Item
                start={<IconTile icon={UserPlus} />}
                title="New group"
                detail="For your flat, a trip or a party"
                onClick={go('/groups?new=1')}
                chevron
              />
            </div>
          </>
        );
      }}
    </Sheet>
  );
}

/** The navigation around every page: a bar at the bottom on a phone, a sidebar on a computer. */
export function Shell() {
  const [adding, setAdding] = useState(false);
  const plain = useMatches().some(
    (match) => (match.handle as { plain?: boolean } | undefined)?.plain,
  );
  const groups = useGroups();
  const { offline } = useMe();

  return (
    <div className="app">
      <aside className="sidebar">
        <Link className="side-brand" to="/">
          <img src="/icon-192.png" width={34} height={34} alt="" />
          Splitify
        </Link>
        <button type="button" className="button primary wide" onClick={() => setAdding(true)}>
          <Plus size={19} aria-hidden />
          Add
        </button>
        <nav aria-label="Main" style={{ display: 'contents' }}>
          {SIDE.map(([to, label, Icon]) => (
            <NavLink key={to} to={to} end={to === '/'} className="side-link" viewTransition>
              <Icon size={20} aria-hidden />
              {label}
            </NavLink>
          ))}
        </nav>
        {groups && groups.length > 0 && <p className="side-title small muted">Your groups</p>}
        {groups?.map((view) => (
          <NavLink key={view.id} to={`/groups/${view.id}`} className="side-link" viewTransition>
            <Avatar id={view.id} name={view.group.name} size={24} />
            <span className="ellipsis">{view.group.name}</span>
          </NavLink>
        ))}
      </aside>

      <main className={plain ? 'main plain' : 'main'}>
        {offline && (
          <p className="notice" role="status">
            <WifiOff size={18} aria-hidden />
            You are offline. You see what was saved on this device.
          </p>
        )}
        <Outlet />
      </main>

      {!plain && (
        <nav className="tabs" aria-label="Main">
          <div className="tabs-main glass">
            {TABS.map(([to, label, Icon]) => (
              <NavLink key={to} to={to} end={to === '/'} className="tab" viewTransition>
                <Icon size={22} aria-hidden />
                {label}
              </NavLink>
            ))}
          </div>
          <button
            type="button"
            className="tab-add"
            aria-label="Add"
            onClick={() => setAdding(true)}
          >
            <Plus size={28} aria-hidden />
          </button>
        </nav>
      )}
      {adding && <AddSheet onClose={() => setAdding(false)} />}
      <ScrollRestoration />
    </div>
  );
}
