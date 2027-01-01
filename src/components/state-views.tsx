import type { ReactNode } from 'react';
import { StyleSheet } from 'react-native';
import { ActivityIndicator } from 'react-native-paper';

import { usePalette } from '@/theme/use-palette';

import { AppText } from './app-text';
import type { IconName } from './icon';
import { EmptyState, Notice } from './layout';
import { Screen } from './screen';

export function LoadingView({ label = 'Loading' }: { readonly label?: string }) {
  const palette = usePalette();
  return (
    <Screen centered>
      <ActivityIndicator accessibilityLabel={label} color={palette.primary} size="large" />
      <AppText color="textMuted" style={styles.center}>
        {label}
      </AppText>
    </Screen>
  );
}

interface MessageViewProps {
  readonly title: string;
  readonly message: string;
  readonly icon?: IconName;
  /** Actions, such as a retry button. */
  readonly children?: ReactNode;
}

/** Full-screen message for error states. */
export function MessageView({
  title,
  message,
  icon = 'alert-circle-outline',
  children,
}: MessageViewProps) {
  return (
    <Screen centered>
      <EmptyState icon={icon} title={title} message={message}>
        {children}
      </EmptyState>
    </Screen>
  );
}

export function Failure({ message }: { readonly message: string | null }) {
  if (message === null) return null;
  return (
    <Notice icon="alert-circle-outline" tone="danger">
      {message}
    </Notice>
  );
}

const styles = StyleSheet.create({ center: { textAlign: 'center' } });
