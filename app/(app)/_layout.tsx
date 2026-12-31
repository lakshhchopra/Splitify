import { Tabs } from 'expo-router';
import Activity from 'lucide-react-native/icons/activity';
import CirclePlus from 'lucide-react-native/icons/circle-plus';
import House from 'lucide-react-native/icons/house';
import User from 'lucide-react-native/icons/user';
import Users from 'lucide-react-native/icons/users';

import { DatabaseGate } from '@/data/local/database-gate';
import { useSession } from '@/features/auth/session-context';
import { services } from '@/services';
import { usePalette } from '@/theme/use-palette';

const TABS = [
  { name: 'index', title: 'Home', Icon: House },
  { name: 'groups', title: 'Groups', Icon: Users },
  { name: 'add', title: 'Add', Icon: CirclePlus },
  { name: 'activity', title: 'Activity', Icon: Activity },
  { name: 'profile', title: 'Profile', Icon: User },
] as const;

export default function AppLayout() {
  const { state, controller } = useSession();
  const palette = usePalette();
  if (state.status !== 'authenticated' || services === null) return null;

  return (
    <DatabaseGate
      key={state.user.id}
      localDatabase={services.localDatabase}
      userId={state.user.id}
      onReset={() => void controller.signOut({ discardUnsent: true })}
    >
      <Tabs
        screenOptions={{
          headerShown: false,
          tabBarActiveTintColor: palette.primary,
          tabBarInactiveTintColor: palette.textMuted,
          tabBarStyle: { backgroundColor: palette.surface, borderTopColor: palette.border },
        }}
      >
        {TABS.map(({ name, title, Icon }) => (
          <Tabs.Screen
            key={name}
            name={name}
            options={{ title, tabBarIcon: ({ color, size }) => <Icon color={color} size={size} /> }}
          />
        ))}
      </Tabs>
    </DatabaseGate>
  );
}
