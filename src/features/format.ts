import { formatPaise, type Paise } from '@/domain/accounting';
import type { Palette } from '@/theme/tokens';

export const rupees = (amount: Paise): string => `₹${formatPaise(Math.abs(amount))}`;

/** Words as well as colour, so that nobody depends on seeing the colour. */
export function describeBalance(amount: Paise): { value: string; valueColor: keyof Palette } {
  if (amount === 0) return { value: 'Settled', valueColor: 'textMuted' };
  return amount > 0
    ? { value: `Owes you ${rupees(amount)}`, valueColor: 'positive' }
    : { value: `You owe ${rupees(amount)}`, valueColor: 'danger' };
}

export function formatTime(timestamp: string): string {
  return new Date(timestamp).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  });
}
