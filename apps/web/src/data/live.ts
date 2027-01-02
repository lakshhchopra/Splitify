import {
  collection,
  doc,
  onSnapshot,
  type DocumentData,
  type FirestoreError,
  type Query,
  type Unsubscribe,
} from 'firebase/firestore';
import { useCallback, useMemo, useSyncExternalStore } from 'react';

import { db } from './firebase';

/** Shared Firestore listeners: two parts of a page that need the same data use one listener. */

export interface Live<T> {
  /** `undefined` until the first answer. */
  readonly data: T | undefined;
  readonly error: FirestoreError | null;
  readonly fromCache: boolean;
}

export interface Watch<T> {
  readonly key: string;
  readonly start: (
    next: (data: T, fromCache: boolean) => void,
    fail: (error: FirestoreError) => void,
  ) => Unsubscribe;
}

export type WithId<T> = T & { readonly id: string };

interface Source {
  state: Live<unknown>;
  readonly listeners: Set<() => void>;
  stop: Unsubscribe | null;
  timer: ReturnType<typeof setTimeout> | undefined;
}

const LOADING: Live<never> = { data: undefined, error: null, fromCache: true };
/** Going back to a page within this time shows its data at once and costs no new reads. */
const LINGER_MS = 30_000;
const sources = new Map<string, Source>();

function attach<T>(watch: Watch<T>, listener: () => void): () => void {
  let source = sources.get(watch.key);
  if (source === undefined) {
    source = { state: LOADING, listeners: new Set(), stop: null, timer: undefined };
    sources.set(watch.key, source);
  }
  const current = source;
  clearTimeout(current.timer);
  current.listeners.add(listener);
  if (current.stop === null) {
    const update = (state: Live<unknown>) => {
      current.state = state;
      current.listeners.forEach((notify) => notify());
    };
    current.stop = watch.start(
      (data, fromCache) => update({ data, fromCache, error: null }),
      (error) => {
        current.stop = null; // Firestore ends a listener after an error.
        update({ data: undefined, fromCache: false, error });
      },
    );
  }
  return () => {
    current.listeners.delete(listener);
    if (current.listeners.size > 0) return;
    current.timer = setTimeout(() => {
      current.stop?.();
      sources.delete(watch.key);
    }, LINGER_MS);
  };
}

/** Ends every listener, for example before signing out. */
export function stopAll(): void {
  for (const source of sources.values()) {
    clearTimeout(source.timer);
    source.stop?.();
  }
  sources.clear();
}

const snapshots = new WeakMap<readonly unknown[], readonly Live<unknown>[]>();

export function useLiveAll<T>(watches: readonly Watch<T>[]): readonly Live<T>[] {
  const keys = watches.map(({ key }) => key).join('\n');
  // eslint-disable-next-line react-hooks/exhaustive-deps -- the keys say everything about the watches
  const stable = useMemo(() => watches, [keys]);
  const subscribe = useCallback(
    (listener: () => void) => {
      const stops = stable.map((watch) => attach(watch, listener));
      return () => stops.forEach((stop) => stop());
    },
    [stable],
  );
  const read = () => {
    const next = stable.map(({ key }) => sources.get(key)?.state ?? LOADING);
    const previous = snapshots.get(stable);
    if (previous && next.every((state, index) => state === previous[index])) return previous;
    snapshots.set(stable, next);
    return next;
  };
  return useSyncExternalStore(subscribe, read) as readonly Live<T>[];
}

export function useLive<T>(watch: Watch<T> | null): Live<T> {
  return useLiveAll(watch === null ? [] : [watch])[0] ?? LOADING;
}

export function watchDoc<T>(path: string, options = { metadata: false }): Watch<WithId<T> | null> {
  return {
    key: path,
    start: (next, fail) =>
      onSnapshot(
        doc(db(), path),
        { includeMetadataChanges: options.metadata },
        (snapshot) =>
          next(
            snapshot.exists() ? ({ ...snapshot.data(), id: snapshot.id } as WithId<T>) : null,
            snapshot.metadata.fromCache,
          ),
        fail,
      ),
  };
}

export function watchList<T>(
  path: string,
  name = '',
  build: (all: Query<DocumentData>) => Query<DocumentData> = (all) => all,
): Watch<readonly WithId<T>[]> {
  return {
    key: `${path}?${name}`,
    start: (next, fail) =>
      onSnapshot(
        build(collection(db(), path)),
        (snapshot) =>
          next(
            snapshot.docs.map((row) => ({ ...row.data(), id: row.id }) as WithId<T>),
            snapshot.metadata.fromCache,
          ),
        fail,
      ),
  };
}
