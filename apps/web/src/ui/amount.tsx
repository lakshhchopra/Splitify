import { useRef } from 'react';

import { isCalculation, parseAmount } from '@domain';

import { Money } from './parts';

interface AmountProps {
  readonly label: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly autoFocus?: boolean;
}

const KEYS = ['+', '−', '×', '÷'] as const;
const NAMES = { '+': 'Plus', '−': 'Minus', '×': 'Times', '÷': 'Divided by' } as const;

const clean = (text: string): string =>
  text
    .replaceAll('*', '×')
    .replaceAll('/', '÷')
    .replaceAll('-', '−')
    .replace(/[^\d.,+−×÷]/g, '')
    .slice(0, 40);

/** The big amount of a form. It also calculates: "120+80" works, for two receipts at once. */
export function AmountInput({ label, value, onChange, autoFocus = false }: AmountProps) {
  const input = useRef<HTMLInputElement>(null);
  const calculation = isCalculation(value);
  const result = calculation ? parseAmount(value) : null;
  const length = Math.max(1, value.length);
  // Long amounts become smaller, so that they always fit on a phone.
  const size = Math.max(1.5, Math.min(3.9, 27 / length));

  const insert = (key: string) => {
    const at = input.current?.selectionStart ?? value.length;
    onChange(clean(value.slice(0, at) + key + value.slice(at)));
    input.current?.focus();
  };

  return (
    <div className="amount" onClick={() => input.current?.focus()}>
      <div className="amount-line" style={{ fontSize: `${size}rem` }}>
        <span aria-hidden>₹</span>
        <input
          ref={input}
          aria-label={label}
          // The phone shows its number keys. The signs are below.
          inputMode="decimal"
          autoComplete="off"
          placeholder="0"
          autoFocus={autoFocus}
          value={value}
          onChange={(event) => onChange(clean(event.target.value))}
          style={{ width: `${length * 0.66 + 0.1}em` }}
        />
      </div>
      <p className="muted" style={{ minHeight: 24 }} aria-live="polite">
        {result?.ok && (
          <>
            = <Money paise={result.value} />
          </>
        )}
      </p>
      <div className="keys">
        {KEYS.map((key) => (
          <button
            key={key}
            type="button"
            className="key"
            aria-label={NAMES[key]}
            // Keeps the keyboard of the phone open.
            onPointerDown={(event) => event.preventDefault()}
            onClick={() => insert(key)}
          >
            {key}
          </button>
        ))}
      </div>
    </div>
  );
}
