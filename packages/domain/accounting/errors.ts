export type AccountingErrorCode = 'VALIDATION' | 'OVER_SETTLEMENT' | 'OVER_REFUND';

/** A rejected accounting operation. The codes match the typed errors of the server (4.6). */
export class AccountingError extends Error {
  readonly code: AccountingErrorCode;

  constructor(code: AccountingErrorCode, message: string) {
    super(message);
    this.name = 'AccountingError';
    this.code = code;
  }
}

export function invalid(message: string): AccountingError {
  return new AccountingError('VALIDATION', message);
}
