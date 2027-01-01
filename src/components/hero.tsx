import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { radius, spacing } from '@/theme/tokens';
import { usePalette } from '@/theme/use-palette';

import { AppText } from './app-text';
import { Icon, IconBadge, type IconName } from './icon';

interface HeroProps {
  readonly icon?: IconName;
  readonly label: string;
  readonly value: string;
  readonly note?: string;
  readonly children?: ReactNode;
}

/** The most important number of a page. */
export function Hero({ icon, label, value, note, children }: HeroProps) {
  const palette = usePalette();
  return (
    <View style={[styles.hero, { backgroundColor: palette.primaryContainer }]}>
      <View style={styles.row}>
        {icon !== undefined && <IconBadge name={icon} size={52} />}
        <View style={styles.fill}>
          <AppText variant="caption" color="onPrimaryContainer">
            {label}
          </AppText>
          <AppText
            variant="display"
            color="onPrimaryContainer"
            adjustsFontSizeToFit
            numberOfLines={1}
          >
            {value}
          </AppText>
          {note !== undefined && (
            <AppText variant="caption" color="onPrimaryContainer">
              {note}
            </AppText>
          )}
        </View>
      </View>
      {children}
    </View>
  );
}

interface StatProps {
  readonly icon: IconName;
  readonly label: string;
  readonly value: string;
  readonly color: 'positive' | 'danger';
}

/** A smaller number inside a hero. */
export function Stat({ icon, label, value, color }: StatProps) {
  const palette = usePalette();
  return (
    <View style={[styles.stat, { backgroundColor: palette.surface }]}>
      <View style={styles.statLabel}>
        <Icon name={icon} size={18} color={color} />
        <AppText variant="caption" color="textMuted">
          {label}
        </AppText>
      </View>
      <AppText variant="heading" color={color} adjustsFontSizeToFit numberOfLines={1}>
        {value}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  hero: { borderRadius: radius.lg, padding: spacing.lg, gap: spacing.md },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  fill: { flex: 1 },
  stat: { flex: 1, borderRadius: radius.md, padding: spacing.md, gap: spacing.xs },
  statLabel: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
});
