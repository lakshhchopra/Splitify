import { ActivityIndicator, Pressable, StyleSheet } from 'react-native';

import { MIN_TOUCH_SIZE, radius, spacing } from '@/theme/tokens';
import { usePalette } from '@/theme/use-palette';

import { AppText } from './app-text';

interface ButtonProps {
  readonly label: string;
  readonly onPress: () => void;
  readonly variant?: 'primary' | 'secondary' | 'danger';
  readonly busy?: boolean;
}

export function Button({ label, onPress, variant = 'primary', busy = false }: ButtonProps) {
  const palette = usePalette();
  const { background, foreground } = {
    primary: { background: palette.primary, foreground: 'onPrimary' },
    secondary: { background: palette.surface, foreground: 'text' },
    danger: { background: palette.danger, foreground: 'onDanger' },
  }[variant] as { background: string; foreground: 'onPrimary' | 'text' | 'onDanger' };

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ busy, disabled: busy }}
      disabled={busy}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        {
          backgroundColor: background,
          borderColor: variant === 'secondary' ? palette.border : background,
          opacity: pressed || busy ? 0.7 : 1,
        },
      ]}
    >
      {busy ? (
        <ActivityIndicator color={palette[foreground]} />
      ) : (
        <AppText variant="label" color={foreground} style={styles.label}>
          {label}
        </AppText>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: MIN_TOUCH_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.md,
    borderWidth: 1,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
  },
  label: { textAlign: 'center' },
});
