import { X } from 'lucide-react';
import { useEffect, useId, useRef, useState, type PointerEvent, type ReactNode } from 'react';

import { Button, Field, Problem } from './parts';

interface SheetProps {
  readonly title: string;
  /** Called after the sheet has moved away. Take it off the page then. */
  readonly onClose: () => void;
  readonly children: ReactNode | ((close: () => void) => ReactNode);
}

const LEAVE_MS = 320;
const DRAG_TO_CLOSE = 110;

/** A panel from the bottom edge, or in the middle of a large screen. Based on a native dialog. */
export function Sheet({ title, onClose, children }: SheetProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const drag = useRef<number | null>(null);
  const heading = useId();
  // Children get a plain state setter. An effect does the closing.
  const [closing, setClosing] = useState(false);
  const close = () => setClosing(true);

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);
  useEffect(() => {
    if (closing) ref.current?.close();
  }, [closing]);

  const move = (event: PointerEvent) => {
    if (drag.current === null || !ref.current) return;
    const distance = Math.max(0, event.clientY - drag.current);
    ref.current.style.transition = 'none';
    ref.current.style.translate = `0 ${distance}px`;
  };
  const drop = (event: PointerEvent) => {
    if (drag.current === null || !ref.current) return;
    const distance = event.clientY - drag.current;
    drag.current = null;
    ref.current.style.transition = '';
    ref.current.style.translate = '';
    if (distance > DRAG_TO_CLOSE) close();
  };

  return (
    <dialog
      ref={ref}
      className="sheet"
      aria-labelledby={heading}
      onClose={() => setTimeout(onClose, LEAVE_MS)}
      onPointerDown={(event) => {
        if (event.target === ref.current) close();
      }}
    >
      <div
        className="sheet-head"
        onPointerDown={(event) => {
          if ((event.target as Element).closest('button')) return;
          drag.current = event.clientY;
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={move}
        onPointerUp={drop}
        onPointerCancel={drop}
      >
        <h2 className="heading" id={heading}>
          {title}
        </h2>
        <button type="button" className="round" aria-label="Close" onClick={close}>
          <X size={20} aria-hidden />
        </button>
      </div>
      <div className="sheet-body stack">
        {typeof children === 'function' ? children(close) : children}
      </div>
    </dialog>
  );
}

interface ReasonSheetProps {
  readonly title: string;
  readonly message: string;
  readonly confirm: string;
  /** Reasons that can be chosen with one tap. */
  readonly suggestions: readonly string[];
  readonly busy: boolean;
  readonly problem: string | null;
  readonly onConfirm: (reason: string) => Promise<boolean>;
  readonly onClose: () => void;
}

const MIN_REASON = 3;

/** Asks why, before something that others will notice. */
export function ReasonSheet({
  title,
  message,
  confirm,
  suggestions,
  busy,
  problem,
  onConfirm,
  onClose,
}: ReasonSheetProps) {
  const [reason, setReason] = useState('');
  const [missing, setMissing] = useState(false);
  return (
    <Sheet title={title} onClose={onClose}>
      {(close) => (
        <form
          className="stack"
          onSubmit={async (event) => {
            event.preventDefault();
            if (reason.trim().length < MIN_REASON) return setMissing(true);
            if (await onConfirm(reason.trim())) close();
          }}
        >
          <p className="muted" style={{ padding: '0 6px' }}>
            {message}
          </p>
          <div className="wrap">
            {suggestions.map((text) => (
              <button
                key={text}
                type="button"
                className="chip"
                aria-pressed={reason === text}
                onClick={() => setReason(text)}
              >
                {text}
              </button>
            ))}
          </div>
          <div className="card">
            <Field
              label="Reason (the group can see it)"
              value={reason}
              maxLength={300}
              onChange={(event) => {
                setReason(event.target.value);
                setMissing(false);
              }}
            />
          </div>
          <Problem>{missing ? 'Choose or write a short reason.' : problem}</Problem>
          <Button type="submit" look="danger" wide busy={busy}>
            {confirm}
          </Button>
        </form>
      )}
    </Sheet>
  );
}
