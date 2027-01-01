export interface Palette {
  readonly background: string;
  readonly surface: string;
  readonly surfaceVariant: string;
  readonly border: string;
  readonly text: string;
  readonly textMuted: string;
  readonly primary: string;
  readonly onPrimary: string;
  readonly primaryContainer: string;
  readonly onPrimaryContainer: string;
  readonly danger: string;
  readonly onDanger: string;
  readonly dangerContainer: string;
  readonly onDangerContainer: string;
  /** Money that others owe you. */
  readonly positive: string;
}

/** Every text and background pair meets WCAG AA. A test checks this. */
export const lightPalette: Palette = {
  background: '#F4F7F5',
  surface: '#FFFFFF',
  surfaceVariant: '#E6EEEA',
  border: '#D3DDD7',
  text: '#121C17',
  textMuted: '#4E5C55',
  primary: '#00694A',
  onPrimary: '#FFFFFF',
  primaryContainer: '#CDEFDD',
  onPrimaryContainer: '#00291A',
  danger: '#B3261E',
  onDanger: '#FFFFFF',
  dangerContainer: '#FBE1DE',
  onDangerContainer: '#5C120D',
  positive: '#00694A',
};

export const darkPalette: Palette = {
  background: '#0E1412',
  surface: '#19211D',
  surfaceVariant: '#28322D',
  border: '#3A4740',
  text: '#ECF1EE',
  textMuted: '#A7B3AD',
  primary: '#74DBB0',
  onPrimary: '#003825',
  primaryContainer: '#0B5139',
  onPrimaryContainer: '#C4F5DC',
  danger: '#FFB4AB',
  onDanger: '#4A0905',
  dangerContainer: '#5C1A15',
  onDangerContainer: '#FFDAD5',
  positive: '#74DBB0',
};

/** Background and text of a person's avatar. Each person always gets the same pair. */
export const avatarColors = [
  ['#CDE5FF', '#00315B'],
  ['#FFDDB8', '#4A2800'],
  ['#E9DDFF', '#3A1A74'],
  ['#C9EFD8', '#00391F'],
  ['#FFD9E4', '#63002F'],
  ['#C6EEF2', '#00363B'],
  ['#F3E39A', '#3B3000'],
] as const;

export const spacing = { xs: 4, sm: 8, md: 16, lg: 24, xl: 32 } as const;
export const radius = { md: 12, lg: 20, full: 999 } as const;

/** Smallest size of anything that can be pressed, in density-independent pixels. */
export const MIN_TOUCH_SIZE = 48;

export const typography = {
  display: { fontSize: 36, lineHeight: 44, fontWeight: '700' },
  title: { fontSize: 28, lineHeight: 36, fontWeight: '700' },
  heading: { fontSize: 20, lineHeight: 28, fontWeight: '600' },
  body: { fontSize: 16, lineHeight: 24, fontWeight: '400' },
  label: { fontSize: 16, lineHeight: 24, fontWeight: '600' },
  caption: { fontSize: 14, lineHeight: 20, fontWeight: '400' },
} as const;
