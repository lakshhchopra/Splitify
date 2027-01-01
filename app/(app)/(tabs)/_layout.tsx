import { Tabs } from 'expo-router';

import { Icon, type IconName } from '@/components/icon';
import { usePalette } from '@/theme/use-palette';

const TABS: readonly { name: string; title: string; icon: IconName; activeIcon: IconName }[] = [
  { name: 'index', title: 'Home', icon: 'home-outline', activeIcon: 'home' },
  {
    name: 'groups',
    title: 'Groups',
    icon: 'account-group-outline',
    activeIcon: 'account-group',
  },
  { name: 'add', title: 'Add', icon: 'plus-circle-outline', activeIcon: 'plus-circle' },
  { name: 'activity', title: 'Activity', icon: 'bell-outline', activeIcon: 'bell' },
  { name: 'profile', title: 'Profile', icon: 'account-outline', activeIcon: 'account' },
];

export default function TabsLayout() {
  const palette = usePalette();
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: palette.primary,
        tabBarInactiveTintColor: palette.textMuted,
        tabBarStyle: { backgroundColor: palette.surface, borderTopWidth: 0, elevation: 8 },
      }}
    >
      {TABS.map(({ name, title, icon, activeIcon }) => (
        <Tabs.Screen
          key={name}
          name={name}
          options={{
            title,
            tabBarIcon: ({ focused }) => (
              <Icon
                name={focused ? activeIcon : icon}
                color={focused ? 'primary' : 'textMuted'}
                size={26}
              />
            ),
          }}
        />
      ))}
    </Tabs>
  );
}
