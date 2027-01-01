import { MD3DarkTheme, MD3LightTheme, type MD3Theme } from 'react-native-paper';

import { darkPalette, lightPalette, radius, type Palette } from './tokens';

function toTheme(base: MD3Theme, palette: Palette): MD3Theme {
  return {
    ...base,
    roundness: radius.md / 4,
    colors: {
      ...base.colors,
      primary: palette.primary,
      onPrimary: palette.onPrimary,
      primaryContainer: palette.primaryContainer,
      onPrimaryContainer: palette.onPrimaryContainer,
      secondaryContainer: palette.primaryContainer,
      onSecondaryContainer: palette.onPrimaryContainer,
      background: palette.background,
      onBackground: palette.text,
      surface: palette.surface,
      onSurface: palette.text,
      surfaceVariant: palette.surfaceVariant,
      onSurfaceVariant: palette.textMuted,
      outline: palette.border,
      error: palette.danger,
      onError: palette.onDanger,
    },
  };
}

/** The Material components use the same colours as the rest of the app. */
export const lightTheme = toTheme(MD3LightTheme, lightPalette);
export const darkTheme = toTheme(MD3DarkTheme, darkPalette);
