export interface Palette {
  readonly background: string;
  readonly surface: string;
  readonly border: string;
  readonly text: string;
  readonly textMuted: string;
  readonly primary: string;
  readonly onPrimary: string;
  readonly danger: string;
  readonly onDanger: string;
  /** Money that others owe you. */
  readonly positive: string;
}

/** Every text and background pair meets WCAG AA. A test checks this. */
export const lightPalette: Palette = {
  background: '#F7F8F7',
  surface: '#FFFFFF',
  border: '#D5DBD8',
  text: '#14201B',
  textMuted: '#52605A',
  primary: '#0B6B4B',
  onPrimary: '#FFFFFF',
  danger: '#B3261E',
  onDanger: '#FFFFFF',
  positive: '#0B6B4B',
};

export const darkPalette: Palette = {
  background: '#0F1412',
  surface: '#1A211E',
  border: '#36413C',
  text: '#ECF1EE',
  textMuted: '#A7B3AD',
  primary: '#6FD6AC',
  onPrimary: '#06261A',
  danger: '#FFB4AB',
  onDanger: '#4A0905',
  positive: '#6FD6AC',
};

export const spacing = { xs: 4, sm: 8, md: 16, lg: 24, xl: 32 } as const;
export const radius = { md: 12 } as const;

/** Smallest size of anything that can be pressed, in density-independent pixels. */
export const MIN_TOUCH_SIZE = 48;

export const typography = {
  title: { fontSize: 28, lineHeight: 36, fontWeight: '700' },
  heading: { fontSize: 20, lineHeight: 28, fontWeight: '600' },
  body: { fontSize: 16, lineHeight: 24, fontWeight: '400' },
  label: { fontSize: 16, lineHeight: 24, fontWeight: '600' },
  caption: { fontSize: 14, lineHeight: 20, fontWeight: '400' },
} as const;
