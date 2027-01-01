import type { ReactNode } from 'react';
import { ActivityIndicator } from 'react-native';

import { usePalette } from '@/theme/use-palette';

import { AppText } from './app-text';
import { Screen } from './screen';

export function LoadingView({ label = 'Loading' }: { readonly label?: string }) {
  const palette = usePalette();
  return (
    <Screen centered>
      <ActivityIndicator accessibilityLabel={label} color={palette.primary} size="large" />
    </Screen>
  );
}

interface MessageViewProps {
  readonly title: string;
  readonly message: string;
  /** Actions, such as a retry button. */
  readonly children?: ReactNode;
}

/** Full-screen message for empty and error states. */
export function MessageView({ title, message, children }: MessageViewProps) {
  return (
    <Screen centered>
      <AppText variant="heading">{title}</AppText>
      <AppText color="textMuted">{message}</AppText>
      {children}
    </Screen>
  );
}

export function Failure({ message }: { readonly message: string | null }) {
  if (message === null) return null;
  return (
    <AppText accessibilityLiveRegion="assertive" color="danger">
      {message}
    </AppText>
  );
}
