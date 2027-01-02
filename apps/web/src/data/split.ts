import {
  amountText,
  formatPaise,
  parseSplit,
  previewShares,
  splitValueText,
  FULL_BASIS_POINTS,
  type Parsed,
  type SplitMethod,
  type Values,
} from '@domain';

/** What a person has chosen and typed in the split part of a form. */
export interface SplitDraft {
  readonly method: SplitMethod;
  readonly participants: readonly string[];
  readonly texts: Readonly<Record<string, string>>;
}

export interface SplitResult {
  /** What the server gets. */
  readonly values: Values;
  /** What each person pays, once there is an amount. */
  readonly shares: ReadonlyMap<string, number> | null;
}

/** A sensible start for each method, so that switching never leaves an empty form. */
export function startTexts(method: SplitMethod, participants: readonly string[]) {
  const texts: Record<string, string> = {};
  if (method === 'shares') for (const id of participants) texts[id] = '1';
  if (method === 'percentage' && participants.length > 0) {
    const each = Math.floor(FULL_BASIS_POINTS / participants.length);
    const rest = FULL_BASIS_POINTS - each * participants.length;
    participants.forEach((id, index) => {
      texts[id] = splitValueText('percentage', each + (index < rest ? 1 : 0));
    });
  }
  return texts;
}

/** The exact amounts that an equal split gives, to start from when one share is different. */
export function equalAmounts(total: number, participants: readonly string[]) {
  const each = Math.floor(total / participants.length);
  const rest = total - each * participants.length;
  return Object.fromEntries(
    participants.map((id, index) => [id, amountText(each + (index < rest ? 1 : 0))]),
  );
}

export function calculateSplit(total: number | null, draft: SplitDraft): Parsed<SplitResult> {
  const { method, participants, texts } = draft;
  const parsed = parseSplit(method, participants, texts);
  if (!parsed.ok) return parsed;
  if (total === null) return { ok: true, value: { values: parsed.value, shares: null } };
  const shares = previewShares(total, method, parsed.value);
  return shares.ok ? { ok: true, value: { values: parsed.value, shares: shares.value } } : shares;
}

/** An amount for an input field, without ".00". */
/** "₹1,200" or "₹90.50", for use inside a sentence. */
export const rupees = (paise: number): string => `₹${formatPaise(paise).replace(/\.00$/, '')}`;

export const plainAmount = (paise: number): string => amountText(paise).replace(/\.00$/, '');
