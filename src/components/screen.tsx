import type { ReactNode } from 'react';
import { KeyboardAvoidingView, RefreshControl, ScrollView, StyleSheet } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { spacing } from '@/theme/tokens';
import { usePalette } from '@/theme/use-palette';

interface ScreenProps {
  readonly children: ReactNode;
  readonly centered?: boolean;
  readonly refreshing?: boolean;
  /** Turns on pull to refresh. */
  readonly onRefresh?: () => void;
}

/** Page frame. It scrolls, so that large text sizes never cut off content. */
export function Screen({ children, centered = false, refreshing = false, onRefresh }: ScreenProps) {
  const palette = usePalette();
  const { bottom } = useSafeAreaInsets();
  return (
    <SafeAreaView
      edges={['top', 'left', 'right']}
      style={[styles.fill, { backgroundColor: palette.background }]}
    >
      <KeyboardAvoidingView behavior="padding" style={styles.fill}>
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={[
            styles.content,
            { paddingBottom: spacing.lg + bottom },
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
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { flexGrow: 1, padding: spacing.lg, gap: spacing.md },
  centered: { justifyContent: 'center' },
});
