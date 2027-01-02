# Splitify

Split daily bills with the people you live with. Only the people who were there pay.

A mobile-first web app (installable on a phone) on Firebase: Google sign-in, Firestore, Cloud
Functions, Storage and Hosting. Money is kept in paise and every change is an append-only ledger
entry. The design is in [documents/](documents/Splitify_Web_Firebase_Specification.md).

## What it does

- Groups, invite links with QR code, invitations by email, roles and join approval
- Expenses with a built-in calculator, old dates, several payers, and equal, exact, percentage,
  share or adjusted splits
- Edit, delete, refund and undo, each with a reason in a history that cannot be changed
- Settle up, optional debt simplification, money between two people, monthly bills
- Receipts, comments, activity, spending charts, CSV and JSON export
- Offline reading and queued entries on a trusted device; light and dark themes

## Layout

| Path                               | Content                                                              |
| ---------------------------------- | -------------------------------------------------------------------- |
| `packages/domain`                  | Money, splits and permissions. Pure TypeScript, shared by both sides |
| `functions`                        | Cloud Functions: the only code that writes data                      |
| `apps/web`                         | The web app (React, Vite, PWA)                                       |
| `firestore.rules`, `storage.rules` | Who may read what. Browsers cannot write documents                   |
| `tests`                            | Rules and server tests on the emulators, and an end-to-end test      |

## Run it

Needs Node 24 or later and Java 21 or later.

```sh
npm install
node functions/build.mjs
npm run emulators   # in one terminal
npm run dev         # in another
```

## Check it

```sh
npm run format:check && npm run lint && npm run typecheck
npm test              # accounting engine and form logic
npm run test:server   # every command and the security rules, on the emulators
npm run test:e2e      # two people on a phone-sized screen
```

## Deploy

Copy `.env.example` to `.env.production.local` and fill in the web app values from the Firebase
console. Then:

```sh
npx firebase login
npx firebase functions:secrets:set INVITE_HMAC_KEY
npm run build && node scripts/check-release.mjs
npx firebase deploy
```
