import { RemoteError } from '@/data/remote/remote-api';
import { formatPaise } from '@/domain/accounting';
import { WrongAccountError } from '@/features/auth/session-controller';
import { GoogleSignInError } from '@/platform/google-identity';

const MESSAGES: Record<string, string> = {
  NOT_MEMBER: 'You are no longer in this group.',
  ROLE_INSUFFICIENT: 'You are not allowed to do this.',
  GROUP_ARCHIVED: 'This group is archived, so it cannot be changed.',
  VERSION_CONFLICT: 'Someone else changed this. Check the latest version and try again.',
  HAS_REFUNDS: 'This expense has a refund. Undo the refund first.',
  HAS_REPAYMENTS: 'This debt has payments. Undo them first.',
  REVERSAL_IS_FINAL: 'This cannot be undone again. Add a new entry instead.',
  OWNER_MUST_TRANSFER: 'You own this group. Make someone else the owner first, or archive it.',
  BALANCE_NOT_ZERO: 'You can leave when nobody in the group owes you, and you owe nobody.',
  NO_SHARED_GROUP: 'You can add debts only with people who share an active group with you.',
  QUOTA_EXCEEDED: 'There is no space for more receipts here.',
  RATE_LIMITED: 'Too many attempts. Please try again later.',
  FRESH_SIGN_IN_REQUIRED: 'Please sign in with Google again to confirm.',
  ACCOUNT_DELETE_BLOCKED:
    'First settle everything you owe or are owed, and hand over the groups you own.',
  VALIDATION: 'Something in this entry is not valid. Check it and try again.',
  UPLOAD_FAILED: 'The receipt could not be uploaded. Please try again.',
};

export function describeCode(code: string | null, detail?: string | null): string {
  const amount = Number(detail);
  if (code === 'OVER_SETTLEMENT') return `Only ₹${formatPaise(amount || 0)} is owed now.`;
  if (code === 'OVER_REFUND') return `Only ₹${formatPaise(amount || 0)} is left to refund.`;
  return MESSAGES[code ?? ''] ?? 'Something went wrong. Please try again.';
}

export function describeError(error: unknown): string {
  if (error instanceof GoogleSignInError) {
    return error.reason === 'cancelled' ? 'Sign-in was cancelled.' : 'Google sign-in did not work.';
  }
  if (error instanceof WrongAccountError) return 'That is a different Google account.';
  if (!(error instanceof RemoteError)) return describeCode(null);
  if (error.kind === 'network' && error.code !== 'UPLOAD_FAILED') {
    return 'This needs a connection. Check your internet and try again.';
  }
  if (error.kind === 'session') return 'Please sign in again.';
  return describeCode(error.code, error.detail);
}
