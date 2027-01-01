import type { PostgrestError, SupabaseClient } from '@supabase/supabase-js';

import { groupChangesSchema, overviewSchema } from '@/domain/records';

import { RemoteError, type InvitationPreview, type Payload, type RemoteApi } from './remote-api';

const BUCKET = 'receipts';
const URL_LIFETIME_SECONDS = 60;
/** PostgreSQL's code for errors that our own functions raise. Their message is a stable code. */
const RAISED = 'P0001';
const PERMISSION_DENIED = '42501';

export function toRemoteError(
  error: Pick<PostgrestError, 'code' | 'message' | 'details'>,
  status: number,
): RemoteError {
  if (error.code === RAISED) {
    return new RemoteError('rejected', error.message, error.details ?? '');
  }
  // Without a valid session the request runs as a signed-out visitor, who may do nothing.
  if (status === 401 || error.code === PERMISSION_DENIED) {
    return new RemoteError('session', 'SESSION_EXPIRED');
  }
  if (status >= 400 && status < 500 && status !== 408 && status !== 429) {
    return new RemoteError('rejected', 'VALIDATION');
  }
  return new RemoteError('network', 'UNAVAILABLE');
}

export function createSupabaseRemote(client: SupabaseClient): RemoteApi {
  async function call(name: string, args: Payload = {}): Promise<unknown> {
    const { data, error, status } = await client.rpc(name, args);
    if (error) throw toRemoteError(error, status);
    return data;
  }
  const bucket = () => client.storage.from(BUCKET);

  return {
    execute: async (opId, type, payload) =>
      (await call('execute_command', {
        p_op_id: opId,
        p_type: type,
        p_payload: payload,
      })) as Payload,

    pullOverview: async () => overviewSchema.parse(await call('pull_overview')),

    async pullGroup(groupId, after) {
      const changes = await call('pull_group', { p_group: groupId, p_after: after });
      return changes === null ? null : groupChangesSchema.parse(changes);
    },

    async acceptTerms(name) {
      await call('accept_terms', { p_name: name });
    },

    previewInvitation: async (code) =>
      (await call('preview_invitation', { p_code: code })) as InvitationPreview | null,

    onNotice(personId, listener) {
      const channel = client.channel(`user:${personId}`, { config: { private: true } });
      channel.on('broadcast', { event: 'changed' }, listener);
      // Private channels check the session token, so it must be set before joining.
      client.realtime.setAuth().then(
        () => channel.subscribe(),
        () => undefined, // Live updates are optional: the app also syncs on a timer.
      );
      return () => void client.removeChannel(channel);
    },

    async uploadReceipt(path, file, mime) {
      const { error } = await bucket().upload(path, file, { contentType: mime });
      if (error) throw new RemoteError('network', 'UPLOAD_FAILED');
    },

    async removeReceipt(path) {
      const { error } = await bucket().remove([path]);
      if (error) throw new RemoteError('network', 'UNAVAILABLE');
    },

    async receiptUrl(path) {
      const { data, error } = await bucket().createSignedUrl(path, URL_LIFETIME_SECONDS);
      if (error) throw new RemoteError('network', 'UNAVAILABLE');
      return data.signedUrl;
    },
  };
}
