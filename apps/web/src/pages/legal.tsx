import type { ReactNode } from 'react';
import { Link } from 'react-router';

import { Page } from '../ui/page';

const CONTACT = import.meta.env.VITE_CONTACT_EMAIL;

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="card pad">
      <h2 className="heading" style={{ fontSize: '1.0625rem', marginBottom: 6 }}>
        {title}
      </h2>
      <div className="muted stack">{children}</div>
    </section>
  );
}

const Contact = () => (
  <Part title="Contact">
    <p>
      {CONTACT ? (
        <>
          Write to <a href={`mailto:${CONTACT}`}>{CONTACT}</a> with any question or complaint about
          your data.
        </>
      ) : (
        'Ask the person who runs this copy of Splitify about any question or complaint on your data.'
      )}
    </p>
  </Part>
);

export function Privacy() {
  return (
    <main className="main plain">
      <Page title="Privacy notice" back="/">
        <div className="stack">
          <Part title="What is stored">
            <p>
              Your name and email address from Google, the groups you are in, the expenses,
              payments, debts, comments and receipt photos that you or your group add, and a record
              of important changes. Location data is removed from photos.
            </p>
          </Part>
          <Part title="Why">
            <p>
              Only to split bills between you and the people you choose. There is no advertising, no
              tracking for advertising, and nothing is sold.
            </p>
          </Part>
          <Part title="Who sees it">
            <p>
              Members of a group see what is in that group. A personal debt is seen only by the two
              people in it.
            </p>
          </Part>
          <Part title="Where">
            <p>
              The data is kept by Google Firebase in Mumbai, India. Google may process sign-in data
              in other countries.
            </p>
          </Part>
          <Part title="How long, and how to delete">
            <p>
              You can delete your account at any time. Your name and email are removed. Expenses
              stay, shown as a former member, because other people need them for their own balances,
              for up to 8 years.
            </p>
            <p>
              <Link to="/delete-account">How to delete your account</Link>
            </p>
          </Part>
          <Contact />
        </div>
      </Page>
    </main>
  );
}

export function DeletionInfo() {
  return (
    <main className="main plain">
      <Page title="Delete your account" back="/">
        <div className="stack">
          <Part title="In the app">
            <p>
              Sign in, open Profile, and choose Delete account. Google asks you to sign in once
              more, to make sure that it is you.
            </p>
          </Part>
          <Part title="Before you can delete">
            <p>
              You owe nothing and nobody owes you, in every group and personal debt. Groups with
              other people need another owner.
            </p>
          </Part>
          <Part title="What happens">
            <p>
              Your profile, email address and sign-in are removed. In groups your name becomes
              "Former member".
            </p>
          </Part>
          <Contact />
        </div>
      </Page>
    </main>
  );
}
