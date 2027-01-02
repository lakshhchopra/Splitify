import { useState, useSyncExternalStore } from 'react';

import { toIsoDate } from '@domain';

function subscribe(target: EventTarget, types: readonly string[], notify: () => void) {
  types.forEach((type) => target.addEventListener(type, notify));
  return () => types.forEach((type) => target.removeEventListener(type, notify));
}

export const useOnline = (): boolean =>
  useSyncExternalStore(
    (notify) => subscribe(window, ['online', 'offline'], notify),
    () => navigator.onLine,
  );

/** Today in India, also after the app was open over midnight. */
export const useToday = (): string =>
  useSyncExternalStore(
    (notify) => {
      const stop = subscribe(document, ['visibilitychange'], notify);
      const timer = setInterval(notify, 60_000);
      return () => {
        stop();
        clearInterval(timer);
      };
    },
    () => toIsoDate(Date.now()),
  );

interface InstallPrompt extends Event {
  prompt(): Promise<void>;
}

let installPrompt: InstallPrompt | null = null;
const installListeners = new Set<() => void>();
const offerInstall = (prompt: InstallPrompt | null) => {
  installPrompt = prompt;
  installListeners.forEach((notify) => notify());
};
window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  offerInstall(event as InstallPrompt);
});
window.addEventListener('appinstalled', () => offerInstall(null));

/** A way to add the app to the home screen, where the browser offers one. */
export function useInstall(): (() => void) | null {
  const prompt = useSyncExternalStore(
    (listener) => {
      installListeners.add(listener);
      return () => installListeners.delete(listener);
    },
    () => installPrompt,
  );
  if (prompt === null) return null;
  return () => {
    void prompt.prompt();
    offerInstall(null);
  };
}

/** Keeps showing the last answer while a larger list loads, so that the page does not jump. */
export function useLatest<T>(value: T | undefined): T | undefined {
  const [kept, setKept] = useState(value);
  if (value !== undefined && value !== kept) setKept(value);
  return value ?? kept;
}

const MINUTE = 60_000;

/** The time to the minute, for things that expire. */
export const useNow = (): number =>
  useSyncExternalStore(
    (notify) => {
      const timer = setInterval(notify, MINUTE);
      return () => clearInterval(timer);
    },
    () => Math.floor(Date.now() / MINUTE) * MINUTE,
  );
