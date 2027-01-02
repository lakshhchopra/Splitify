import {
  AccountingError,
  FULL_BASIS_POINTS,
  MAX_PAISE,
  computeShares,
  formatPaise,
  parseInrToPaise,
  type MoneyParseError,
  type Paise,
} from './accounting';
import { toSplit } from './expense';
import type { SplitMethod } from './model';

/** Turns what a person types into the numbers of a record, and back. */

export type Parsed<T> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly message: string };
type Texts = Readonly<Record<string, string>>;
type Values = Record<string, number>;

const fail = (message: string) => ({ ok: false, message }) as const;
const done = <T>(value: T) => ({ ok: true, value }) as const;

const MONEY_MESSAGES: Record<MoneyParseError, string> = {
  EMPTY: 'Enter an amount.',
  ZERO: 'The amount must be more than zero.',
  INVALID_FORMAT: 'Enter the amount as a number, for example 250.50.',
  TOO_MANY_DECIMALS: 'Use at most two decimals.',
  TOO_LARGE: 'This amount is too large.',
};

type Fraction = readonly [bigint, bigint];

/** "120.50" as a fraction, or null. */
function toFraction(text: string): Fraction | null {
  const digits = text.replaceAll(',', '');
  if (!/^\d{1,12}(\.\d{1,6})?$/.test(digits)) return null;
  const [whole = '', decimals = ''] = digits.split('.');
  return [BigInt(whole + decimals), 10n ** BigInt(decimals.length)];
}

/** Works out "120 + 80 × 2" exactly, and rounds to the nearest paisa at the end. */
function calculate(text: string): Parsed<Paise> {
  const tokens = text
    .replace(/[\s₹]/g, '')
    .replaceAll('×', '*')
    .replaceAll('÷', '/')
    .replaceAll('−', '-')
    .split(/([-+*/])/);
  let sum: Fraction = [0n, 1n];
  let term: Fraction = [1n, 1n];
  let sign = 1n;
  const addTerm = () => {
    sum = [sum[0] * term[1] + sign * term[0] * sum[1], sum[1] * term[1]];
  };
  for (let i = 0; i < tokens.length; i += 2) {
    const value = toFraction(tokens[i] ?? '');
    const operator = i === 0 ? '+' : tokens[i - 1];
    if (value === null) return fail(MONEY_MESSAGES.INVALID_FORMAT);
    if (operator === '*') term = [term[0] * value[0], term[1] * value[1]];
    else if (operator === '/') {
      if (value[0] === 0n) return fail('You cannot divide by zero.');
      term = [term[0] * value[1], term[1] * value[0]];
    } else {
      if (i > 0) addTerm();
      sign = operator === '-' ? -1n : 1n;
      term = value;
    }
  }
  addTerm();
  const [top, bottom] = sum;
  const paise = (top * 200n + bottom) / (bottom * 2n);
  if (top <= 0n || paise <= 0n) return fail(MONEY_MESSAGES.ZERO);
  return paise > BigInt(MAX_PAISE) ? fail(MONEY_MESSAGES.TOO_LARGE) : done(Number(paise));
}

export const isCalculation = (text: string): boolean => /[-+*/×÷−]/.test(text);

/** An amount, or a small calculation such as "120+80". */
export function parseAmount(text: string): Parsed<Paise> {
  if (isCalculation(text)) return calculate(text);
  const result = parseInrToPaise(text);
  return result.ok ? done(result.paise) : fail(MONEY_MESSAGES[result.error]);
}

/** Like an amount, but empty and zero mean nothing. */
function parseOptionalAmount(text: string): Parsed<Paise> {
  const result = parseInrToPaise(text);
  if (result.ok) return done(result.paise);
  return result.error === 'EMPTY' || result.error === 'ZERO'
    ? done(0)
    : fail(MONEY_MESSAGES[result.error]);
}

function parseSplitValue(method: SplitMethod, text: string): Parsed<number> {
  const trimmed = text.trim();
  switch (method) {
    case 'equal':
      return done(1);
    case 'exact':
      return parseOptionalAmount(trimmed);
    case 'percentage': {
      if (trimmed === '') return done(0);
      if (!/^\d{1,3}(\.\d{1,2})?$/.test(trimmed)) return fail('Enter percentages such as 33.33.');
      return done(Math.round(Number(trimmed) * 100));
    }
    case 'shares':
      return /^[1-9]\d{0,3}$/.test(trimmed)
        ? done(Number(trimmed))
        : fail('Enter shares as whole numbers, such as 1 or 2.');
    case 'custom': {
      const negative = /^[-−]/.test(trimmed);
      const parsed = parseOptionalAmount(trimmed.replace(/^[-−+]/, ''));
      return parsed.ok && negative && parsed.value !== 0 ? done(-parsed.value) : parsed;
    }
  }
}

export function parseSplit(
  method: SplitMethod,
  participants: readonly string[],
  texts: Texts,
): Parsed<Values> {
  if (participants.length === 0) return fail('Choose at least one person.');
  const values: Values = {};
  for (const person of participants) {
    const parsed = parseSplitValue(method, texts[person] ?? '');
    if (!parsed.ok) return parsed;
    values[person] = parsed.value;
  }
  return done(values);
}

/** What each person would pay. The server calculates the same again. */
export function previewShares(
  total: Paise,
  method: SplitMethod,
  values: Values,
): Parsed<ReadonlyMap<string, Paise>> {
  const sum = Object.values(values).reduce((a, b) => a + b, 0);
  if (method === 'exact' && sum !== total) {
    const difference = `₹${formatPaise(Math.abs(total - sum))}`;
    return fail(sum < total ? `${difference} is not assigned yet.` : `${difference} too much.`);
  }
  if (method === 'percentage' && sum !== FULL_BASIS_POINTS) {
    return fail(`The percentages add up to ${sum / 100}, not 100.`);
  }
  try {
    return done(computeShares(total, toSplit(method, values)));
  } catch (error) {
    if (error instanceof AccountingError) return fail(`${error.message}.`);
    throw error;
  }
}

export function parsePaid(total: Paise, texts: Texts): Parsed<Values> {
  const paid: Values = {};
  let sum = 0;
  for (const [person, text] of Object.entries(texts)) {
    const parsed = parseOptionalAmount(text);
    if (!parsed.ok) return parsed;
    if (parsed.value === 0) continue;
    paid[person] = parsed.value;
    sum += parsed.value;
  }
  if (sum === total) return done(paid);
  return fail(`The payers add up to ₹${formatPaise(sum)}, not ₹${formatPaise(total)}.`);
}

/** An amount as plain text for an input field. */
export const amountText = (paise: Paise): string => (paise / 100).toFixed(2);

export function splitValueText(method: SplitMethod, value: number): string {
  switch (method) {
    case 'equal':
      return '';
    case 'shares':
      return String(value);
    case 'percentage':
      return String(value / 100);
    default:
      return value === 0 ? '' : amountText(value);
  }
}
