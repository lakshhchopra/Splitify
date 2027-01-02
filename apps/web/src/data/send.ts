import { FirebaseError } from 'firebase/app';
import { httpsCallable } from 'firebase/functions';

import { ERROR_MESSAGES, type CommandInput, type CommandName, type ErrorCode } from '@domain';

import { functions } from './firebase';

/** What each change returns. Most return nothing that the page needs. */
export interface Results {
  createGroup: { groupId: string };
  createExpense: { recordId: string };
  reviseExpense: { recordId: string };
  createDebt: { debtId: string };
  createAttachment: { attachmentId: string; path: string };
  redeemInvitation: { groupId: string; status: 'active' | 'pending' };
}
export type Result<K extends CommandName> = K extends keyof Results ? Results[K] : object;

export type SendErrorCode = ErrorCode | 'NETWORK' | 'SIGNED_OUT' | 'FAULT';

export class SendError extends Error {
  readonly code: SendErrorCode;
  constructor(code: SendErrorCode, message: string) {
    super(message);
    this.name = 'SendError';
    this.code = code;
  }
}

function toSendError(error: unknown): SendError {
  if (error instanceof FirebaseError) {
    const details = 'details' in error ? (error.details as { code?: string } | undefined) : null;
    const code = details?.code;
    if (code && code in ERROR_MESSAGES) return new SendError(code as ErrorCode, error.message);
    if (error.code === 'functions/unauthenticated') {
      return new SendError('SIGNED_OUT', 'Please sign in again.');
    }
    const network =
      ['functions/unavailable', 'functions/deadline-exceeded', 'functions/cancelled'].includes(
        error.code,
      ) ||
      // The library reports a failed connection like this, without a message from the server.
      (error.code === 'functions/internal' && error.message === 'internal');
    if (network) return new SendError('NETWORK', 'No connection. Check it and try again.');
  }
  return new SendError('FAULT', 'Something went wrong. Please try again.');
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function call<T>(name: 'command' | 'query', data: object): Promise<T> {
  if (!navigator.onLine) throw new SendError('NETWORK', 'You are offline.');
  const callable = httpsCallable<object, T>(functions, name, { timeout: 30_000 });
  for (let attempt = 0; ; attempt += 1) {
    try {
      return (await callable(data)).data;
    } catch (cause) {
      const error = toSendError(cause);
      if (error.code !== 'NETWORK' || attempt >= 2) throw error;
      await wait(800 * 3 ** attempt); // The same operation ID makes a repeat harmless.
    }
  }
}

export const sendCommand = <K extends CommandName>(
  opId: string,
  type: K,
  payload: CommandInput<K>,
): Promise<Result<K>> => call('command', { opId, type, payload });

export interface InvitationPreview {
  readonly groupId: string;
  readonly groupName: string;
  readonly memberCount: number;
  readonly requireApproval: boolean;
  readonly myStatus: 'active' | 'pending' | null;
}
export interface MyInvitation {
  readonly invitationId: string;
  readonly groupName: string;
  readonly invitedBy: string;
}

export const previewInvitation = (token: string): Promise<InvitationPreview> =>
  call('query', { type: 'previewInvitation', payload: { token } });
export const listMyInvitations = (): Promise<{ invitations: MyInvitation[] }> =>
  call('query', { type: 'listMyInvitations', payload: {} });
