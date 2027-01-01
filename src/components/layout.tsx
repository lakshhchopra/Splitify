import { useRouter, type Href } from 'expo-router';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { TouchableRipple } from 'react-native-paper';

import { MIN_TOUCH_SIZE, radius, spacing, type Palette } from '@/theme/tokens';
import { usePalette } from '@/theme/use-palette';

import { AppText } from './app-text';
import { Avatar, Icon, IconBadge, type IconName, type Tone } from './icon';

interface SectionProps {
  readonly title?: string;
  readonly children: ReactNode;
}

/** A titled card. */
export function Section({ title, children }: SectionProps) {
  const palette = usePalette();
  return (
    <View style={styles.section}>
      {title !== undefined && (
        <AppText variant="label" color="textMuted" style={styles.sectionTitle}>
          {title}
        </AppText>
      )}
      <View style={[styles.card, { backgroundColor: palette.surface }]}>{children}</View>
    </View>
  );
}

interface RowProps {
  readonly title: string;
  readonly subtitle?: string;
  readonly value?: string;
  readonly valueColor?: keyof Palette;
  /** A second line under the value. */
  readonly valueNote?: string;
  readonly valueNoteColor?: keyof Palette;
  readonly icon?: IconName;
  readonly tone?: Tone;
  /** Shows an avatar instead of an icon. */
  readonly person?: { readonly id: string; readonly name: string };
  readonly href?: Href;
}

export function Row({
  title,
  subtitle,
  value,
  valueColor = 'text',
  valueNote,
  valueNoteColor = 'textMuted',
  icon,
  tone,
  person,
  href,
}: RowProps) {
  const router = useRouter();
  const content = (
    <View style={styles.row}>
      {person !== undefined && <Avatar {...person} />}
      {person === undefined && icon !== undefined && <IconBadge name={icon} tone={tone} />}
      <View style={styles.fill}>
        <AppText variant={subtitle ? 'label' : 'body'}>{title}</AppText>
        {subtitle !== undefined && subtitle !== '' && (
          <AppText variant="caption" color="textMuted">
            {subtitle}
          </AppText>
        )}
      </View>
      {value !== undefined && (
        <View style={styles.value}>
          <AppText variant="label" color={valueColor} style={styles.right}>
            {value}
          </AppText>
          {valueNote !== undefined && (
            <AppText variant="caption" color={valueNoteColor} style={styles.right}>
              {valueNote}
            </AppText>
          )}
        </View>
      )}
      {href !== undefined && value === undefined && <Icon name="chevron-right" color="textMuted" />}
    </View>
  );
  if (href === undefined) return content;
  return (
    <TouchableRipple
      accessibilityRole="button"
      onPress={() => router.push(href)}
      style={styles.pressable}
      borderless
    >
      {content}
    </TouchableRipple>
  );
}

interface EmptyStateProps {
  readonly icon: IconName;
  readonly title: string;
  readonly message?: string;
  readonly children?: ReactNode;
}

/** Says why a page or list has nothing in it, and what to do next. */
export function EmptyState({ icon, title, message, children }: EmptyStateProps) {
  return (
    <View style={styles.empty}>
      <IconBadge name={icon} size={72} />
      <AppText variant="heading" style={styles.center}>
        {title}
      </AppText>
      {message !== undefined && (
        <AppText color="textMuted" style={styles.center}>
          {message}
        </AppText>
      )}
      {children !== undefined && <View style={styles.emptyActions}>{children}</View>}
    </View>
  );
}

interface NoticeProps {
  readonly icon: IconName;
  readonly tone?: Tone;
  readonly children: string;
}

/** A short message that the person should not miss. */
export function Notice({ icon, tone = 'neutral', children }: NoticeProps) {
  const palette = usePalette();
  const [background, color] = (
    {
      primary: ['primaryContainer', 'onPrimaryContainer'],
      danger: ['dangerContainer', 'onDangerContainer'],
      neutral: ['surfaceVariant', 'textMuted'],
    } as const
  )[tone];
  return (
    <View
      accessibilityLiveRegion="polite"
      style={[styles.notice, { backgroundColor: palette[background] }]}
    >
      <Icon name={icon} size={20} color={color} />
      <AppText variant="caption" color={color} style={styles.fill}>
        {children}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  section: { gap: spacing.sm },
  sectionTitle: { paddingHorizontal: spacing.xs },
  card: {
    borderRadius: radius.lg,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    gap: spacing.sm,
    overflow: 'hidden',
  },
  pressable: { borderRadius: radius.md },
  row: {
    minHeight: MIN_TOUCH_SIZE,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.xs,
  },
  value: { flexShrink: 1, maxWidth: '50%' },
  right: { textAlign: 'right' },
  center: { textAlign: 'center' },
  empty: { alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.xl },
  emptyActions: { alignSelf: 'stretch', gap: spacing.sm, paddingTop: spacing.md },
  notice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    borderRadius: radius.md,
    padding: spacing.md,
  },
});
