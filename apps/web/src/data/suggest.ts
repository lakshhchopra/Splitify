import type { Category } from '@domain';

/** Words that people use for daily costs. The first match wins. */
const HINTS: readonly (readonly [Category, RegExp])[] = [
  [
    'utilities',
    /electric|\bpower\b|water bill|\bgas\b|cylinder|wi-?fi|internet|broadband|recharge/i,
  ],
  ['rent', /\brent\b|deposit|maintenance/i],
  [
    'groceries',
    /grocer|\bmilk\b|veg(etable|gie)|fruit|\batta\b|\brice\b|\bdal\b|\boil\b|\beggs?\b|bigbasket|blinkit|zepto|instamart/i,
  ],
  [
    'food',
    /dinner|lunch|breakfast|\bfood\b|pizza|biryani|zomato|swiggy|\btea\b|\bchai\b|coffee|snack|restaurant|dhaba|momos/i,
  ],
  [
    'transport',
    /\buber\b|\bola\b|rapido|\bauto\b|\bcab\b|taxi|metro|\bbus\b|petrol|diesel|fuel|parking/i,
  ],
  ['travel', /flight|\btrain\b|hotel|\btrip\b|travel|hostel/i],
  ['entertainment', /movie|netflix|prime video|spotify|party|\bgame|concert/i],
  [
    'household',
    /clean|\bmaid\b|\bcook\b|detergent|\bsoap\b|broom|furniture|repair|plumber|electrician/i,
  ],
  ['health', /medicine|doctor|pharmacy|hospital|medical|\bgym\b/i],
  ['gifts', /\bgift|birthday|\bcake\b/i],
  ['education', /\bbook|course|\bfees?\b|class/i],
  ['shopping', /cloth|shopping|amazon|flipkart|myntra/i],
];

/** A category that fits the description, or null. The person can always choose another one. */
export const suggestCategory = (description: string): Category | null =>
  HINTS.find(([, words]) => words.test(description))?.[0] ?? null;

/** "₹12.4k", "₹1.2L" or "₹3Cr": short enough for the label of a narrow bar. */
export function compactRupees(paise: number): string {
  const rupees = Math.abs(paise) / 100;
  const short = (value: number, unit: string) =>
    `₹${value >= 100 ? Math.round(value) : Math.round(value * 10) / 10}${unit}`;
  if (rupees >= 1_00_00_000) return short(rupees / 1_00_00_000, 'Cr');
  if (rupees >= 1_00_000) return short(rupees / 1_00_000, 'L');
  if (rupees >= 1_000) return short(rupees / 1_000, 'k');
  return `₹${Math.round(rupees)}`;
}
