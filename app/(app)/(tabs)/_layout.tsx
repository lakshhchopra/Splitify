import { Tabs } from 'expo-router';
import Activity from 'lucide-react-native/icons/activity';
import CirclePlus from 'lucide-react-native/icons/circle-plus';
import House from 'lucide-react-native/icons/house';
import User from 'lucide-react-native/icons/user';
import Users from 'lucide-react-native/icons/users';

import { usePalette } from '@/theme/use-palette';

const TABS = [
  { name: 'index', title: 'Home', Icon: House },
  { name: 'groups', title: 'Groups', Icon: Users },
  { name: 'add', title: 'Add', Icon: CirclePlus },
  { name: 'activity', title: 'Activity', Icon: Activity },
  { name: 'profile', title: 'Profile', Icon: User },
] as const;

export default function TabsLayout() {
  const palette = usePalette();
  return (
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
  );
}
