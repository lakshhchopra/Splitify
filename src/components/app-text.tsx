import { Text, type TextProps } from 'react-native';

import { typography, type Palette } from '@/theme/tokens';
import { usePalette } from '@/theme/use-palette';

interface AppTextProps extends TextProps {
  readonly variant?: keyof typeof typography;
  readonly color?: keyof Palette;
}

export function AppText({ variant = 'body', color = 'text', style, ...props }: AppTextProps) {
  const palette = usePalette();
  const isHeading = variant === 'title' || variant === 'heading';
  return (
    <Text
      accessibilityRole={isHeading ? 'header' : undefined}
      {...props}
      style={[typography[variant], { color: palette[color] }, style]}
    />
  );
}
