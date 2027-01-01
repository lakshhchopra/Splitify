import {
  MaterialDesignIcons,
  type MaterialDesignIconsIconName,
} from '@react-native-vector-icons/material-design-icons';
import { StyleSheet, View } from 'react-native';

import { avatarColors, radius, type Palette } from '@/theme/tokens';
import { usePalette } from '@/theme/use-palette';

import { AppText } from './app-text';

export type IconName = MaterialDesignIconsIconName;

interface IconProps {
  readonly name: IconName;
  readonly size?: number;
  readonly color?: keyof Palette;
}

/** Decoration only: the text next to it or the label of its button says the same. */
export function Icon({ name, size = 24, color = 'text' }: IconProps) {
  const palette = usePalette();
  return (
    <MaterialDesignIcons
      name={name}
      size={size}
      color={palette[color]}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    />
  );
}

const BADGE_TONES = {
  primary: ['primaryContainer', 'onPrimaryContainer'],
  danger: ['dangerContainer', 'onDangerContainer'],
  neutral: ['surfaceVariant', 'textMuted'],
} as const;
export type Tone = keyof typeof BADGE_TONES;

interface IconBadgeProps {
  readonly name: IconName;
  readonly tone?: Tone;
  readonly size?: number;
}

/** An icon on a soft coloured square. */
export function IconBadge({ name, tone = 'primary', size = 44 }: IconBadgeProps) {
  const palette = usePalette();
  const [background, foreground] = BADGE_TONES[tone];
  return (
    <View
      style={[styles.badge, { width: size, height: size, backgroundColor: palette[background] }]}
    >
      <Icon name={name} size={size * 0.52} color={foreground} />
    </View>
  );
}

function initials(name: string): string {
  const words = name.trim().split(/\s+/);
  const letters = [words[0], words.length > 1 ? words[words.length - 1] : undefined];
  return letters.map((word) => [...(word ?? '')][0]?.toUpperCase() ?? '').join('');
}

interface AvatarProps {
  /** Decides the colour, so that it stays the same when the name changes. */
  readonly id: string;
  readonly name: string;
  readonly size?: number;
}

export function Avatar({ id, name, size = 44 }: AvatarProps) {
  const hash = [...id].reduce((sum, letter) => (sum * 31 + letter.charCodeAt(0)) % 9973, 7);
  const [background, foreground] = avatarColors[hash % avatarColors.length]!;
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={[styles.avatar, { width: size, height: size, backgroundColor: background }]}
    >
      <AppText
        variant="label"
        allowFontScaling={false}
        style={{ color: foreground, fontSize: size * 0.38, lineHeight: size * 0.5 }}
      >
        {initials(name)}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: { borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
  avatar: { borderRadius: radius.full, alignItems: 'center', justifyContent: 'center' },
});
