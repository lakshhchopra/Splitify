import type { GroupChanges, Overview } from '@/domain/records';

export type Payload = Readonly<Record<string, unknown>>;

/**
 * - `network`: no answer, or a temporary server problem. Trying again later is safe.
 * - `session`: the person must sign in again.
 * - `rejected`: the server refused the request. Trying again gives the same answer.
 */
export type RemoteErrorKind = 'network' | 'session' | 'rejected';

export class RemoteError extends Error {
  constructor(
    readonly kind: RemoteErrorKind,
    readonly code: string,
    readonly detail = '',
  ) {
    super(code);
    this.name = 'RemoteError';
  }
}

export interface InvitationPreview {
  readonly group_name: string;
  readonly members: number;
}

export interface RemoteApi {
  /** `opId` stays the same for every retry, so a command runs at most once. */
  execute(opId: string, type: string, payload: Payload): Promise<Payload>;
  pullOverview(): Promise<Overview>;
  /** Null when this person cannot see the group. */
  pullGroup(groupId: string, after: number): Promise<GroupChanges | null>;
  acceptTerms(name: string): Promise<void>;
  previewInvitation(code: string): Promise<InvitationPreview | null>;
  /** Calls `listener` when something changed on the server. Returns a function that stops it. */
  onNotice(personId: string, listener: () => void): () => void;
  uploadReceipt(path: string, file: ArrayBuffer, mime: string): Promise<void>;
  removeReceipt(path: string): Promise<void>;
  /** A link that works for one minute. */
  receiptUrl(path: string): Promise<string>;
}
