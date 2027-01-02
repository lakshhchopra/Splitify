import { ChevronRight, LoaderCircle, type LucideIcon } from 'lucide-react';
import type { ButtonHTMLAttributes, CSSProperties, InputHTMLAttributes, ReactNode } from 'react';
import { Link } from 'react-router';

import { formatPaise } from '@domain';

// ---- Money -----------------------------------------------------------------------------------

interface MoneyProps {
  readonly paise: number;
  /** Green for money that comes to you, orange for money that you owe. */
  readonly tone?: boolean;
  readonly className?: string;
}

/** An amount without its sign. The words next to it say in which direction the money goes. */
export function Money({ paise, tone = false, className = '' }: MoneyProps) {
  const [whole, decimals] = formatPaise(Math.abs(paise)).split('.') as [string, string];
  const color = !tone || paise === 0 ? '' : paise > 0 ? 'owed' : 'owe';
  return (
    <span className={`money ${color} ${className}`}>
      {/* A sign as well as a colour, so that the direction never depends on colour alone. */}
      {tone && paise !== 0 && <span className="money-sign">{paise > 0 ? '+' : '−'}</span>}
      <span className="money-sign">₹</span>
      {whole}
      {decimals !== '00' && <span className="money-paise">.{decimals}</span>}
    </span>
  );
}

// ---- People ----------------------------------------------------------------------------------

/** Background and text. Each pair reaches a contrast of at least 7:1. */
const AVATARS = [
  ['#cde5ff', '#00315b'],
  ['#ffdcb5', '#4a2800'],
  ['#e6dcff', '#3a1a74'],
  ['#c6ecd5', '#00391f'],
  ['#ffd7e2', '#63002f'],
  ['#c3ecf0', '#00363b'],
  ['#f2e194', '#3b3000'],
] as const;

export function Avatar({ id, name, size = 40 }: { id: string; name: string; size?: number }) {
  const hash = [...id].reduce((sum, letter) => (sum * 31 + letter.charCodeAt(0)) % 9973, 7);
  const [background, color] = AVATARS[hash % AVATARS.length]!;
  const words = name.trim().split(/\s+/);
  const letters = [words[0], words.length > 1 ? words.at(-1) : '']
    .map((word) => [...(word ?? '')][0]?.toUpperCase() ?? '')
    .join('');
  return (
    <span
      className="avatar"
      aria-hidden
      style={{ width: size, height: size, fontSize: size * 0.38, background, color }}
    >
      {letters}
    </span>
  );
}

export function Avatars({
  people,
  size = 32,
  max = 5,
  ring,
}: {
  people: readonly { id: string; name: string }[];
  size?: number;
  max?: number;
  ring?: string;
}) {
  return (
    <span className="avatars" style={{ '--ring': ring } as CSSProperties}>
      {people.slice(0, max).map(({ id, name }) => (
        <Avatar key={id} id={id} name={name} size={size} />
      ))}
      {people.length > max && (
        <span
          className="avatar muted"
          style={{ width: size, height: size, fontSize: size * 0.36, background: 'var(--fill)' }}
        >
          +{people.length - max}
        </span>
      )}
    </span>
  );
}

// ---- Buttons ---------------------------------------------------------------------------------

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  readonly look?: 'primary' | 'soft' | 'neutral' | 'danger' | 'text-danger';
  readonly icon?: LucideIcon;
  readonly busy?: boolean;
  readonly wide?: boolean;
  readonly small?: boolean;
}

export function Button({
  look = 'primary',
  icon: Icon,
  busy = false,
  wide = false,
  small = false,
  children,
  className = '',
  ...props
}: ButtonProps) {
  const size = `${wide ? 'wide' : ''} ${small ? 'small-size' : ''}`;
  return (
    <button
      type="button"
      {...props}
      disabled={busy || props.disabled}
      aria-busy={busy}
      className={`button ${look} ${size} ${className}`}
    >
      {busy ? <span className="spinner" aria-hidden /> : Icon && <Icon size={19} aria-hidden />}
      {children}
    </button>
  );
}

// ---- Lists -----------------------------------------------------------------------------------

interface ItemProps {
  readonly start?: ReactNode;
  readonly title: ReactNode;
  readonly detail?: ReactNode;
  readonly end?: ReactNode;
  readonly endDetail?: ReactNode;
  readonly to?: string;
  readonly onClick?: () => void;
  readonly chevron?: boolean;
  readonly label?: string;
}

/** One line of a list. It is a link or a button when it leads somewhere. */
export function Item({
  start,
  title,
  detail,
  end,
  endDetail,
  to,
  onClick,
  chevron = false,
  label,
}: ItemProps) {
  const content = (
    <>
      {start}
      <span className="grow">
        <span className="strong ellipsis" style={{ display: 'block' }}>
          {title}
        </span>
        {detail && (
          <span className="small muted ellipsis" style={{ display: 'block' }}>
            {detail}
          </span>
        )}
      </span>
      {(end !== undefined || endDetail !== undefined) && (
        <span className="item-end">
          {end !== undefined && <span style={{ display: 'block' }}>{end}</span>}
          {endDetail && <span className="small muted">{endDetail}</span>}
        </span>
      )}
      {chevron && <ChevronRight className="chevron" size={19} aria-hidden />}
    </>
  );
  const className = `item ${start ? '' : 'flat'}`;
  if (to !== undefined) {
    return (
      <Link className={className} to={to} viewTransition aria-label={label}>
        {content}
      </Link>
    );
  }
  return onClick ? (
    <button type="button" className={className} onClick={onClick} aria-label={label}>
      {content}
    </button>
  ) : (
    <div className={className}>{content}</div>
  );
}

export function IconTile({ icon: Icon, hue }: { icon: LucideIcon; hue?: string }) {
  return (
    <span className="tile" style={{ '--hue': hue ?? 'var(--accent)' } as CSSProperties}>
      <Icon size={20} aria-hidden />
    </span>
  );
}

export function Section({
  title,
  action,
  children,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="section">
      {action ? (
        <div className="spread">
          <h2 className="heading" style={{ fontSize: '1.0625rem' }}>
            {title}
          </h2>
          {action}
        </div>
      ) : (
        <h2>{title}</h2>
      )}
      {children}
    </section>
  );
}

// ---- Choices ---------------------------------------------------------------------------------

interface SegmentsProps<T extends string> {
  readonly label: string;
  readonly options: readonly (readonly [T, string])[];
  readonly value: T;
  readonly onChange: (value: T) => void;
}

export function Segments<T extends string>({ label, options, value, onChange }: SegmentsProps<T>) {
  const index = Math.max(
    0,
    options.findIndex(([option]) => option === value),
  );
  return (
    <div
      className="segments"
      role="radiogroup"
      aria-label={label}
      style={{ '--count': options.length, '--index': index } as CSSProperties}
    >
      {options.map(([option, text]) => (
        <button
          key={option}
          type="button"
          role="radio"
          aria-checked={option === value}
          className="segment"
          onClick={() => onChange(option)}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

export function Chips<T extends string>({ label, options, value, onChange }: SegmentsProps<T>) {
  return (
    <div className="wrap" role="radiogroup" aria-label={label}>
      {options.map(([option, text]) => (
        <button
          key={option}
          type="button"
          role="radio"
          aria-checked={option === value}
          className="chip"
          onClick={() => onChange(option)}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

export function Switch({
  label,
  detail,
  checked,
  onChange,
}: {
  label: string;
  detail?: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="item flat" style={{ cursor: 'pointer' }}>
      <span className="grow">
        <span className="strong">{label}</span>
        {detail && (
          <span className="small muted" style={{ display: 'block' }}>
            {detail}
          </span>
        )}
      </span>
      <span className="switch">
        <input
          type="checkbox"
          role="switch"
          checked={checked}
          onChange={(event) => onChange(event.target.checked)}
        />
        <span />
      </span>
    </label>
  );
}

// ---- Fields ----------------------------------------------------------------------------------

type FieldProps = InputHTMLAttributes<HTMLInputElement> & { readonly label: string };

/** A labelled text field. Fields stand together in one card. */
export function Field({ label, ...props }: FieldProps) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      <input autoComplete="off" {...props} />
    </label>
  );
}

// ---- States ----------------------------------------------------------------------------------

export function Problem({ children }: { children: string | null }) {
  return <div role="alert">{children !== null && <p className="notice warn">{children}</p>}</div>;
}

export function Empty({
  icon: Icon,
  title,
  children,
  action,
}: {
  icon: LucideIcon;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="empty">
      <Icon size={34} strokeWidth={1.6} aria-hidden />
      <p className="heading">{title}</p>
      {children && <p className="muted">{children}</p>}
      {action}
    </div>
  );
}

export function Loading({ rows = 4 }: { rows?: number }) {
  return (
    <div className="stack" role="status" aria-label="Loading">
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className="skeleton" style={{ height: index === 0 ? 96 : 64 }} />
      ))}
    </div>
  );
}

export function FullScreenLoading() {
  return (
    <div style={{ display: 'grid', placeItems: 'center', minHeight: '100dvh' }} role="status">
      <LoaderCircle
        size={28}
        className="muted"
        style={{ animation: 'spin 0.8s linear infinite' }}
      />
      <span className="visually-hidden">Loading</span>
    </div>
  );
}
