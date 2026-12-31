import type { ReactNode } from 'react';
import { ScrollView, StyleSheet } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { spacing } from '@/theme/tokens';
import { usePalette } from '@/theme/use-palette';

interface ScreenProps {
  readonly children: ReactNode;
  readonly centered?: boolean;
}

/** Page frame. It scrolls, so that large text sizes never cut off content. */
export function Screen({ children, centered = false }: ScreenProps) {
  const palette = usePalette();
  return (
    <SafeAreaView
      edges={['top', 'left', 'right']}
      style={[styles.fill, { backgroundColor: palette.background }]}
    >
      <ScrollView contentContainerStyle={[styles.content, centered && styles.centered]}>
        {children}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { flexGrow: 1, padding: spacing.lg, gap: spacing.md },
  centered: { justifyContent: 'center' },
});
