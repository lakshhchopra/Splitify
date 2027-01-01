import { Stack } from 'expo-router';

import { useSession } from '@/features/auth/session-context';
import { DataProvider } from '@/features/data/data-context';
import { services } from '@/services';
import { usePalette } from '@/theme/use-palette';

export default function AppLayout() {
  const { state, controller } = useSession();
  const palette = usePalette();
  if (state.status !== 'authenticated' || services === null) return null;

  return (
    <DataProvider
      key={state.user.id}
      services={services}
      userId={state.user.id}
      onReset={() => void controller.signOut({ discardUnsent: true })}
    >
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: palette.background },
        }}
      />
    </DataProvider>
  );
}
