import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { useColorScheme } from 'react-native';
import { PaperProvider } from 'react-native-paper';

import { MessageView } from '@/components/state-views';
import { SessionProvider, useSession } from '@/features/auth/session-context';
import { invalidSettings, services } from '@/services';
import { darkTheme, lightTheme } from '@/theme/paper-theme';
import { usePalette } from '@/theme/use-palette';

void SplashScreen.preventAutoHideAsync();

function RootNavigator() {
  const { status } = useSession().state;
  const palette = usePalette();

  useEffect(() => {
    if (status !== 'loading') SplashScreen.hide();
  }, [status]);

  // No route is mounted until the session is known, so signed-out users never see a signed-in one.
  if (status === 'loading') return null;
  const signedIn = status === 'authenticated';
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: palette.background },
      }}
    >
      <Stack.Protected guard={signedIn}>
        <Stack.Screen name="(app)" />
      </Stack.Protected>
      <Stack.Protected guard={!signedIn}>
        <Stack.Screen name="sign-in" />
      </Stack.Protected>
    </Stack>
  );
}

function SetupNeeded() {
  useEffect(() => SplashScreen.hide(), []);
  return (
    <MessageView
      title="Setup needed"
      message={`This build is missing valid settings: ${invalidSettings.join(', ')}. See the README.`}
    />
  );
}

export default function RootLayout() {
  const theme = useColorScheme() === 'dark' ? darkTheme : lightTheme;
  return (
    <PaperProvider theme={theme}>
      <StatusBar style="auto" />
      {services === null ? (
        <SetupNeeded />
      ) : (
        <SessionProvider controller={services.session}>
          <RootNavigator />
        </SessionProvider>
      )}
    </PaperProvider>
  );
}
