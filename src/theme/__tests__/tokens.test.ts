import { avatarColors, darkPalette, lightPalette, type Palette } from '../tokens';

function luminance(hex: string): number {
  const [red = 0, green = 0, blue = 0] = [1, 3, 5].map((start) => {
    const channel = parseInt(hex.slice(start, start + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function contrast(a: string, b: string): number {
  const [light = 0, dark = 0] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

const PAIRS: [keyof Palette, keyof Palette][] = [
  ['text', 'background'],
  ['text', 'surface'],
  ['textMuted', 'background'],
  ['textMuted', 'surface'],
  ['primary', 'surface'],
  ['danger', 'background'],
  ['danger', 'surface'],
  ['positive', 'background'],
  ['positive', 'surface'],
  ['onPrimary', 'primary'],
  ['onDanger', 'danger'],
  ['textMuted', 'surfaceVariant'],
  ['onPrimaryContainer', 'primaryContainer'],
  ['onDangerContainer', 'dangerContainer'],
];

describe.each([
  ['light', lightPalette],
  ['dark', darkPalette],
])('%s palette', (_name, palette) => {
  test.each(PAIRS)('%s on %s meets WCAG AA', (foreground, background) => {
    expect(contrast(palette[foreground], palette[background])).toBeGreaterThanOrEqual(4.5);
  });
});

test.each(avatarColors)('an avatar with %s and %s meets WCAG AA', (background, text) => {
  expect(contrast(background, text)).toBeGreaterThanOrEqual(4.5);
});
