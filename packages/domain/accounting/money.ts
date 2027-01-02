/**
 * Money is always an integer number of paise (1 INR = 100 paise). See specification 5.1.
 *
 * With amounts up to MAX_PAISE (10^10) and total weights up to MAX_WEIGHT_TOTAL (10^4), products
 * stay below 2^53, so plain numbers are exact. `allocate` can also take paise amounts as weights,
 * which exceeds that bound, so it multiplies with BigInt.
 */
export type Paise = number;

/** ₹10 crore: the largest amount of a single record. */
export const MAX_PAISE = 10_000_000_000;

export type MoneyParseError =
  'EMPTY' | 'INVALID_FORMAT' | 'TOO_MANY_DECIMALS' | 'ZERO' | 'TOO_LARGE';

export type MoneyParseResult =
  | { readonly ok: true; readonly paise: Paise }
  | { readonly ok: false; readonly error: MoneyParseError };

const PLAIN_DIGITS = /^\d+$/;
const INDIAN_GROUPING = /^\d{1,2}(,\d{2})*,\d{3}$/;
/** Digits of MAX_PAISE in rupees; anything longer is too large before converting to a number. */
const MAX_RUPEE_DIGITS = 9;

const fail = (error: MoneyParseError): MoneyParseResult => ({ ok: false, error });

/** Parses text typed by a person, using string arithmetic only. */
export function parseInrToPaise(text: string): MoneyParseResult {
  const cleaned = text.replace(/[\s₹]/g, '');
  if (cleaned === '') return fail('EMPTY');

  const parts = cleaned.split('.');
  const [whole = '', fraction = ''] = parts;
  if (parts.length > 2) return fail('INVALID_FORMAT');
  if (!PLAIN_DIGITS.test(whole) && !INDIAN_GROUPING.test(whole)) return fail('INVALID_FORMAT');
  if (parts.length === 2 && !PLAIN_DIGITS.test(fraction)) return fail('INVALID_FORMAT');
  if (fraction.length > 2) return fail('TOO_MANY_DECIMALS');

  const rupees = whole.replace(/,/g, '').replace(/^0+(?=\d)/, '');
  if (rupees.length > MAX_RUPEE_DIGITS) return fail('TOO_LARGE');

  const paise = Number(rupees) * 100 + Number(fraction.padEnd(2, '0'));
  if (paise === 0) return fail('ZERO');
  if (paise > MAX_PAISE) return fail('TOO_LARGE');
  return { ok: true, paise };
}

/**
 * Formats paise with Indian grouping and two decimals, without a currency sign.
 * Written by hand so that the output never depends on the Intl support of the JavaScript engine.
 */
export function formatPaise(paise: Paise): string {
  if (!Number.isSafeInteger(paise)) {
    throw new RangeError('A paise amount must be a safe integer');
  }
  const digits = String(Math.abs(paise)).padStart(3, '0');
  const whole = digits.slice(0, -2);
  const lastThree = whole.slice(-3);
  const groupedRest = whole.slice(0, -3).replace(/\B(?=(\d{2})+$)/g, ',');
  const grouped = groupedRest === '' ? lastThree : `${groupedRest},${lastThree}`;
  return `${paise < 0 ? '-' : ''}${grouped}.${digits.slice(-2)}`;
}
