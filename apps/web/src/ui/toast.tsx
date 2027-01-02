import { CircleCheck } from 'lucide-react';
import { useSyncExternalStore } from 'react';

interface Toast {
  readonly id: number;
  readonly text: string;
  readonly action?: { readonly label: string; readonly run: () => void };
  readonly stays: boolean;
}

let current: Toast | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
let count = 0;
const listeners = new Set<() => void>();
const show = (next: Toast | null) => {
  current = next;
  listeners.forEach((notify) => notify());
};

/** A short message at the top of the screen. `stays` keeps it until its button is used. */
export function toast(text: string, action?: Toast['action'], stays = false): void {
  clearTimeout(timer);
  show({ id: (count += 1), text, stays, ...(action ? { action } : {}) });
  if (!stays) timer = setTimeout(() => show(null), action ? 6_000 : 3_200);
}

export function Toasts() {
  const message = useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => current,
  );
  return (
    <div className="toasts" role="status">
      {message && (
        <div key={message.id} className="toast glass">
          {!message.action && <CircleCheck size={19} className="owed" aria-hidden />}
          {message.text}
          {message.action && (
            <button
              type="button"
              className="strong owed"
              onClick={() => {
                show(null);
                message.action?.run();
              }}
            >
              {message.action.label}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
