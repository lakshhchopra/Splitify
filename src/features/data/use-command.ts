import { useRef, useState } from 'react';

import type { Payload } from '@/data/remote/remote-api';
import { describeError } from '@/features/errors';
import { newId } from '@/platform/google-identity';

import { useData } from './data-context';

/** Runs one action at a time, and keeps a message when it fails. */
export function useAction() {
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const running = useRef(false);

  /** The result of the action, or null when it failed or another one is still running. */
  const perform = async <T>(action: () => Promise<T>): Promise<T | null> => {
    if (running.current) return null;
    running.current = true;
    setBusy(true);
    setFailure(null);
    try {
      return await action();
    } catch (error) {
      setFailure(describeError(error));
      return null;
    } finally {
      running.current = false;
      setBusy(false);
    }
  };
  return { busy, failure, setFailure, perform };
}

/**
 * Sends commands. Pressing a button again after a lost connection repeats the same operation ID,
 * so the server never does the same thing twice.
 */
export function useCommand() {
  const { engine } = useData();
  const action = useAction();
  const unconfirmed = useRef<{ key: string; opId: string } | null>(null);

  const run = (type: string, payload: Payload): Promise<Payload | null> =>
    action.perform(async () => {
      const key = JSON.stringify([type, payload]);
      if (unconfirmed.current?.key !== key) unconfirmed.current = { key, opId: newId() };
      const result = await engine.run(type, payload, unconfirmed.current.opId);
      unconfirmed.current = null;
      return result;
    });
  return { ...action, run };
}
