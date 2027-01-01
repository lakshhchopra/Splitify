import { useRouter, type Href } from 'expo-router';
import type { ReactNode } from 'react';
import { KeyboardAvoidingView, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { FAB, IconButton } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { MIN_TOUCH_SIZE, spacing } from '@/theme/tokens';
import { usePalette } from '@/theme/use-palette';

import { AppText } from './app-text';
import type { IconName } from './icon';
import { useGoBack } from './use-go-back';

interface LinkAction {
  readonly label: string;
  readonly icon: IconName;
  readonly href: Href;
}

export interface ScreenProps {
  readonly children: ReactNode;
  /** Shown in the bar at the top, with a back button. */
  readonly title?: string;
  /** One of the main pages, which have nothing to go back to. */
  readonly main?: boolean;
  /** A button at the right of the title. */
  readonly action?: LinkAction;
  /** The most important thing to do here, as a floating button. */
  readonly fab?: LinkAction;
  readonly centered?: boolean;
  readonly refreshing?: boolean;
  /** Turns on pull to refresh. */
  readonly onRefresh?: () => void;
}

/** Page frame. It scrolls, so that large text sizes never cut off content. */
export function Screen({
  children,
  title,
  main = false,
  action,
  fab,
  centered = false,
  refreshing = false,
  onRefresh,
}: ScreenProps) {
  const palette = usePalette();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.fill, { backgroundColor: palette.background, paddingTop: insets.top }]}>
      {title !== undefined && <TopBar title={title} main={main} action={action} />}
      <KeyboardAvoidingView behavior="padding" style={styles.fill}>
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={[
            styles.content,
            // Main pages end above the tab bar, which already keeps clear of the system buttons.
            { paddingBottom: spacing.lg + (main ? 0 : insets.bottom) + (fab ? FAB_SPACE : 0) },
            centered && styles.centered,
          ]}
          refreshControl={
            onRefresh && (
              <RefreshControl
                refreshing={refreshing}
                onRefresh={onRefresh}
                colors={[palette.primary]}
                progressBackgroundColor={palette.surface}
              />
            )
          }
        >
          {children}
        </ScrollView>
      </KeyboardAvoidingView>
      {fab && <FloatingButton {...fab} bottom={spacing.md + (main ? 0 : insets.bottom)} />}
    </View>
  );
}

function TopBar({
  title,
  main,
  action,
}: Required<Pick<ScreenProps, 'title' | 'main'>> & { action?: LinkAction }) {
  const router = useRouter();
  const goBack = useGoBack();
  const palette = usePalette();
  return (
    <View style={[styles.bar, main && styles.mainBar]}>
      {!main && (
        <IconButton
          icon="arrow-left"
          accessibilityLabel="Back"
          iconColor={palette.text}
          style={styles.iconButton}
          onPress={goBack}
        />
      )}
      <AppText variant={main ? 'title' : 'heading'} numberOfLines={2} style={styles.fill}>
        {title}
      </AppText>
      {action && (
        <IconButton
          icon={action.icon}
          accessibilityLabel={action.label}
          iconColor={palette.text}
          style={styles.iconButton}
          onPress={() => router.push(action.href)}
        />
      )}
    </View>
  );
}

function FloatingButton({ label, icon, href, bottom }: LinkAction & { readonly bottom: number }) {
  const router = useRouter();
  const palette = usePalette();
  return (
    <FAB
      icon={icon}
      label={label}
      color={palette.onPrimary}
      style={[styles.fab, { bottom, backgroundColor: palette.primary }]}
      onPress={() => router.push(href)}
    />
  );
}

const FAB_SPACE = 72;

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { flexGrow: 1, paddingHorizontal: spacing.md, paddingTop: spacing.sm, gap: spacing.md },
  centered: { justifyContent: 'center', paddingHorizontal: spacing.lg },
  bar: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.xs,
  },
  mainBar: { paddingLeft: spacing.md, paddingTop: spacing.sm },
  iconButton: { margin: 0, width: MIN_TOUCH_SIZE, height: MIN_TOUCH_SIZE },
  fab: { position: 'absolute', right: spacing.md },
});
