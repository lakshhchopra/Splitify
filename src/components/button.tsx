import { StyleSheet } from 'react-native';
import { Button as PaperButton } from 'react-native-paper';

import { MIN_TOUCH_SIZE, typography } from '@/theme/tokens';
import { usePalette } from '@/theme/use-palette';

import type { IconName } from './icon';

interface ButtonProps {
  readonly label: string;
  readonly onPress: () => void;
  readonly variant?: 'primary' | 'secondary' | 'danger';
  readonly icon?: IconName;
  readonly busy?: boolean;
}

export function Button({ label, onPress, variant = 'primary', icon, busy = false }: ButtonProps) {
  const palette = usePalette();
  const color = variant === 'danger' ? palette.danger : palette.primary;
  return (
    <PaperButton
      mode={variant === 'secondary' ? 'outlined' : 'contained'}
      icon={icon}
      loading={busy}
      disabled={busy}
      accessibilityLabel={label}
      onPress={onPress}
      buttonColor={variant === 'secondary' ? 'transparent' : color}
      textColor={
        { primary: palette.onPrimary, secondary: palette.primary, danger: palette.onDanger }[
          variant
        ]
      }
      contentStyle={styles.content}
      labelStyle={typography.label}
    >
      {label}
    </PaperButton>
  );
}

const styles = StyleSheet.create({ content: { minHeight: MIN_TOUCH_SIZE } });
