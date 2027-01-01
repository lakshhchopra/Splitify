import { useRouter, type Href } from 'expo-router';
import ArrowLeft from 'lucide-react-native/icons/arrow-left';
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { MIN_TOUCH_SIZE, radius, spacing, type Palette } from '@/theme/tokens';
import { usePalette } from '@/theme/use-palette';

import { AppText } from './app-text';
import { useGoBack } from './use-go-back';

export function Header({ title, right }: { readonly title: string; readonly right?: ReactNode }) {
  const goBack = useGoBack();
  const palette = usePalette();
  return (
    <View style={styles.header}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Back"
        onPress={goBack}
        style={styles.iconButton}
      >
        <ArrowLeft color={palette.text} />
      </Pressable>
      <AppText variant="heading" style={styles.fill}>
        {title}
      </AppText>
      {right}
    </View>
  );
}

interface SectionProps {
  readonly title?: string;
  readonly children: ReactNode;
}

export function Section({ title, children }: SectionProps) {
  const palette = usePalette();
  return (
    <View style={styles.section}>
      {title !== undefined && <AppText variant="label">{title}</AppText>}
      <View
        style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.border }]}
      >
        {children}
      </View>
    </View>
  );
}

interface RowProps {
  readonly title: string;
  readonly subtitle?: string;
  readonly value?: string;
  readonly valueColor?: keyof Palette;
  readonly href?: Href;
}

export function Row({ title, subtitle, value, valueColor = 'text', href }: RowProps) {
  const router = useRouter();
  const content = (
    <>
      <View style={styles.fill}>
        <AppText>{title}</AppText>
        {subtitle !== undefined && subtitle !== '' && (
          <AppText variant="caption" color="textMuted">
            {subtitle}
          </AppText>
        )}
      </View>
      {value !== undefined && (
        <AppText variant="label" color={valueColor} style={styles.value}>
          {value}
        </AppText>
      )}
    </>
  );
  if (href === undefined) return <View style={styles.row}>{content}</View>;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.push(href)}
      style={({ pressed }) => [styles.row, { opacity: pressed ? 0.6 : 1 }]}
    >
      {content}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  iconButton: {
    width: MIN_TOUCH_SIZE,
    height: MIN_TOUCH_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
  },
  section: { gap: spacing.sm },
  card: {
    borderRadius: radius.md,
    borderWidth: 1,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    gap: spacing.sm,
  },
  row: {
    minHeight: MIN_TOUCH_SIZE,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  value: { flexShrink: 1, textAlign: 'right' },
});
