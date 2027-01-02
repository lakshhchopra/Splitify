import type { User } from 'firebase/auth';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';

import { computeShares } from '@domain';

import { chooseDevice, signIn, signOut } from '../data/session';
import { pendingInvitation } from '../data/settings';
import { useCommand } from '../data/use-command';
import { Avatar, Button, Field, Money, Problem, Switch } from '../ui/parts';

const GoogleMark = () => (
  <svg width="19" height="19" viewBox="0 0 48 48" aria-hidden>
    <path
      fill="#4285F4"
      d="M45.1 24.5c0-1.6-.1-3.1-.4-4.5H24v8.5h11.8a10 10 0 0 1-4.4 6.6v5.5h7.1c4.2-3.8 6.6-9.5 6.6-16.1z"
    />
    <path
      fill="#34A853"
      d="M24 46c6 0 10.9-2 14.5-5.3l-7.1-5.5c-2 1.3-4.5 2.1-7.4 2.1-5.7 0-10.5-3.8-12.2-9H4.5v5.7A22 22 0 0 0 24 46z"
    />
    <path fill="#FBBC05" d="M11.8 28.3a13.2 13.2 0 0 1 0-8.6V14H4.5a22 22 0 0 0 0 20z" />
    <path
      fill="#EA4335"
      d="M24 10.7c3.2 0 6.1 1.1 8.4 3.3l6.3-6.3C34.9 4.2 30 2 24 2A22 22 0 0 0 4.5 14l7.3 5.7c1.7-5.2 6.5-9 12.2-9z"
    />
  </svg>
);

const DEMO = [
  ['d1', 'Aman'],
  ['d2', 'Priya'],
  ['d3', 'Kabir'],
] as const;
const DEMO_TOTAL = 90_000;

/** The idea of the app, to try with a finger. */
function Demo() {
  const [there, setThere] = useState<readonly string[]>(['d1', 'd2']);
  const shares = computeShares(DEMO_TOTAL, { method: 'equal', participants: [...there] });
  const toggle = (id: string) =>
    setThere(
      there.includes(id)
        ? there.length > 1
          ? there.filter((other) => other !== id)
          : there
        : [...there, id],
    );
  return (
    <div className="bill">
      <div className="spread">
        <span className="strong">Dinner</span>
        <Money paise={DEMO_TOTAL} className="heading" />
      </div>
      <p className="small muted">Tap who was there</p>
      <div className="people">
        {DEMO.map(([id, name]) => (
          <button
            key={id}
            type="button"
            className="person"
            aria-pressed={there.includes(id)}
            onClick={() => toggle(id)}
          >
            <Avatar id={name} name={name} size={52} />
            <span>{name}</span>
            <small>{shares.has(id) ? <Money paise={shares.get(id) ?? 0} /> : 'was away'}</small>
          </button>
        ))}
      </div>
    </div>
  );
}

export function Landing() {
  const [trusted, setTrusted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const invited = pendingInvitation.get() !== null;

  useEffect(() => {
    document.title = 'Splitify · Split bills with your flatmates';
    void chooseDevice(false);
  }, []);

  const start = async () => {
    setBusy(true);
    setProblem(null);
    try {
      await signIn();
    } catch (error) {
      setProblem((error as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="landing">
      <div className="stack loose">
        <p className="landing-brand">
          <img src="/icon-192.png" width={34} height={34} alt="" />
          Splitify
        </p>
        <div className="stack">
          <h1>{invited ? 'You are invited to a group.' : 'Only who was there pays.'}</h1>
          <p className="muted">
            Split daily bills with the people you live with. Every rupee adds up, and everyone sees
            the same numbers.
          </p>
        </div>
        <Demo />
      </div>
      <div className="stack">
        <Problem>{problem}</Problem>
        <Button className="google" wide busy={busy} onClick={() => void start()}>
          {!busy && <GoogleMark />}
          Continue with Google
        </Button>
        <div className="card">
          <Switch
            label="This is my own device"
            detail="Stay signed in and see your data without a connection."
            checked={trusted}
            onChange={(next) => {
              setTrusted(next);
              void chooseDevice(next);
            }}
          />
        </div>
        <p className="tiny muted center">
          <Link to="/privacy">Privacy notice</Link>
        </p>
      </div>
    </main>
  );
}

export function Onboarding({ user }: { user: User }) {
  const [name, setName] = useState(user.displayName ?? '');
  const [adult, setAdult] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const { busy, problem, setProblem, run } = useCommand();

  useEffect(() => {
    document.title = 'Welcome · Splitify';
  }, []);

  const submit = async () => {
    if (!name.trim()) return setProblem('Enter your name.');
    if (!adult || !agreed) return setProblem('Switch on both to continue.');
    await run('completeOnboarding', { displayName: name, isAdult: true, consent: true });
  };

  return (
    <main className="landing">
      <div className="stack loose">
        <Avatar id={user.uid} name={name || '?'} size={72} />
        <div className="stack">
          <h1>What should your flatmates call you?</h1>
          <p className="muted">Signed in as {user.email}</p>
        </div>
        <div className="card">
          <Field
            label="Your name"
            value={name}
            maxLength={60}
            onChange={(event) => setName(event.target.value)}
          />
        </div>
        <div className="card">
          <Switch label="I am 18 or older" checked={adult} onChange={setAdult} />
          <Switch
            label="I agree to the privacy notice"
            detail="Your name, email and what you add are stored so that your group can split bills."
            checked={agreed}
            onChange={setAgreed}
          />
        </div>
        <p className="small">
          <Link to="/privacy">Read the privacy notice</Link>
        </p>
      </div>
      <div className="stack">
        <Problem>{problem}</Problem>
        <Button wide busy={busy} onClick={() => void submit()}>
          Start using Splitify
        </Button>
        <Button look="neutral" wide onClick={() => void signOut()}>
          Use another account
        </Button>
      </div>
    </main>
  );
}
