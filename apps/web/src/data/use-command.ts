import { useRef, useState } from 'react';

import type { CommandInput, CommandName } from '@domain';

import { canQueue, enqueue, type Waiting } from './outbox';
import { SendError, sendCommand, type Result } from './send';
import { settings } from './settings';

export interface QueueInfo {
  readonly label: string;
  readonly amount?: number;
}

type Outcome<K extends CommandName> =
  | { readonly status: 'done'; readonly result: Result<K> }
  /** Saved on this device, and sent later. */
  | { readonly status: 'queued' }
  | { readonly status: 'failed' };

/** Sends changes for one form or button. Pressing again after a failure repeats the same change. */
export function useCommand() {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const last = useRef({ request: '', opId: '' });

  async function run<K extends CommandName>(
    type: K,
    payload: CommandInput<K>,
    queue?: QueueInfo,
  ): Promise<Outcome<K>> {
    const request = JSON.stringify([type, payload]);
    if (last.current.request !== request) last.current = { request, opId: crypto.randomUUID() };
    const { opId } = last.current;
    setBusy(true);
    setProblem(null);
    try {
      const result = await sendCommand(opId, type, payload);
      last.current = { request: '', opId: '' };
      return { status: 'done', result };
    } catch (error) {
      const failure = error as SendError;
      if (failure.code === 'NETWORK' && queue !== undefined && canQueue(type)) {
        await enqueue({
          opId,
          type,
          payload: payload as CommandInput<Waiting['type']>,
          userId: settings.lastUser ?? '',
          groupId: 'groupId' in payload ? (payload.groupId as string) : null,
          label: queue.label,
          amount: queue.amount ?? null,
          createdAt: Date.now(),
          problem: null,
        });
        last.current = { request: '', opId: '' };
        return { status: 'queued' };
      }
      setProblem(failure.message);
      return { status: 'failed' };
    } finally {
      setBusy(false);
    }
  }

  return { busy, problem, setProblem, run };
}
