# Splitify Web: Engineering Specification

**Version 3.0 · 2 January 2027 · Web app on Firebase, private circle**

| Item | Value |
|---|---|
| Status | Ready for implementation once the questions in 14.1 are answered. |
| Replaces | `Splitify_Final_Engineering_Specification.md` (v2.0, Android and Supabase). Product and accounting rules carry over; the platform is new. Annex A lists the changes. |
| Audience | The product owner (decisions) and the engineer who builds it phase by phase. |
| Firebase project | `splitify-5a3e8`, Blaze (pay-as-you-go) plan |

**Conventions.** MUST, MUST NOT and SHOULD are normative. Tags: **[V]** checked on 2 January 2027 against Firebase documentation or the npm registry. **[U]** unverified: confirm in the named spike (section 12) before code depends on it. **[D?]** a default that applies until the owner changes it.

---

## 1. Owner decisions

Decisions 1 to 11 and 13 are unchanged from v2.0. Decisions 12 and 14 changed with the move to the web.

| # | Topic | Decision |
|---|---|---|
| 1 | Sign-in | Google only. |
| 2 | Account creation | Signing in with Google creates the account. The name comes from Google and can be edited. |
| 3 | People in records | Accounts only; no name-only people. |
| 4 | Personal debts | Visible to both parties immediately. Either may reverse, within the rules in 5.7. |
| 5 | Personal-debt counterparty | Only someone who shares an active group with the user at creation. |
| 6 | Settlements | Count immediately. Either party may reverse with a reason. |
| 7 | Who owes whom | Direct by default. A per-group "Simplify debts" switch changes suggestions only. |
| 8 | Currency | INR only. |
| 9 | Leaving a group | Self-leave at zero balance only. An owner or admin may remove a member at any balance, with a reason. |
| 10 | Recurring bills | Fixed bills post automatically. Variable bills ask for the amount. |
| 11 | "Custom" split | Equal split plus per-person adjustments. |
| 12 | Release | **Changed:** a responsive web app that can be installed from the browser (PWA). One codebase for phone, tablet and desktop. |
| 13 | Groups | Archive only, never deleted. |
| 14 | Cost | **Changed:** Blaze plan. Designed to stay within or close to the no-cost quotas (section 9). Free `web.app` address; no paid domain. |

---

## 2. Scope

### 2.1 Release 1

- Google sign-in; editable name; sign-out; account deletion; export (JSON for own data, CSV for expenses and settlements).
- Groups: create, edit, archive and unarchive; invite by link, QR code or email match; optional join approval; Owner, Admin and Member roles; remove; leave; transfer ownership.
- Expenses: five split methods; multiple payers; a payer may be outside the split; categories; tags; notes; comments; up to five receipts; revise, reverse, refund; duplicate as a draft.
- Settlements: suggestions (direct and simplified); full or partial; reverse with a reason; cash, UPI, bank transfer or other.
- Personal debts: lent, borrowed, paid for someone, someone paid for you; repayments; reversals.
- Recurring bills: fixed and variable; pause, resume, skip, end.
- Group summary, monthly summary and analytics.
- Live updates; offline reading and queued creates on a trusted device (4.6).
- Light and dark themes; keyboard and screen-reader support (10.2).

### 2.2 Deferred

Native apps; other sign-in methods; multiple currencies; user-defined categories; restore and import; receipt OCR; item-level splits; UPI deep links; push notifications; PDF statements; budgets. When restore arrives it creates new groups only and never merges into live ones.

---

## 3. Technology stack

| Area | Choice | Version | Notes |
|---|---|---|---|
| Language | TypeScript, strict | 7.1.2 [V] | Confirm ESLint and editor tooling support this major version (W1) [U]. |
| UI | React, React DOM | 19.3.1 [V] | |
| Build | Vite | 8.4.6 [V] | Static output for Firebase Hosting. No server rendering: every useful page is behind sign-in. |
| Routing | react-router | 8.5.5 [V] | |
| PWA | vite-plugin-pwa | 2.0.0 [V] | Caches the app shell. Compatibility with Vite 8 [U], W1. |
| Forms | react-hook-form, zod | 7.95.0, 4.6.7 [V] | Zod schemas are shared with Cloud Functions. |
| UI state | zustand | 5.1.1 [V] | Never holds money data. |
| Outbox | idb (IndexedDB) | 8.0.4 [V] | Queued creates and drafts only. |
| Icons | lucide-react | 1.98.0 [V] | |
| Styling | CSS Modules with CSS custom properties | n/a | Tokens in 4.11. |
| Firebase client | firebase (modular) | 13.5.1 [V] | |
| Cloud Functions | firebase-functions, firebase-admin | 7.4.1, 14.7.0 [V] | 2nd generation. Runtime Node 22 [V]. |
| Firebase tooling | firebase-tools | 16.0.1 [V] | Emulators and deployment. |
| Unit and property tests | vitest, fast-check | 5.1.2, 5.0.1 [V] | |
| Rules tests | @firebase/rules-unit-testing | 6.0.0 [V] | Needs Node 24.12 or later. |
| End-to-end tests | @playwright/test | 1.66.1 [V] | Chromium, Firefox and WebKit. |
| Mutation tests | @stryker-mutator/core | 10.3.0 [V] | Domain code only. |

**Firebase services**

| Service | Used for | v2.0 equivalent |
|---|---|---|
| Authentication | Google sign-in | Supabase Auth |
| Cloud Firestore (Standard edition) | All data, live updates, offline cache | Postgres, Realtime, SQLite, sync engine |
| Cloud Functions | Every write, scheduled jobs, receipt processing | Postgres RPCs, Edge Functions |
| Cloud Storage | Receipts | Supabase Storage |
| Hosting | The web app, privacy policy, deletion page | GitHub Pages, APK distribution |
| App Check | Blocks calls that do not come from the app | none |

**Browsers:** current and previous major versions of Chrome, Edge, Safari and Firefox. Firestore's offline cache is supported in Chrome, Safari and Firefox [V]; elsewhere the app works online only.

---

## 4. Architecture

### 4.1 Overview

```
Browser (React PWA)
  reads   ── Firestore listeners, allowed by Security Rules ──▶ Firestore
  writes  ── callable functions ──▶ Cloud Functions ── transaction ──▶ Firestore
  files   ── Storage upload ──▶ Cloud Storage ── trigger ──▶ Cloud Functions
Cloud Scheduler ──▶ recurring bills, reconciliation
```

Three rules define the design:

1. **Clients read directly and never write directly.** Firestore rules deny every client write. Rules cannot reliably check split sums, debt limits and balances together, so those checks live in functions.
2. **One accounting engine.** The same TypeScript package runs in the browser (previews) and in Cloud Functions (truth). v2.0 needed a second implementation in SQL and a differential test between the two; that is gone.
3. **The ledger is append-only.** Balances are derived. They are stored only to make reads and checks fast, and are verified by replay every night.

### 4.2 Repository layout

```
apps/web/             React app: routes, features, components, theme
functions/src/        callables, triggers, scheduled jobs
packages/domain/      accounting, policies, validation (pure TypeScript)
firestore.rules   firestore.indexes.json   storage.rules   firebase.json
tests/rules/   tests/integration/   tests/e2e/
```

- `packages/domain` MUST NOT import React or Firebase. ESLint enforces this in CI.
- Components MUST NOT contain money arithmetic or permission decisions. They call the domain package.
- Each user action calls exactly one callable function.

### 4.3 Write path

Every callable function runs these steps. Steps 3 to 8 happen in one Firestore transaction.

1. Reject the call without valid App Check and Authentication tokens. The actor is `request.auth.uid`, never a value from the payload.
2. Parse the payload with the shared Zod schema.
3. Read `users/{uid}/ops/{opId}`. If the operation is known, return its stored result (6.7).
4. Read the group, the actor's membership and every target document. Reject if the group is archived, the membership is not active, or the role is insufficient.
5. Check `expectedHeadId` or `expectedVersion`.
6. Compute allocations and balances with the domain package and check the limits.
7. Write the ledger entry, derived documents, audit event and operation result.
8. Commit.

Every group write updates the group document, so competing writes in one group are serialised by Firestore's transaction handling. The losing transaction runs again against fresh data. This protects settlement limits from races without a custom lock.

### 4.4 Sync

Firestore listeners replace the v2.0 sync engine: change sequences, cursors, pulls and the local SQL database are not needed.

- Each screen subscribes only to what it shows and unsubscribes when it closes.
- Lists load 50 records at a time [D?], newest first, with "Load more".
- Balances come from one document per group, not from reading the ledger.
- Analytics query ledger entries for the selected period only.

### 4.5 Connection states

Shown in the header: **Live**, **Reconnecting**, **Offline · last updated HH:MM**. Firestore snapshot metadata (`fromCache`) is the source. Data that came from the cache is always labelled.

### 4.6 Offline and the outbox

**Trusted device.** At first sign-in the app asks "Is this your own device?" The default is no.

| Answer | Firestore cache | Outbox | After closing the browser |
|---|---|---|---|
| Yes | `persistentLocalCache` with `persistentMultipleTabManager` | IndexedDB | Cached data stays; offline reading works |
| No | memory only | none; writes need a connection | Nothing financial remains |

Firestore's web cache is not cleared between sessions, and Firebase advises asking about trusted devices before enabling it for sensitive data [V]. The cache MUST be treated as unencrypted. This is weaker than the encrypted database in v2.0, and the browser offers no equivalent (T10).

**Queued offline:** create expense, settlement, personal debt, repayment or comment; upload a receipt once its parent is saved; confirm a variable bill.

**Online only:** everything else, including group settings, invitations, membership, revisions, reversals, refunds, deletion and export.

**Queue states**

- `pending` → `sending` → `done`, in order per group. One tab sends at a time, using the Web Locks API.
- `sending` → `retryWait` on a network or server error. Delay is min(300, 2^attempts) seconds. After 8 attempts → `failed`.
- `sending` → `rejected` on a business error (4.14). The item appears under "Needs attention", where the user can edit and resubmit it with a new `opId`, or discard it.
- Any state → `discarded` if the user loses access to the group. The user is told what was not sent.

Retries reuse the same `opId`, so a lost response never creates a duplicate. Queued amounts appear on a separate line, "Waiting to sync: +₹X / −₹Y", and never change the main balance. The queue is sent while the app is open; background sending is not promised.

### 4.7 Authentication

- `signInWithPopup` with the Google provider. If the popup is blocked, fall back to `signInWithRedirect`.
- The app is served from `splitify-5a3e8.web.app`. For redirect sign-in to work in browsers that block third-party storage, `authDomain` MUST be set to that domain and `https://splitify-5a3e8.web.app/__/auth/handler` MUST be added to the OAuth client's redirect URIs [V]. Spike W2 confirms this on iPhone, including the installed app.
- On an untrusted device, Auth persistence is `browserSessionPersistence`. On a trusted device it is `indexedDBLocalPersistence`.
- The app shows a splash screen until the auth state is known. Signed-in routes do not render before that.
- After first sign-in, `completeOnboarding` records consent and creates the profile. Every other function refuses an account that has not completed it.
- Ownership transfer and account deletion require a Google sign-in within the last five minutes. The function checks `auth_time` in the token.
- Invitation links opened while signed out keep the token in `sessionStorage`, run sign-in, then show the preview.

### 4.8 Sign-out

1. If the outbox has unsent items, show the count and offer "Discard and sign out" or "Cancel".
2. Stop all listeners and the outbox worker, and tell other open tabs to do the same.
3. Terminate Firestore and call `clearIndexedDbPersistence()`.
4. Delete the outbox database and cached receipts.
5. Sign out of Firebase Auth and reload the page.

If the session expires, the cache and outbox stay until the user signs in again. If a different person signs in, steps 2 to 4 run first.

### 4.9 Invitations

- **Link and QR:** a random 256-bit token in the URL fragment: `https://splitify-5a3e8.web.app/join#<token>`. Browsers do not send the fragment to the server, so it does not reach hosting logs. The app removes it from the address bar after reading it. Firestore stores only its SHA-256 hash.
- **Email match:** the server stores an HMAC of the normalised address, keyed by a value in Secret Manager. No email is sent. The invitation appears when someone signs in with that verified address. The inviter sees the same response whether or not the account exists.
- **Limits:** expiry 7 days by default, 14 at most. Links allow 5 uses by default, 50 at most. Email invitations allow one use.
- **Preview:** `previewInvitation` returns only the group name and member count. Joining needs an explicit click.
- **Redeeming:** one transaction checks expiry, revocation and uses, then creates an `active` membership, or `pendingApproval` if the group requires approval (off by default). Redeeming twice as the same person has no further effect.
- **Rejoining** after removal needs a new invitation.
- **Rate limits:** 20 invitations created per person per day; 10 previews or redemptions per person per hour.

### 4.10 Receipts

1. The browser resizes the image to at most 2048 px on the long edge and compresses it to about 1 MB.
2. `createAttachment` checks membership and quotas, then creates a `pending` attachment document.
3. The browser uploads to `uploads/{uid}/{attachmentId}`. Storage rules allow only the owner's path, JPEG, PNG or WebP, and at most 5 MB.
4. A Storage trigger checks the file's real type from its bytes and re-encodes it, which removes location and other metadata **on the server**. It saves the result to `receipts/{groupId}/{attachmentId}`, deletes the upload and marks the attachment `uploaded`. On failure it marks it `failed` with a reason.
5. The app downloads with `getBlob()`, which applies Storage rules on each request. Those rules check active membership in Firestore. W4 confirms the cross-service rule and the bucket CORS settings [U].
6. `getDownloadURL()` MUST NOT be used. Its URLs carry a token and work for anyone who has the link.
7. Deleting needs a reason. The document stays as a tombstone and the file is removed.
8. Quotas [D?]: 5 files per record, 50 MB per user, 100 MB per group.
9. Files left in `uploads/` for more than a day are removed by a bucket lifecycle rule.
10. Payment screenshots are labelled "User-supplied evidence. Not verified payment."

### 4.11 Pages and layout

| Route | Page | Main content |
|---|---|---|
| `/` | Landing (signed out) | What Splitify does, "Continue with Google", privacy link |
| `/home` | Home | Total you owe and are owed, Needs attention, people, recent activity |
| `/groups` | Groups | Active groups with your balance; archived groups |
| `/groups/:groupId` | Group | Tabs: Expenses, Balances, Recurring, Summary, Members, Settings |
| `/groups/:groupId/records/:recordId` | Expense | Payers, split, receipts, comments, history |
| `/people` and `/people/:uid` | People | Group and personal amounts with one person, shown separately and combined |
| `/activity` | Activity | Changes across groups, with filters |
| `/analytics` | Analytics | Spending by month and category |
| `/profile` | Profile | Name, theme, trusted device, export, sign out, delete account |
| `/join` | Invitation | Preview and join |
| `/privacy`, `/delete-account` | Public pages | Privacy notice; how to delete an account |

"Add" opens a dialog from any signed-in page. The group page also has Add expense and Settle up buttons.

**Responsive layout**

| Width | Navigation | Content |
|---|---|---|
| Below 640 px | Bottom bar: Home, Groups, Add, Activity, Profile | One column; dialogs open full screen |
| 640 to 1023 px | Icon rail on the left | One wide column; centred dialogs |
| 1024 px and above | Sidebar with labels and the group list | List and detail side by side; content up to 1200 px wide |

**Visual design**

- CSS custom properties hold all colours, spacing, type sizes and radii. Components never use raw colour values.
- Spacing follows a 4 px grid. Amounts use tabular figures and align right.
- "You owe" and "You are owed" always have a text label and a sign as well as a colour.
- Theme follows the system setting and can be overridden in Profile.

**Page states.** Every data page implements loading (skeleton), empty (with the next action), error (with retry), offline (labelled cached data) and queued (badge per item). Destructive actions state their consequence before confirming.

**Needs attention** lists invitations, join requests, rejected or failed queue items, variable bills waiting for an amount, templates needing review and failed uploads.

### 4.12 Form field rules

Fields are validated in the form and again in the function, with the same Zod schema.

| Form | Field | Required | Default | Rule and message |
|---|---|---|---|---|
| Expense | Amount | yes | empty; numeric keyboard | 1 paisa to ₹10,00,00,000 (10 crore). "Enter an amount from ₹0.01 to ₹10 crore." |
| Expense | Description | yes | empty | 1 to 200 characters. |
| Expense | Category | yes | Other | Fixed list, below. |
| Expense | Date | yes | today (IST) | From 366 days ago to tomorrow. "Date must be within the last year." |
| Expense | Group | yes | last used group | Must be active. Archived groups are not offered. |
| Expense | Paid by | yes | you, for the full amount | At least one payer. Multiple payers must total the amount: live "₹X left to assign" or "₹X over". |
| Expense | Split participants | yes | all active members | At least one. Removing a participant clears only that participant's inputs. |
| Expense | Split method | yes | Equal | Changing the method keeps the participants. Entered inputs are cleared only after confirmation. |
| Expense | Exact amounts | by method | empty | Each ≥ 0. Live remainder shown. Save is disabled until the sum equals the total. |
| Expense | Percentages | by method | equal split in bps | Two decimals. Live total. Save disabled until exactly 100.00. Changing the total never re-normalises silently; "Make equal" is explicit. |
| Expense | Shares | by method | 1 each | Whole numbers, 1 to 10,000. Total weight must not exceed 10,000. |
| Expense | Custom adjustments | by method | 0 each | Signed amounts. Every final share must be ≥ 0. |
| Expense | Tags | no | none | Up to 5 per record; up to 30 characters; stored lowercase. |
| Expense | Note | no | empty | Up to 500 characters. |
| Expense | Receipts | no | none | Up to 5. Each ≤ 1 MB after compression. |
| Settlement | Payer, payee | yes | payer: you | Payee must differ from payer and be a member (or former member, 5.6). |
| Settlement | Amount | yes | the amount owed, if one is owed | 1 paisa to the amount owed. Larger amounts are refused: "Only ₹X is owed to Y in this group." |
| Settlement | Method | yes | none chosen | cash, UPI, bank transfer, other. |
| Settlement | Reference | no | empty | Up to 100 characters. |
| Settlement | Date | yes | today (IST) | Not in the future. |
| Personal debt | Counterparty | yes | none | A person who shares an active group with you (decision 5). Otherwise: "You can record debts only with people you share a group with." |
| Personal debt | Direction | yes | I lent | Four phrasings map to lender, borrower and kind (5.7). |
| Personal debt | Amount | yes | empty | 1 paisa to MAX. |
| Personal debt | Description | yes | empty | 1 to 200 characters. |
| Personal debt | Category | for on-behalf only | Other | Fixed list. |
| Personal debt | Date | yes | today (IST) | As expense date. |
| Recurring bill | Name | yes | empty | 1 to 60 characters. |
| Recurring bill | Mode | yes | fixed | Fixed or variable (decision 10). |
| Recurring bill | Amount | fixed only | empty | As expense amount. Variable bills show a hint amount, optional. |
| Recurring bill | Day of month | yes | today's day | 1 to 31. Short months use their last day (5.9). |
| Recurring bill | Start, end | start yes, end no | today; none | End must be after start. |
| Recurring bill | Participants and split | yes | all active members; Equal | As expense. |
| Group settings | Name | yes | current name | 1 to 80 characters. |
| Group settings | Description | no | empty | Up to 500 characters. |
| Group settings | Currency | fixed | INR | Shown, not editable (decision 8). |
| Group settings | Approval for joins | yes | off | Owner or admin may change it. |
| Invitation | Expiry, uses | yes | 7 days; 5 uses | Expiry 1 to 14 days; uses 1 to 50. |
| Invitation | Email | for in-app invitations | empty | Valid format. The response is the same whether or not an account exists. |
| Profile | Name | yes | from Google | 1 to 60 characters. |

**Categories** [D?]: Food, Groceries, Rent, Utilities, Transport, Travel, Shopping, Entertainment, Health, Education, Gifts, Other. Version 2.0 referred to a list in an earlier document that is not in this repository, so the owner should check this one.

The submit button is disabled after the first click, and the request carries one `opId` (S-01).

### 4.13 Flow states

"Queued" below applies to trusted devices (4.6). On other devices these actions need a connection.

| Flow | Empty | Error | Offline |
|---|---|---|---|
| Sign-in | not applicable | cancelled; popup blocked (S-19) | cannot sign in; message says so |
| Home | "No groups or debts yet." with Create group | retry | cached totals with "Last updated" |
| Groups list | Create or join a group | retry | cached |
| Group balances | "All settled in this group." | retry | cached |
| Add expense | form | inline validation | queued, shown as "Waiting to sync" |
| Revise expense | not applicable | `VERSION_CONFLICT`: "Changed by someone else. Reload to see the latest." | disabled: "Needs a connection" |
| Reverse or refund | not applicable | reason required; `OVER_REFUND` | disabled |
| Record settlement | "Nothing is owed in this group." | `OVER_SETTLEMENT` with the amount owed | queued |
| Reverse settlement | not applicable | reason required | disabled |
| Create personal debt | "Add a person from a shared group." | "You can record debts only with people you share a group with." | queued after revalidation |
| Repayment | "Nothing outstanding." | over principal | queued |
| Confirm variable bill | "No bills need an amount." | validation | queued |
| Accept invitation | not applicable | generic: "This invitation is no longer valid." | disabled: "Needs a connection" |
| Leave group | not applicable | "You owe ₹X. You can leave when this is zero." | disabled |
| Remove member | not applicable | reason required; not allowed on admins or the owner | disabled |
| Archive group | not applicable | warning lists balances; owner only | disabled |
| Export | not applicable | file error with retry | disabled: "Needs a connection" |
| Attachment | "No receipts." | `QUOTA_EXCEEDED`; Failed with retry | queued; uploads resume |
| Sign-out | not applicable | unsent count shown | allowed; unsent items must be discarded first (4.8) |
| Account deletion | not applicable | `ACCOUNT_DELETE_BLOCKED` with reasons (C5) | disabled |

### 4.14 Error codes

Functions return one of these in the error details: `NOT_MEMBER`, `ROLE_INSUFFICIENT`, `GROUP_ARCHIVED`, `VERSION_CONFLICT`, `IDEMPOTENCY_CONFLICT`, `OVER_SETTLEMENT`, `OVER_REFUND`, `REVERSAL_IS_FINAL`, `VALIDATION`, `QUOTA_EXCEEDED`, `RATE_LIMITED`, `OWNER_MUST_TRANSFER`, `BALANCE_NOT_ZERO`, `ACCOUNT_DELETE_BLOCKED`, `REAUTH_REQUIRED`, `ONBOARDING_REQUIRED`. The client never retries these automatically.

---

## 5. Accounting engine (normative)

The engine is pure TypeScript in `packages/domain`. The browser uses it for previews. Cloud Functions use the same package to compute what is stored, and ignore any allocation sent by the client.

### 5.1 Money

- Amounts are integer paise (1 INR = 100 paise). Currency is always `INR`. `MAX_PAISE = 10_000_000_000` (₹10 crore) per record [D?].
- **Parsing** `parseInrToPaise(text)`:
  1. Remove spaces and the ₹ sign. Reject empty input, a leading minus or plus, exponents, and more than two decimal digits.
  2. Accept plain digits (`1500`, `1500.5`, `1500.50`) or Indian grouping (`1,50,000.50`). Commas must sit exactly where Indian grouping puts them (last three digits, then groups of two). Any other comma placement is rejected.
  3. Convert with integer string arithmetic: whole part × 100 + fractional part padded to two digits.
  4. Reject zero and values above `MAX_PAISE`.
- **Display:** a hand-written formatter (no Intl dependency) that groups the integer part the Indian way (lakh, crore) and always shows two decimals. Output is then identical in every browser and in functions. See GV-15.
- **Exact arithmetic:** `alloc` MUST use `BigInt` for `total × weight`, then convert the results back to numbers. Split weights are small, but attribution and refunds use amounts as weights, so a product can reach 10^20, far above the exact limit of a JavaScript number (2^53, about 9 × 10^15). Version 2.0 wrongly stated that every product stays below that limit. Sums of amounts are safe as numbers. Firestore stores integers as 64-bit values.
- **Transport:** amounts travel as JSON integers, which are exact below 2^53.

### 5.2 Time

- Dates and month boundaries use India Standard Time (UTC+05:30, no daylight saving). Client and server share one helper that applies the fixed offset.
- `occurredOn` is a date the user chooses. It may be from 366 days in the past to one day in the future. `createdAt` is set by the server. The device clock is never trusted for ordering (S-06).
- Month attribution uses `occurredOn`.

### 5.3 Split methods

**Participants** are a non-empty set of accounts. A new record may only include active members. A revision may carry forward a former member who was already on the original record, but may not add one (S-24). Ordering key: the participant's `uid`, ascending by character code (the JavaScript `<` operator, never `localeCompare`).

**Largest-remainder allocation** `alloc(total, weights)`, for integer total ≥ 0 and integer weights w_i ≥ 0 with W = Σw_i > 0:

```
base_i = floor(total × w_i / W)
rem_i  = (total × w_i) mod W
left   = total − Σ base_i          (always 0 ≤ left < n, because each rem_i / W < 1)
add 1 to the `left` indices with the largest rem_i; ties broken by ascending ordering key
```

| Method | Input | Validation | Allocation |
|---|---|---|---|
| Equal | participant set | at least 1 participant | alloc(total, all 1) |
| Exact | amount per participant, paise, ≥ 0 | amounts sum to total exactly | amounts used as given |
| Percentage | basis points per participant (0.01% precision), each ≥ 0 | sum = 10,000 exactly | alloc(total, bps) |
| Shares | positive integer weight per participant | each ≥ 1; sum ≤ 10,000 | alloc(total, weights) |
| Custom (equal plus adjustments) | signed adjustment per participant, paise, may be 0 | R = total − Σ adjustments ≥ 0; each final share ≥ 0 | base = alloc(R, all 1) over the participants; share_i = base_i + adjustment_i |

Notes:

- Exact may assign zero to a participant. The zero still appears in the record for audit.
- Percentages are stored as basis points and displayed with two decimals.
- A payer need not participate, and a participant need not pay.

### 5.4 Payers and nets

- Payers are distinct accounts. Each `paid_i > 0`. Payers sum to the total exactly. The default is one payer for the full amount. Multiple payers are entered as exact amounts, or split equally with `alloc`.
- For each record: `net_i = paid_i − share_i`. Σ net = 0 (INV-03, INV-04, INV-09).

### 5.5 Pairwise attribution: "direct"

**Requirement:** "you owe the people who paid for your share" (decision 7).

Each debtor's amount is divided among the payers in proportion to what each is still owed.

```
attribute(record):
  creditors: accounts with net > 0; remaining claim C_p = net_p
  debtors:   accounts with net < 0; amount D_d = −net_d; processed in ascending key order
  for each debtor d:
      split D_d over creditors with C_p > 0 using alloc(D_d, weights = C_p)   (ties: ascending creditor key)
      record transfer d → p for each non-zero part; then C_p = C_p − part
```

**Properties (tested):**

- Each debtor's transfers sum to D_d exactly.
- Each creditor receives exactly its net. The remaining claims always total the remaining debts, and alloc never gives a creditor more than its remaining claim, because D_d × C_p / ΣC ≤ C_p and C_p is an integer.
- Same inputs always give the same output.

The attribution is computed once at commit and stored in the ledger entry, which is immutable. The browser shows the same result as a preview (GV-08, GV-09).

**Pair balance.** `owes(a, b)` is the signed amount a owes b in one group. Positive means a owes b. Antisymmetry: `owes(b, a) = −owes(a, b)`.

```
for each expense transfer d → c of amount t, in a row with sign s:  owes(d, c) += s × t
for each settlement from x to y of amount t, in a row with sign s:  owes(x, y) −= s × t
```

**Position** of person i, where positive means owed to i: `position(i) = −Σ_b owes(i, b)`. Σ_i position(i) = 0 (INV-11).

### 5.6 Settlements

- **Record fields:** payer and payee (two distinct accounts), `amountMinor > 0`, method (cash, UPI, bank transfer, other), optional reference (≤ 100 characters), optional note (≤ 500 characters). Status is always `recorded`. No "verified" state exists (decision 6).
- **Scope:** group or personal. A group settlement affects the group's `owes`. A personal settlement (repayment) reduces one personal debt.
- **Recording** happens inside a Firestore transaction on the group (or on the personal debt). It is rejected unless `amount ≤ max(0, owes(payer, payee))`, with error `OVER_SETTLEMENT` showing the amount owed (INV-13, INV-16). Either party of the pair may record.
- **Direct view:** for each person, the amount owed in either direction, from `owes`.
- **Simplify (per group, default off):** uses positions only. The largest creditor is matched with the largest debtor, ties by ascending key, repeatedly. Suggestions are never written to the ledger (INV-12).
- **Circular case:** A owes B 100, B owes C 100, C owes A 100. All positions are zero, so simplified suggestions are empty. The direct view still shows the three debts.
- **Reversal:** a `reversal` entry with sign −1. Each settlement can be reversed once. Allowed for the recorder, the counterparty, or a group owner or admin (group scope). A reason of at least three characters is required. Reversing restores the prior balance exactly (GV-10). A reversal cannot itself be reversed: record a new settlement instead.
- **Former members.** A group settlement may name a former member as payer or payee, so that a residual can be cleared. The active party records it. The former member cannot see or reverse it (A9 requires active membership for group-scope actions). A new expense never adds a former member (S-24).

### 5.7 Personal debts

- **Fields:** lender, borrower, `principalMinor > 0`, `kind` ∈ {`loan`, `onBehalf`}, description, category (shown for `onBehalf` only; default Other), `occurredOn`, `createdBy` (one of the two parties). In every case the borrower owes the lender the principal. The four phrasings map as follows:

  | Phrase in the app | Lender | Borrower | `kind` | Counts as the user's spending |
  |---|---|---|---|---|
  | I lent money | me | them | `loan` | no |
  | I borrowed money | them | me | `loan` | no |
  | I paid on someone's behalf | me | them | `onBehalf` | no (it is their consumption) |
  | Someone paid on my behalf | them | me | `onBehalf` | yes: full amount, in the chosen category, dated `occurredOn` |
- **Creation precondition:** the two accounts share at least one group with status `active` at that moment (decision 5).
- **Visibility:** both parties, immediately (decision 4). Visibility persists after the shared group ends.
- **Repayments** are settlements with scope `personal`. Either party may record one. The amount must not exceed the outstanding balance (`OVER_SETTLEMENT`; no overpayment in v1). A repayment from the borrower reduces `owes(borrower, lender)`.
- **Reversal:** the recorder or the counterparty, with a reason. A debt may be cancelled by its creator only while it has no repayments. Otherwise its repayments must be reversed first.
- Personal debts never create expense rows and never enter group positions (INV-17). The People view shows group and personal amounts separately, then a labelled combined figure: "Net across group and personal records" (INV-18).

### 5.8 Revisions, reversals and refunds: append-only ledger

- **Ledger collections:** group `entries`, `settlements` and personal-debt `entries` (6.2). Documents are created and never updated or deleted. "Row" in this section means one such document.
- **`entryKind`** ∈ {`expense`, `revision`, `reversal`, `refund`} with `sign` = +1 for expense and revision, −1 for reversal and refund. An entry can be reversed once and revised once. `refundOfId` links a refund to its head.
- **Effective amount** of any row = sign × amount. The balance of a record is the sum over all its rows (INV-14, INV-15).
- **Revision** (one transaction, two rows): a reversal of the current head, which copies its payers, shares and transfers with sign −1; then a new revision with sign +1 and the new inputs. The client passes `expectedHeadId`. If the head has moved, the request fails with `VERSION_CONFLICT` and nothing is written (S-02).
- **Full reversal:** one reversal row copying the head's payers, shares and transfers with sign −1. A reason is required.
- **Records with refunds:** once a record has a refund it cannot be revised or reversed (`VALIDATION`), because that would undo the refunded part twice. To cancel the rest, refund the remaining amount.
- **Reversal of a reversal** is forbidden (`REVERSAL_IS_FINAL`). To restore a record, the user duplicates it into a new draft.
- **Refund** R of head E (`R ≤ E.total − refunds already recorded`, else `OVER_REFUND`):
  - payer and share allocations are `alloc(R, remaining paid)` and `alloc(R, remaining shares)`, where "remaining" is the head's amount minus earlier refunds. No one can be refunded more than their part, however many refunds are made;
  - one refund row with sign −1, total R, those payers and shares;
  - attribution computed from the refund row's own nets (GV-11). A refund of the whole remaining amount instead takes the remaining transfers as they are, so every pair returns exactly to zero. A negative remainder is stored as a transfer in the opposite direction.
  - Σ net change = 0.
- **Duplicate:** creates a local draft with a new opId and copied inputs. It has no ledger row and no balance effect until finalised (INV-25).
- **Edit after settlement:** allowed for anyone who may revise the record (7.2). The revision creates a delta. Existing settlements are unchanged. The UI marks each affected settlement "Expense changed after this payment", with the current amounts shown.

### 5.9 Recurring bills

- **Template fields:** group; mode `fixed` or `variable`; `amountMinor` (fixed) or `expectedMinor` (variable, a hint only); split method and inputs; participants; `dayOfMonth` 1–31; `startsOn`; optional `endsOn`; state `active`, `paused` or `ended`; `version`.
- **Due date** for day d in month m: min(d, last day of m). Day 31 in February becomes 28 or 29 February (GV-13). Dates are IST.
- **Occurrence key:** the document ID is `{templateId}_{dueDate}`, so repeated generation does nothing (INV-19, GV-14).
- **When generation runs:** daily at 00:15 IST, in the `postRecurringBills` function. It processes every due date since its last successful run, so a missed day is caught up. Archived groups are skipped and, as with paused bills, are not backfilled when unarchived. Each template has a `nextDueOn` date that the job advances.
- **Fixed mode:** generation creates a finalised expense in the same transaction, with the template's amount and split. The occurrence is `posted`.
- **Variable mode:** generation creates a `pendingAmount` occurrence. Nothing posts and no balance changes until an active member confirms the amount (`confirmOccurrence`), which creates the expense and marks the occurrence `posted`. Unconfirmed occurrences stay in "Needs attention" and never auto-post (S-17).
- **Skip:** the occurrence becomes `skipped` with a reason. No expense.
- **Pause:** no occurrences are generated while paused. Paused months are not backfilled on resume [D?].
- **End:** no occurrences after `endsOn`, or after a manual end.
- **Participant change:** if a participant is no longer active when an occurrence would be generated, the occurrence becomes `needsReview`. Nothing posts. An owner or admin must edit the template. Splits never change silently.
- **Template edits** affect future occurrences only. Posted expenses are unaffected because they are ledger rows.

### 5.10 Analytics and summaries

- **Spending** for a person in a period = Σ sign × share over expense-type rows in the period. Refunds reduce it.
- **Paid by a person** = Σ sign × paid.
- **Group total** for a period = Σ sign × total over expense-type rows.
- **Not spending:** loans, repayments, settlements, and `onBehalf` debts where the user is the lender.
- **Spending:** an `onBehalf` debt where the user is the borrower (someone paid for them) counts as the user's spending on the debt date. Cancelling that debt removes it again. Repaying it never counts again (no double counting).
- **Lent and borrowed:** principal of personal debts by direction. Outstanding = principal − net repayments.
- Period comparisons use the same definitions. Only committed rows are included. Queued items are shown as a separate note.

### 5.11 Invariants

Each invariant has at least one automated test.

| ID | Invariant | Enforced by |
|---|---|---|
| INV-01 | Every amount is an integer in [1, MAX_PAISE]. | Schema; domain |
| INV-02 | Currency is INR. | Schema |
| INV-03 | Payers sum to the total. | Function; nightly check |
| INV-04 | Shares sum to the total. | Function; nightly check |
| INV-05 | Shares ≥ 0; payer amounts > 0; total > 0. | Schema; domain |
| INV-06 | Before adjustments, each allocated share is the floor or ceiling of its exact quota. Exact splits are used as given. | Property test |
| INV-07 | Basis points sum to exactly 10,000. | Schema |
| INV-08 | Share weights are positive integers with sum ≤ 10,000. | Schema |
| INV-09 | Nets of each entry sum to zero. | Domain; property test |
| INV-10 | Each creditor receives exactly its net and each debtor pays exactly its debt. | Domain; property test |
| INV-11 | Positions in a group sum to zero. | Property test; nightly check |
| INV-12 | Simplify writes nothing. | It has no function; test |
| INV-13 | No settlement exceeds the amount owed when it commits. | Transaction; concurrency test |
| INV-14 | Ledger entries are never updated or deleted. Each is reversed at most once. | Rules; functions use `create()` only; deterministic IDs |
| INV-15 | Stored balances equal a full replay of the ledger. | Nightly check |
| INV-16 | Repayments, net of reversals, never exceed the principal. | Transaction |
| INV-17 | Personal debts never change a group balance. | Separate collection; test |
| INV-18 | The combined figure equals group plus personal amounts, and both parts are shown. | Domain test |
| INV-19 | One occurrence per template and due date. | Deterministic document ID |
| INV-20 | An archived group accepts no ledger writes. No group delete path exists. | Function check; rules |
| INV-21 | Self-leave requires every pair balance of the leaver to be zero, and no items waiting. | Transaction |
| INV-22 | A final statement never changes and only its subject can read it. | Rules |
| INV-23 | Refunds never exceed the refundable amount. | Transaction |
| INV-24 | A revision's net effect equals its new version alone. | Integration test |
| INV-25 | A duplicated draft has no effect until saved. | Drafts are local; test |
| INV-26 | Repeating an `opId` returns the stored result. The same `opId` with a different payload is refused. | Transaction |
| INV-27 | Everyone in a record is an account or a deleted-account tombstone. | Function check |
| INV-28 | Each active group has exactly one active owner. | Transaction; nightly check |

### 5.12 Golden vectors

These vectors must pass in the domain package. Ordering keys are `uid` strings; examples use short names (A < B < C < P1 < P2) for readability.

**Allocation**

- **GV-01:** 10,000 paise among A, B, C (equal) → A 3,334; B 3,333; C 3,333.
- **GV-02:** 2 paise among A, B, C → A 1; B 1; C 0.
- **GV-03:** 1,000 paise, shares 1 : 2 : 3 → 167; 333; 500.
- **GV-04:** 1,000 paise, percentages 33.33 / 33.33 / 33.34 (basis points 3,333 / 3,333 / 3,334) → 333; 333; 334.
- **GV-05:** 1,000 paise, custom with adjustment +200 for A and equal split of the rest → A 467; B 267; C 266.
- **GV-06:** 1 paisa among seven participants → the first key gets 1; the others get 0.
- **GV-07:** an exact split short by one paisa → rejected with `VALIDATION`.

**Attribution (direct)**

- **GV-08:** nets A +50,000; B −10,000; C −40,000. Result: B → A 10,000; C → A 40,000.
- **GV-09 (payers outside the split):** total 90,000. P1 paid 50,000; P2 paid 40,000. A, B and C each owe 30,000 (none of them paid). Result: A → P1 16,667 and A → P2 13,333; B → P1 16,667 and B → P2 13,333; C → P1 16,666 and C → P2 13,334. Check: P1 receives 50,000 and P2 receives 40,000.

**Settlements, reversals, refunds, revisions**

- **GV-10:** owes(A, B) = 10,000. A settles 15,000 to B → rejected `OVER_SETTLEMENT` (owed 10,000). A settles 10,000 → owes = 0. Reversing that settlement restores owes = 10,000.
- **GV-11 (refund):** a 100,000 expense paid by A and split equally between A and B. Before: A +50,000, B −50,000, owes(B, A) = 50,000. Refund R = 30,000: payer allocation A 30,000; share allocation A 15,000 and B 15,000. After: A +35,000, B −35,000, owes(B, A) = 35,000.
- **GV-12 (revision):** 1,000 split equally, revised to 1,200 split equally between A and B. The net effect equals the 1,200 version alone: A +600, B −600.

**Recurrence**

- **GV-13:** day 31 in February 2027 → due 28 February 2027. Day 29 in February 2028 → due 29 February 2028 (leap year).
- **GV-14:** two generation runs for the same template and due date → one occurrence and one expense.

**Money format**

- **GV-15:** `1,50,000.5` → 15,000,050 paise. `12.345` → rejected. `₹ 1500` → 150,000 paise. 150,000 paise displays as `1,500.00`. 15,000,000 paise displays as `1,50,000.00`.

---

## 6. Data model and enforcement

### 6.1 Principles

- Money is stored as integer paise. Timestamps use the server clock. `occurredOn` is a `YYYY-MM-DD` string in IST, so it sorts correctly and has no time-zone ambiguity.
- A person's ID is their Firebase `uid`.
- An expense entry is **one document** holding its payers, shares and transfers, so it can never be half written.
- Group members' names are copied into membership documents. People can read names only for groups they belong to.
- A group has at most 50 members [D?], which keeps the balance document small.

### 6.2 Collections

| Path | Contents | Kind |
|---|---|---|
| `users/{uid}` | `displayName`, `email`, `status`, consent version and time | mutable, private |
| `users/{uid}/groups/{groupId}` | `name`, `role`, `status`; drives the group list | derived |
| `users/{uid}/ops/{opId}` | `requestHash`, `result`, `expireAt` | server only |
| `groups/{groupId}` | `name`, `description`, `currency`, `requireApproval`, `simplify`, `status`, `ownerId`, `version`, `seq`, `createdAt` | mutable |
| `groups/{groupId}/members/{uid}` | `displayName`, `role`, `status`, join and exit details, `version` | mutable |
| `groups/{groupId}/records/{recordId}` | Current view of an expense: `headId`, `status`, `totalMinor`, `refundedMinor`, `description`, `category`, `tags`, `occurredOn`, `createdBy` | derived |
| `groups/{groupId}/entries/{entryId}` | `recordId`, `entryKind`, `sign`, `totalMinor`, `payers`, `shares`, `transfers` (maps and lists), `splitMethod`, `splitInput`, `reversesId`, `revisesId`, `refundOfId`, `reason`, `createdBy`, `createdAt`, `seq` | **ledger** |
| `groups/{groupId}/settlements/{id}` | `payerId`, `payeeId`, `amountMinor`, `method`, `reference`, `note`, `occurredOn`, `entryKind`, `sign`, `reversesId`, `reason`, `createdBy`, `createdAt`, `seq` | **ledger** |
| `groups/{groupId}/state/balances` | `pairs` (one signed amount per pair of people), `seq` | derived |
| `groups/{groupId}/comments/{id}` | `targetId`, `authorId`, `body`, `createdAt`, `deletedAt` | tombstone only |
| `groups/{groupId}/attachments/{id}` | `targetId`, `path`, `mime`, `sizeBytes`, `uploadedBy`, `status`, deletion details | mutable |
| `groups/{groupId}/templates/{id}` | Recurring bill fields from 5.9 | mutable |
| `groups/{groupId}/occurrences/{templateId_dueDate}` | `state`, `recordId`, `reason` | mutable |
| `groups/{groupId}/audit/{id}` | `actorId`, `action`, `targetId`, `reason`, version numbers, `createdAt` | append-only |
| `personalDebts/{debtId}` | `parties` (two IDs), lender, borrower, principal, `kind`, `description`, `category`, `occurredOn`, plus derived `repaidMinor` and `status` | core fields fixed |
| `personalDebts/{debtId}/entries/{id}` | `parties`, repayments, reversals and cancellation | **ledger** |
| `invitations/{id}` | `groupId`, `tokenHash` or `emailHash`, `expiresAt`, `maxUses`, `uses`, `revokedAt`, `createdBy` | mutable |
| `finalStatements/{id}` | `personId`, group name, date, amounts per counterparty | append-only |
| `rateLimits/{uid_bucket}` | `windowStart`, `count` | server only |
| `config/public` | `minClientVersion`, maintenance message, `uploadsEnabled` | admin only |

**Deterministic IDs prevent duplicates.** A created record uses its `opId` as `recordId`. A reversal of entry X has the ID `rev_X`, so a second reversal fails. Occurrences use `{templateId}_{dueDate}`.

### 6.3 Indexes

- `records`: `status` with `occurredOn` descending; `category` with `occurredOn` descending; `tags` (array) with `occurredOn` descending.
- `entries`: `recordId` with `createdAt`.
- `templates` collection group: `state` with `nextDueOn`, for the daily job.
- No single-field indexes on `payers`, `shares`, `transfers`, `splitInput` and `pairs`. They are never queried and would add cost.
- A TTL policy on `ops.expireAt` removes operation results after 30 days. A create repeated later is still refused, because its document already exists.

### 6.4 Security Rules

This is the starting point for `firestore.rules`. Anything not listed is denied.

```
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {

    function signedIn() { return request.auth != null; }
    function member(gid) {
      return get(/databases/$(database)/documents/groups/$(gid)/members/$(request.auth.uid)).data;
    }
    function active(gid) { return signedIn() && member(gid).status == 'active'; }
    function manager(gid) {
      return signedIn() && member(gid).status == 'active'
        && member(gid).role in ['owner', 'admin'];
    }

    match /users/{uid} {
      allow read: if signedIn() && request.auth.uid == uid;
      match /groups/{gid} {
        allow read: if signedIn() && request.auth.uid == uid;
      }
    }

    match /groups/{gid} {
      allow get: if active(gid);
      match /members/{id}     { allow read: if active(gid); }
      match /records/{id}     { allow read: if active(gid); }
      match /entries/{id}     { allow read: if active(gid); }
      match /settlements/{id} { allow read: if active(gid); }
      match /state/{id}       { allow read: if active(gid); }
      match /comments/{id}    { allow read: if active(gid); }
      match /attachments/{id} { allow read: if active(gid); }
      match /templates/{id}   { allow read: if active(gid); }
      match /occurrences/{id} { allow read: if active(gid); }
      match /audit/{id}       { allow read: if manager(gid); }
    }

    match /personalDebts/{id} {
      allow read: if signedIn() && request.auth.uid in resource.data.parties;
      match /entries/{entry} {
        allow read: if signedIn() && request.auth.uid in resource.data.parties;
      }
    }

    match /invitations/{id} {
      allow read: if manager(resource.data.groupId);
    }

    match /finalStatements/{id} {
      allow read: if signedIn() && request.auth.uid == resource.data.personId;
    }

    match /config/public { allow get: if true; }
  }
}
```

- There is no `allow write` anywhere. The Admin SDK used by functions bypasses rules, so function checks are the only protection for writes and need matching test coverage.
- Queries MUST include the filter that the rule checks, for example `where('parties', 'array-contains', uid)`. Firestore rejects queries that could return documents the user may not read.
- Each request here needs one or two document lookups. The limit is 10 for a single document or query [V].

Storage rules follow the same pattern: create only in the user's own `uploads/` path, read only in `receipts/{groupId}/` for active members, and no update or delete.

### 6.5 Function catalogue

Callable functions. All take an `opId` unless marked "read".

| Function | Who may call it |
|---|---|
| `completeOnboarding`, `updateProfile` | self |
| `createGroup` | any onboarded user |
| `updateGroupSettings` | owner, admin |
| `archiveGroup`, `unarchiveGroup` | owner |
| `createInvitation`, `revokeInvitation` | owner, admin |
| `previewInvitation` (read), `listMyInvitations` (read), `redeemInvitation` | any onboarded user |
| `decideJoin` | owner, admin |
| `changeMemberRole`, `transferOwnership` | owner |
| `removeMember` | owner; admin for role Member only |
| `leaveGroup` | member or admin at zero balance |
| `createExpense` | active member |
| `reviseExpense`, `reverseExpense`, `refundExpense` | author; owner; admin for records written by members |
| `recordSettlement` | either party |
| `reverseSettlement` | recorder, either party, owner, admin |
| `createPersonalDebt`, `recordRepayment`, `reverseRepayment` | either party |
| `reversePersonalDebt` | creator, if there are no repayments |
| `saveTemplate`, `setTemplateState`, `skipOccurrence` | owner, admin |
| `confirmOccurrence` | active member |
| `createComment`, `deleteComment` | active member; delete by author |
| `createAttachment`, `deleteAttachment` | active member; delete by uploader, owner or admin (7.2) |
| `exportData` (read) | self; active member for group data |
| `deleteAccount` | self, after a recent sign-in |

Background functions:

| Function | Trigger | Purpose |
|---|---|---|
| `processUpload` | Storage upload finished | Validate, clean and publish a receipt (4.10) |
| `postRecurringBills` | daily, 00:15 IST | Generate due occurrences (5.9) |
| `reconcile` | daily, 03:00 IST | Replay ledgers and compare with stored balances (9.5) |

**Settings for every function:** region `asia-south1` [D?], App Check enforced on callables, `maxInstances` 10 [D?] to limit runaway cost, and a dedicated service account with only the roles it needs.

### 6.6 Concurrency

- Transactions read everything first, then write, as Firestore requires.
- A revision or reversal sends `expectedHeadId`. Settings, roles and templates send `expectedVersion`. A mismatch returns `VERSION_CONFLICT` and writes nothing.
- A name change updates the copies in each membership. It runs in batches and can be repeated safely.

Races with a required test: two settlements of the full amount; two repayments that together exceed the balance; two redemptions of a single-use invitation; two ownership transfers; two revisions of one expense; removal of a member while their write is in flight.

### 6.7 Idempotency

- The client generates `opId` as a UUID. The server stores the SHA-256 of the canonical payload with the result.
- Same `opId`, same payload: the stored result is returned.
- Same `opId`, different payload: `IDEMPOTENCY_CONFLICT`.
- Triggers and scheduled jobs can run more than once, so they use deterministic IDs and check state before writing.

### 6.8 Audit events

Written in the same transaction as the change, with actor, target, time, and reason where one is required. They contain no amounts, descriptions or email addresses. Events cover group settings and archive changes, invitations, joins, role changes, removals, leaving, ownership transfer, every ledger action, recurring bills, receipts, exports and account deletion.

---

## 7. Roles, permissions and lifecycle

### 7.1 States

| Object | Transitions |
|---|---|
| Membership | `pendingApproval` → `active` or `removed`. `active` → `left` or `removed`. Return only through a new invitation. Only `active` gives access. |
| Invitation | open → used up, revoked or expired |
| Group | `active` ⇄ `archived` |
| Expense | current → revised (new current entry) or reversed (final). Refunds add up to the total. |
| Settlement | recorded → reversed (final) |
| Personal debt | open → settled (outstanding is zero) or cancelled (only with no repayments) |
| Template | `active` ⇄ `paused` → `ended` (final) |
| Occurrence | `pendingAmount` or `needsReview` → `posted` or `skipped` |
| Attachment | `pending` → `uploaded` or `failed`; `uploaded` → `deleted` |
| Account | `active` → `deleted` (final) |

### 7.2 Permission matrix

**O** owner, **A** admin, **M** member, **P** pending approval, **F** former, **N** signed-in non-member, **S** signed out. **Y** allowed, **N** denied, **Cx** conditional. The table lives once in `packages/domain/policies`. Functions enforce it, the app uses it to hide controls, and tests check the Security Rules against it.

| ID | Action | O | A | M | P | F | N | S |
|---|---|---|---|---|---|---|---|---|
| A1 | Read group data: members, expenses, settlements, balances, comments, attachment metadata | Y | Y | Y | N | N | N | N |
| A2 | Read an archived group (read only) | Y | Y | Y | N | N | N | N |
| A3 | Create expense, settlement, comment, attachment; confirm a variable occurrence (active group) | Y | Y | Y | N | N | N | N |
| A4 | Create or edit a recurring template; pause, resume, end; skip an occurrence | Y | Y | N | N | N | N | N |
| A5 | Revise own expense | C1 | C1 | C1 | N | N | N | N |
| A6 | Reverse or refund own expense | C1 | C1 | C1 | N | N | N | N |
| A7 | Revise, reverse or refund another person's expense | Y | C2 | N | N | N | N | N |
| A8 | Reverse any group settlement | Y | Y | N | N | N | N | N |
| A9 | Reverse a settlement you recorded or received | C6 | C6 | C6 | N | C6 | N | N |
| A10 | Delete own attachment (tombstone, reason) | Y | Y | Y | N | N | N | N |
| A11 | Delete another person's attachment | Y | C2 | N | N | N | N | N |
| A12 | Edit group settings (name, description, icon, approval setting, cycle) | Y | Y | N | N | N | N | N |
| A13 | Archive or unarchive a group | Y | N | N | N | N | N | N |
| A14 | Create or revoke invitations | Y | Y | N | N | N | N | N |
| A15 | Approve or reject a pending join | Y | Y | N | N | N | N | N |
| A16 | Remove an ordinary member (role member), with reason | Y | Y | N | N | N | N | N |
| A17 | Remove an admin, with reason | Y | N | N | N | N | N | N |
| A18 | Change a member's role to admin | Y | N | N | N | N | N | N |
| A19 | Demote an admin to member | Y | N | N | N | N | N | N |
| A20 | Transfer ownership (typed confirmation, reason) | Y | N | N | N | N | N | N |
| A21 | Leave the group (self) | C4 | C4 | C4 | N | N | N | N |
| A22 | Delete a group | N | N | N | N | N | N | N |
| A23 | View the group's audit log | Y | Y | N | N | N | N | N |
| A24 | Export group data the user can see (CSV) and own data (JSON) | Y | Y | Y | N | N | N | N |
| A25 | Redeem an invitation or join request | N | N | N | N | C7 | C7 | N |
| A26 | Read own final statement | N | N | N | N | Y | N | N |
| A27 | Request account deletion | C5 | C5 | C5 | C5 | C5 | C5 | N |

**Footnotes**

- **C1.** The actor is the author of the current head, the head is not reversed or fully refunded, and the group is active. Reversals and refunds are new rows, so they are audited and visible to all members.
- **C2.** Admins may act only on records authored by members (role member). They may not act on records authored by the owner or by another admin. **Owner to confirm (Q-3).**
- **C4.** The person is active, has zero owes in the group, and has no waiting items in the group. The owner must transfer ownership first (A20). If the owner is the only active member, the owner must archive the group instead.
- **C5.** The account owns no non-archived group with other active members, has zero owes in every group and personal debt, and has no waiting items. Otherwise deletion is refused with `ACCOUNT_DELETE_BLOCKED`, listing the reasons.
- **C6.** The person is the payer or the payee of that settlement. Group-scope settlements require active membership. A former member keeps the right to reverse a personal-scope settlement they are party to.
- **C7.** Holds a valid invitation or join path. Rate limits apply (4.9). Approval follows the group setting.

**Archived groups.** Only A2, A13, A21, A23, A24, A26 and A27 remain available. The owner can unarchive to record settlements.

### 7.3 Membership rules

- Each active group has exactly one owner. Nobody can change their own role.
- Admins can remove members only. Owners can remove admins and members.
- An owner cannot leave or be removed. They transfer ownership first, or archive the group if they are its only active member.
- Invitations always give the Member role.

### 7.4 Ownership, leaving and removal

- **Transfer:** the owner types the group name. In one transaction the owner becomes an admin and the target becomes the owner.
- **Leave:** allowed when every pair balance of the leaver is zero and nothing is waiting for them.
- **Remove:** needs a reason of at least three characters and is allowed at any balance. Past entries stay.
- **Final statement:** written in the same transaction when someone leaves or is removed. It shows what they owe and are owed, per person. Only they can read it.

### 7.5 When access ends

The membership change makes Security Rules deny new reads, and active listeners end with `permission-denied`. Queued writes are refused with `NOT_MEMBER`.

The client then stops the group's listeners, discards its queued items, clears the local cache, reloads, and shows the final statement. Firestore can clear only the whole cache, not one group, so the remaining groups download again. A device that stays offline keeps its cached copy until it reconnects.

---

## 8. Security and privacy

### 8.1 Threats and controls

| # | Threat | Control |
|---|---|---|
| T1 | An outsider uses the public Firebase config | The config is not a secret. Rules deny access without membership; App Check blocks calls from outside the app. |
| T2 | A signed-in stranger guesses a group ID | Membership is checked on every read and write. |
| T3 | A member forges another person's action | The actor comes from the verified token only. |
| T4 | A malicious admin shifts balances | Admins can change only members' records. Each change needs a reason and is visible to the group. |
| T5 | Edits after payment | Full history is kept and affected settlements are flagged. |
| T6 | A removed member writes from an offline queue | Membership is checked again when the write commits. |
| T7 | A leaked invitation link | Expiry, use limit, revocation, preview and rate limits. |
| T8 | Finding out who has an account | Email invitations always return the same response. |
| T9 | Cross-site scripting | React escaping; no `dangerouslySetInnerHTML`; strict Content Security Policy; no third-party scripts beyond Google's. |
| T10 | Someone else uses the computer, or copies the browser profile | Trusted-device choice, off by default; full clear on sign-out. A copied profile on a trusted device remains readable: **accepted risk**. |
| T11 | Malicious upload | Type and size rules, server checks of the file's bytes, and re-encoding. |
| T12 | Shared receipt links | No download URLs; each download checks membership. |
| T13 | Leaked service-account key | See 8.2. |
| T14 | Runaway usage and cost | App Check, `maxInstances`, quotas, rate limits and budget alerts. |
| T15 | Formula injection through CSV export | Text cells that start with `=`, `+`, `-`, `@`, tab or carriage return are prefixed with an apostrophe. |
| T16 | Clickjacking | `frame-ancestors 'none'`. |
| T17 | Compromised dependency | Committed lockfile, `npm audit` in CI, reviewed upgrades. |

### 8.2 The service-account key

The file in `firebase_secrets/` gives administrator access to the whole project and bypasses every Security Rule.

- It MUST NOT be imported by the web app, committed, or uploaded anywhere. `.gitignore` excludes it.
- **The design does not need it.** Deployed functions receive credentials automatically, local work uses the emulators, and the owner deploys with `firebase login`.
- CI deploys with Workload Identity Federation, which issues short-lived credentials instead of a stored key (W5).
- **Action:** delete this key in Google Cloud Console under IAM & Admin → Service Accounts → Keys, then delete the file. Create a new one only if a tool cannot work without it.

### 8.3 Hosting headers

Set in `firebase.json`: a Content Security Policy limited to the app and the Google origins that Auth, Firestore, Functions, Storage and App Check need; `X-Content-Type-Options: nosniff`; `Referrer-Policy: no-referrer`; `Cross-Origin-Opener-Policy: same-origin-allow-popups`, so the sign-in popup works; and a restrictive `Permissions-Policy`. W2 produces the exact origin list.

### 8.4 App Check

Use reCAPTCHA Enterprise. The first 10,000 assessments each month are free [V], and assessments are created when tokens refresh, so the token lifetime controls usage. Turn on monitoring first and enforcement before real data is entered. Local development uses debug tokens, which are secrets.

### 8.5 Logging

Logs never contain amounts, names, emails, descriptions or tokens. A shared logging wrapper enforces this and has a test. Release 1 has no analytics or crash-reporting SDK.

### 8.6 Privacy

India's Digital Personal Data Protection Act 2023 is assumed to apply. v2.0 recorded that most duties start around 13 May 2027, so build for them now. **Legal counsel should confirm this section.**

- **Consent** before a profile is stored: purposes, data collected, retention, contact, and how to withdraw.
- **Age:** users confirm they are 18 or over [D?].
- **Contact:** the owner supplies a grievance email address for the privacy page.
- **Location:** Firestore, Storage and Functions in `asia-south1` (Mumbai) [D?]. Firebase Authentication may process data elsewhere [U]; the privacy notice must say so.
- **Account deletion:** allowed when the person owes nothing, is owed nothing and owns no shared active group. It removes the profile, email and Auth account, and replaces the name with "Former member" in every group. Ledger entries remain because other members depend on them. The default retention is 8 years [D?].
- **Breach:** keep a written runbook covering assessment, containment and notification.

---

## 9. Infrastructure, cost and operations

### 9.1 No-cost quotas on Blaze [V]

| Service | Included at no cost | After that |
|---|---|---|
| Firestore | 1 GiB stored; 50,000 reads, 20,000 writes and 20,000 deletes per day; 10 GiB egress per month | Google Cloud pricing |
| Functions | 2 million calls, 400,000 GB-seconds and 200,000 CPU-seconds per month | US$0.40 per million calls, plus compute |
| Hosting | 10 GB stored; 360 MB transfer per day | US$0.026 per GB stored; US$0.15 per GB transferred |
| Authentication | 50,000 monthly active users | Google Cloud pricing |
| Storage | 5 GB-months stored; 100 GB downloaded per month, **only for buckets in `us-central1`, `us-west1` or `us-east1`** | Cloud Storage pricing |

These Storage figures apply to newer `*.firebasestorage.app` buckets. Older `*.appspot.com` buckets have different quotas.

### 9.2 Expected usage

For 15 people, 4 groups and 60 expenses a month:

| Resource | Estimate | Share of the no-cost quota |
|---|---|---|
| Firestore reads | about 3,000 per day (15 people, 200 reads each) | about 6% |
| Firestore writes | under 100 per day | under 1% |
| Receipts | about 7 MB more per month | Not free in Mumbai, but very small |
| Hosting | about 10 MB per day, with an app bundle under 500 KB | about 3% |

The expected bill is close to zero. Receipt storage in Mumbai, backups and container image storage may add small charges; W5 records the real figure.

### 9.3 Cost protection

- Create a budget in Google Cloud Billing with alerts at 50%, 90% and 100%. Suggested amount: ₹500 per month [D?].
- **A budget sends alerts; it does not stop spending.** The limits in 6.5 and the quotas in 4.10 are the actual brakes.
- `config/public.uploadsEnabled` lets the owner stop uploads at once.
- Keep only recent function container images.

### 9.4 Environments and deployment

- **Local:** the Firebase Emulator Suite. No cloud access or key needed.
- **Production:** `splitify-5a3e8`.
- **Staging:** not in Release 1 [D?]. A second project is the right step if testing against real services becomes frequent.

**CI on every pull request:** lint, typecheck, unit and property tests, rules and integration tests on the emulators, Playwright, dependency audit and secret scan.

**Deployment order from `main`, after approval:** indexes → functions → rules → hosting. Functions must work with the previous app version, because an open tab can run old code. The app compares itself with `config/public.minClientVersion` and asks the user to reload when it is too old. Hosting can roll back to an earlier release.

**Regions are permanent.** A Firestore database cannot move after creation, so confirm Q-1 first.

### 9.5 Backups and reconciliation

- Daily Firestore backups kept for 7 days and weekly backups kept for 14 weeks, the maximum [V].
- A restore creates a **new** database [V]. Backups do not include Security Rules or TTL policies [V], so redeploy those from the repository.
- Point-in-time recovery (up to seven days [V]) costs extra and is off [D?].
- Storage: soft delete kept for at least 7 days [U], W5.
- `reconcile` replays each group changed since the last run, plus every group once a week. It checks INV-03, INV-04, INV-11, INV-15 and INV-28. A mismatch raises an alert. It never repairs data by itself.
- Run a restore drill before real data is entered, then every quarter.

### 9.6 Runbook

| Situation | Response |
|---|---|
| A record is wrong | Correct it with a revision, reversal or refund. Never edit ledger documents in the console. |
| Stored balances are wrong | Archive the group, find the cause, rebuild balances from the ledger, then unarchive. |
| Data loss | Restore to a new database, compare, and re-enter missing items as new entries. |
| Unexpected cost | Turn off uploads, lower `maxInstances`, and check App Check metrics for abuse. |
| Service-account key exposed | Delete the key at once, review Cloud Audit Logs, and check recent data changes. |
| Bad release | Roll back Hosting; redeploy the previous functions and rules from Git. |
| Personal-data breach | Follow the runbook in 8.6. |

---

## 10. Quality

### 10.1 Test layers

| Layer | Tool | Covers |
|---|---|---|
| Unit | Vitest | Money parsing, allocation, validation, policies, golden vectors |
| Property | fast-check | Invariants over random sequences of ledger actions |
| Rules | rules-unit-testing on the emulator | Every read in the permission matrix, and denial of every client write |
| Integration | Vitest on the emulators | Every function, error code, race (6.6), repeat and job |
| End-to-end | Playwright | Main journeys at 375, 768 and 1280 px in three browser engines |
| Manual | 10.5 | Real phones and real Google accounts |

The Firestore emulator does not reproduce all production transaction behaviour [U]. W3 therefore repeats the race tests against the real service.

### 10.2 Accessibility and performance

- WCAG 2.2 AA. Full keyboard use, visible focus, focus kept inside dialogs, labelled inputs, errors announced, and reduced motion respected.
- Usable at 200% text size and at 320 px width. Touch targets are at least 44 px.
- Initial JavaScript under 300 KB compressed [D?]. Largest Contentful Paint under 2.5 seconds on a mid-range phone over 4G. Load analytics and QR code separately.

### 10.3 Merge gates

- Domain code: line coverage at least 98%, branch coverage at least 95%, mutation score at least 85% [D?].
- All golden vectors pass.
- Every new function has tests for allowed, denied, repeated and conflicting calls.

### 10.4 Acceptance scenarios

| ID | Scenario | Expected |
|---|---|---|
| S-01 | Double-click Save | One record |
| S-02 | Two devices revise the same expense | Second gets `VERSION_CONFLICT`; nothing written |
| S-03 | An offline settlement and an online one together exceed the debt | The later one is refused and appears in Needs attention |
| S-04 | The payer is later removed | Record unchanged; shown as a former member |
| S-05 | Reversing a reversal | `REVERSAL_IS_FINAL` |
| S-06 | Device clock three days ahead | The server date decides |
| S-07 | Device in another time zone | IST dates unchanged |
| S-08 | Day 31 in February; 29 February 2028 | Correct due dates (GV-13) |
| S-09 | Receipt quota reached | The expense is saved; the receipt shows as failed |
| S-10 | The recurring job runs twice, or misses a day | One expense per due date; missed dates are posted |
| S-11 | The same invitation is redeemed twice by one person | One membership |
| S-12 | A client writes directly to Firestore | Denied for every collection |
| S-13 | A removed member's queued write | `NOT_MEMBER`; nothing written |
| S-14 | A removed member has the app open | Access ends, cache clears, final statement shown |
| S-15 | Sign-out on a shared computer, then another person signs in | No data from the first person remains |
| S-16 | Refund above the remaining amount | `OVER_REFUND` |
| S-17 | A variable bill is unconfirmed for 60 days | Still pending; no balance change |
| S-18 | Two tabs open with queued items | Each item is sent once |
| S-19 | Popup blocked, or sign-in cancelled | Redirect fallback, or a clear message with retry |
| S-20 | Invitation opened while signed out | Sign-in, preview, then an explicit join |
| S-21 | A file renamed to `.jpg` | Rejected by `processUpload` |
| S-22 | A photo containing GPS data | The stored receipt has none |
| S-23 | A description starting with `=` is exported to CSV | Opens as text, not as a formula |
| S-24 | A new expense includes a former member | `VALIDATION`; allowed only when carried forward in a revision |
| S-25 | ₹10 crore; ₹10 crore plus one paisa | Accepted; rejected |
| S-26 | An old tab is open after a release | It keeps working, or asks for a reload |

### 10.5 Manual script before release

1. Sign in on an iPhone, an Android phone and a computer. Install the app on both phones.
2. Create a group, share the link, and join from a second account.
3. Add an expense with three payers, one outside the split. Check who owes whom.
4. Record a partial settlement, then reverse it.
5. Revise the expense and check the flag on the settlement.
6. Confirm a variable bill and check that one expense appears.
7. Upload a receipt on a slow connection.
8. On a trusted device, add an expense in airplane mode and reconnect.
9. Create a personal debt and repay part of it. Check both accounts.
10. Remove a member who has a balance. Check their screen and final statement.
11. Export CSV and check the totals.
12. Sign out with an unsent item and check the warning.

---

## 11. Roadmap

| Phase | Work | Done when |
|---|---|---|
| 0 | Repository, emulators, CI, spikes W1 to W3, and the domain package with golden vectors | Spikes closed; all vectors pass |
| 1 | App shell, theme, responsive navigation, Google sign-in, onboarding, trusted device, sign-out, Hosting | S-15 and S-19 pass; live on `web.app` |
| 2 | Groups, members, invitations, roles, Security Rules, audit | The group rows of the matrix pass; S-11, S-12, S-14 and S-20 pass |
| 3 | Expenses, balances, revisions, reversals, refunds | S-02, S-05, S-16, S-24 and S-25 pass; 10,000 random ledgers balance |
| 4 | Settlements, personal debts, People page, simplified suggestions | Race tests pass |
| 5 | Recurring bills, summaries, analytics | S-08, S-10 and S-17 pass |
| 6 | Receipts, comments, outbox, export | S-01, S-03, S-09, S-13, S-18, S-21, S-22 and S-23 pass |
| 7 | Account deletion, privacy pages, App Check enforcement, backups, restore drill, budget alerts | Manual script passed; 14 clean nightly reconciliations |

Phases run in order. W4 blocks Phase 6 and W5 blocks Phase 7. No real data is entered before Phase 7 is complete.

---

## 12. Spikes

| Spike | Question | Blocks |
|---|---|---|
| W1 | Do TypeScript 7, ESLint, Vite 8 and vite-plugin-pwa 2 work together? How is `packages/domain` bundled into the functions deployment? | Phase 1 |
| W2 | Do popup and redirect sign-in work on iPhone Safari and in the installed app? Which origins does the Content Security Policy need? | Phase 1 |
| W3 | Do the race tests pass on the real service? Does a listener end promptly when a member is removed? | Phase 3 |
| W4 | Do Storage rules that read Firestore, and `getBlob()` with CORS, work? Does the image library run within function memory limits? | Phase 6 |
| W5 | Keyless CI deployment, backup schedule, Storage soft delete, and actual monthly cost | Phase 7 |

---

## 13. Development setup

Found on this computer: Node 26.15.1, Java 27, Windows 11. There is no Git repository in the project folder yet.

1. Install Node 24 LTS, 24.12 or later, for development. Deployed functions run on Node 22 [V]; use Node 24 there if W1 shows it is supported.
2. Java is needed for the Firestore emulator. Confirm that version 27 works [U].
3. Run `git init`. `.gitignore` is already in place. Confirm `git status` does not list `firebase_secrets/` before the first commit.
4. Use `npx firebase` from a pinned development dependency, then `firebase login`.
5. In the Firebase console, enable Google sign-in, create Firestore and Storage in the chosen region, and register a web app to get the public config.

---

## 14. Decisions

### 14.1 Questions for the owner

| ID | Question | Default | Needed by |
|---|---|---|---|
| Q-1 | Where should data be stored? Mumbai (`asia-south1`) is close to users and keeps data in India, but receipts are not covered by the Storage no-cost quota. This cannot be changed later. | Mumbai | Phase 1 |
| Q-2 | Is offline use needed in Release 1? Dropping it removes the outbox and the trusted-device choice. | Keep it | Phase 1 |
| Q-3 | May admins change only members' records, and not those of the owner or other admins? | Yes | Phase 2 |
| Q-4 | Is the category list in 4.12 right? | Use as listed | Phase 3 |
| Q-5 | What monthly budget should trigger alerts? | ₹500 | Phase 1 |
| Q-6 | Which email address should the privacy page show? | none; required | Phase 7 |

### 14.2 Defaults in effect

| Topic | Default |
|---|---|
| Overpayment | Rejected |
| Editing after a payment | Allowed for anyone who may revise the record, with a reason; payment flagged |
| Joining by link | No approval, unless the group turns it on |
| Recording a settlement | Either party only |
| Paused recurring bills | No backfill on resume |
| Maximum amount | ₹10 crore per record |
| Former members | Final statement only |
| Import and restore by users | Not in Release 1 |

---

## Annex A. Changes from v2.0

| v2.0 | v3.0 | Reason |
|---|---|---|
| Android app, signed APK | Installable web app on Firebase Hosting | Owner's request; no installation or signing-key risk |
| Supabase Postgres | Cloud Firestore | Owner's request |
| SQL functions | Cloud Functions in TypeScript | One accounting engine instead of two |
| Row Level Security | Security Rules for reads; functions for writes | Firestore equivalent |
| Database constraints and triggers | Checks in functions, plus a nightly replay | Firestore has no sum constraints or foreign keys. **This is weaker:** a function bug could store a bad entry, and the nightly check detects it afterwards. |
| SQLite, change sequences, cursors | Firestore listeners and cache | Built in |
| SQLCipher encryption | Trusted-device choice and clearing on sign-out | Browsers have no equivalent. **Weaker on shared devices.** |
| Signed receipt URLs (60 seconds) | Membership check on each download | No link to leak |
| Location data removed on the phone | Removed on the server | Cannot be bypassed |
| Recurring bills generated when a group is opened | Generated by a daily job | Scheduling is available on Blaze |
| Exact arithmetic with JavaScript numbers | `BigInt` inside allocation | The v2.0 bound was wrong for attribution and refunds (5.1) |
| Revising or reversing a refunded expense was undefined | Refused; refund the rest instead (5.8) | It could undo the refunded part twice |
| Strictly free, pauses when idle | Pay-as-you-go, no idle pause | Blaze plan; needs budget alerts |
| Encrypted nightly dumps from CI | Managed Firestore backups | Built in |
| Screenshot blocking | Removed | Not possible in browsers |
| Google Play and Apple requirements | Removed | No app store |

## Annex B. Sources

Checked on 2 January 2027:

- [Firebase pricing](https://firebase.google.com/pricing)
- [Firestore usage and limits](https://firebase.google.com/docs/firestore/quotas)
- [Firestore rules conditions and lookup limits](https://firebase.google.com/docs/firestore/security/rules-conditions)
- [Firestore offline data](https://firebase.google.com/docs/firestore/manage-data/enable-offline)
- [Firestore backups](https://firebase.google.com/docs/firestore/backups)
- [Redirect sign-in best practices](https://firebase.google.com/docs/auth/web/redirect-best-practices)
- [Managing functions and runtimes](https://firebase.google.com/docs/functions/manage-functions)
- [App Check with reCAPTCHA Enterprise](https://firebase.google.com/docs/app-check/web/recaptcha-enterprise-provider)
- [Cloud Storage plan changes](https://firebase.google.com/docs/storage/faqs-storage-changes-announced-sept-2024)
- Package versions: npm registry
