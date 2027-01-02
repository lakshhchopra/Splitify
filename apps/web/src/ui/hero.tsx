import { Money } from './parts';

/** The big balance, with a bar that shows how much comes to me and how much I owe. */
export function Hero({ owed, owe, overall }: { owed: number; owe: number; overall: boolean }) {
  const net = owed - owe;
  const start = overall ? 'Overall, you' : 'You';
  return (
    <div className="hero">
      <p className="muted strong">
        {net > 0
          ? `${start} are owed`
          : net < 0
            ? `${start} owe`
            : owed > 0
              ? 'It evens out'
              : 'All settled up'}
      </p>
      <p className="display">
        <Money paise={net} tone />
      </p>
      {(owed > 0 || owe > 0) && (
        <>
          <div className="scale" aria-hidden>
            {owed > 0 && <i style={{ flexGrow: owed, background: 'var(--accent)' }} />}
            {owe > 0 && <i style={{ flexGrow: owe, background: 'var(--owe)' }} />}
          </div>
          <div className="spread small muted" style={{ marginTop: 10 }}>
            <span>
              Owed to you <Money paise={owed} className="strong owed" />
            </span>
            <span>
              You owe <Money paise={owe} className="strong owe" />
            </span>
          </div>
        </>
      )}
    </div>
  );
}
