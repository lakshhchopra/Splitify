# Splitify: Final Engineering Specification

**Version 2.0 · 31 December 2026 · Android first, private circle**

| Item | Value |
|---|---|
| Status | Final for implementation. The spikes in section 12 must close before the phase that depends on them starts. Decisions in section 14 marked "must confirm" must be answered first. |
| Supersedes | Product requirements and engineering specification v1.2, wherever they conflict. Annex A lists every change. |
| Audience | The product owner (decisions and sign-off) and the engineer who implements it phase by phase. |
| Evidence | Five specialist reviews (A accounting and product flows; B data, security and privacy; C sync, offline and mobile stack; D infrastructure and release; E test strategy and permissions) and one independent fact-check (F). Reports are in `documents/review/`. Finding IDs in this document refer to those reports. |

**Conventions.** MUST, MUST NOT and SHOULD are normative. Fact tags: **[V]** confirmed by the independent fact-check against a primary source on 31 Dec 2026. **[S]** stated by a specialist from a primary source and not independently re-checked. **[U]** unverified: confirm in the named spike before code depends on it. **[D]** decided by the owner. **[D?]** a default that applies until the owner changes it.

---

## 1. Owner decisions (decided)

| # | Topic | Decision | Consequence in this design |
|---|---|---|---|
| 1 | Sign-in | Google only in v1 | Email codes removed. No SMTP, no email sending in v1. Sign-in needs Google Play services on the phone. |
| 2 | Account creation | Sign in with Google; nothing else required | The profile is created from the Google name, which the user can edit. |
| 3 | People in records | Accounts only; no name-only people | Every participant, payer, payee, lender and borrower is an account. |
| 4 | Personal debts | Visible to both parties immediately | Both parties see the debt. Either party may reverse it with a reason. |
| 5 | Personal-debt counterparty | Only people the user shares an active group with, at creation | Checked when the debt is created. The debt stays visible after the shared group ends. |
| 6 | Settlements | Count immediately | No pending-confirmation state. Either party may reverse with a reason. |
| 7 | Who owes whom | Direct by default; per-group "Simplify debts" switch | Simplify changes suggestions only. It never changes records. |
| 8 | Currency | INR only | Currency fixed to INR. Other currencies are rejected. |
| 9 | Leaving a group | Self-leave only at zero balance. Owner or admin may remove a member at any balance, with a reason. | The removed or departed member receives a final statement. |
| 10 | Recurring bills | Per-bill mode: fixed bills auto-post; variable bills ask for the amount | A variable occurrence never posts without a confirmed amount. |
| 11 | "Custom" split | Equal split plus per-person adjustments | Defined in 5.3. |
| 12 | Release | Android first, private circle. iOS later. | iOS needs Sign in with Apple before release (8.8). |
| 13 | Groups | Archive only, never deleted | No delete path in the database or the app. |
| 14 | Cost | Strictly free. No paid domain. | Hosting and invite links use free services (section 9). |

---

## 2. Scope

### 2.1 Release 1 (Android, private circle)

- Google sign-in; profile (name, editable); sign-out; in-app account deletion; data export (JSON for the owner's own data, CSV for expenses and settlements).
- Groups: create; edit settings; archive and unarchive (owner); invitations by link or QR and by in-app email match; join approval; roles Owner, Admin and Member; remove; leave; ownership transfer.
- Expenses: all five split methods; multiple payers; a payer may be outside the split; categories (fixed list); tags; notes; comments; up to five images per record; revise; reverse; refund; duplicate as a draft.
- Settlements: suggestions (direct and simplified); record (full or partial); reverse with reason; method (cash, UPI, bank transfer, other); reference; note.
- Personal debts: lent, borrowed, paid for someone, someone paid for you; repayments (partial or full); reverse repayment or debt with reason.
- Recurring bills: fixed and variable modes; pause, resume, skip, end; confirm variable amounts.
- Screens: Home, Groups, Add, Activity, Profile. The People view opens from Home and from group balances.
- Summaries: group summary; monthly summary; analytics computed on the device.
- Offline: cached reading; queued creates for expenses, settlements, personal debts, repayments, comments, attachments (4.6).
- Light and dark themes; accessibility baseline (10.1).

### 2.2 Deferred

Email codes; iOS; name-only people; group deletion; multiple currencies; user-defined categories (tags stay); restore and import (2.3); receipt OCR; item-level splits; UPI deep links; push and local reminders; PDF statements; budgets; biometric app lock; conflict-resolution UX beyond the rules in 4.6.

### 2.3 Deviations from v1.2 that the owner must confirm

- **Q-4 (must confirm):** import and restore move to v1.1. Release 1 exports only. In v1.1, restore always creates new groups with new IDs after a preview. It never merges into live groups, because a merge would duplicate shared ledger rows.
- **D?** Custom user-defined categories move to v1.1. The fixed category list from v1.2 section 4.8 ships. Tags stay in v1.
- **D?** No push notifications in Release 1. Items that need attention appear when the app opens or syncs.

---

## 3. Technology stack

### 3.1 Versions

| Area | Choice | Version | Tag | Notes |
|---|---|---|---|---|
| Runtime | Expo SDK | 58 | [V] | Released 15 Oct 2026. Do not adopt SDK 59 (beta) during Release 1. |
| Runtime | React Native, React | 0.88.2, 19.3.0 | [V] | Bundled by SDK 58. |
| Navigation | expo-router | ~58.1.2 | [V] | File-based routes. Auth gate in 4.7. |
| Motion | react-native-reanimated, react-native-gesture-handler | 4.7.1, ~3.3.0 | [V] | Use the SDK-bundled versions. npm latest (4.9.0, 3.5.2) is not bundled. |
| Local database | expo-sqlite | ~58.0.20 | [V] | Encryption via the `useSQLCipher` config plugin. Not available in Expo Go. |
| Local database | drizzle-orm (Expo SQLite driver) | 0.45.4 | [V] npm | `useLiveQuery` and `useMigrations` present in this version: [U], spike S3. |
| Local database | drizzle-kit | version paired with 0.45.4 | [U] | Migration generator. Confirm in S3. |
| Secrets | expo-secure-store | ~58.0.4 | [V] | Holds the database key and session material. Size limit [U], spike S1. |
| Files | expo-file-system | ~58.0.18 | [S] | Attachment cache, private to the app. |
| Images | expo-image-manipulator | ~58.0.16 | [S] | Resize and compress. Metadata stripping verified in S1. |
| Auth | Local Expo module on Android Credential Manager (`modules/google-identity`) | androidx.credentials 1.6.0, googleid 1.2.0 | [V] | Replaces @react-native-google-signin/google-signin 17.0.0: its free version has no nonce support, which 4.7 requires. |
| Auth | @supabase/supabase-js, react-native-url-polyfill | 2.121.0 | [V] npm | Client configuration in 4.7. |
| Backend | Supabase: Postgres, Auth, Storage, Realtime, Edge Functions | Free plan | [V] | Limits in section 9. |
| State | Zustand | 5.x | [U] | UI state only. |
| Server state | TanStack Query | 5.x | [U] | Non-financial remote calls only. |
| Forms and validation | React Hook Form, Zod | current | [U] | Zod schemas are shared by screens and use cases. |
| Icons | lucide-react-native | current | [U] | |
| Styling | Token module and StyleSheet | n/a | n/a | NativeWind is not adopted (C-14). |
| Unit tests | Jest, jest-expo preset, React Native Testing Library | per SDK 58 | [U] | Preset name confirmed in S3. |
| Property tests | fast-check | current | [U] | Accounting invariants. |
| End-to-end | Maestro on an Android emulator | current | [U] | Windows support confirmed in S8. Otherwise run on Linux CI. |
| Database tests | pgTAP on the Supabase CLI local stack | per CLI | [S] | Needs Docker. Runs in CI on Linux. |
| Mutation testing | StrykerJS | current | [U] | Domain code only. |

**Platform constraints that shape the design**

- Expo Go cannot be used. SQLCipher and the Google native module need a development build (`expo-dev-client`).
- Google sign-in needs Google Play services. Phones without them cannot sign in. This is accepted for the private circle and disclosed to users (8.8).
- The Android build needs JDK 17 [S] (section 13).

### 3.2 Keep, replace, add (against v1.2 section 6.1)

- **Keep:** Expo, React Native, TypeScript, Expo Router, expo-sqlite, Drizzle, Supabase, Reanimated, Gesture Handler, Lucide, Zod, React Hook Form, Jest, RNTL, Maestro.
- **Replace:** NativeWind with a token module and StyleSheet (C-14). TanStack Query is not used for money (C-01). Zustand is UI state only.
- **Add:** SQLCipher (C-09, OD-16). A native Google sign-in module (B, C-12). Edge Functions for account deletion, attachment validation and export.
- **Drop:** email sign-in and SMTP providers.

---

## 4. Architecture

### 4.1 Layers and module rules

Layers: presentation (screens, components) → application (use cases, Zod validation) → domain (accounting, policies, entities; pure TypeScript) → data (SQLite repositories, Supabase RPC adapters, sync engine) → platform (secure store, files, deep links, Google sign-in).

Folders: `app/` (routes); `src/features/*`; `src/domain/accounting`; `src/domain/policies`; `src/domain/validation`; `src/data/local`; `src/data/remote`; `src/data/sync`; `src/platform`; `src/theme`; `src/stores` (UI state only).

Rules:

- `src/domain/**` MUST NOT import React, React Native, Expo, Supabase, Drizzle or SQLite. An ESLint `no-restricted-imports` rule enforces this and fails CI.
- Screens MUST NOT contain money arithmetic or permission checks. They call use cases.
- Every remote write goes through a repository adapter that calls exactly one RPC.

### 4.2 Single source of truth

- The per-user encrypted SQLite database is the only store the UI reads for money. It is a replica of committed server rows plus local pending rows.
- Each local ledger row has `sync_state` = `synced`, `pending` or `rejected`.
- TanStack Query MUST NOT cache ledger rows. Zustand MUST NOT hold ledger rows.
- Positions, balances and analytics are derived by the domain module from `synced` rows (plus `pending` rows shown separately). No balance is stored as truth; any cache is rebuilt from rows (INV-15).

### 4.3 Write path

- Membership, group and financial tables have no INSERT, UPDATE or DELETE grant for `anon` or `authenticated`. Every write is a SECURITY DEFINER RPC (6.5) that validates the actor, locks, writes, audits and returns a result.
- Edge Functions run only: account deletion, attachment content validation, data export, and attachment object removal. They use the service role on the server. The key never reaches the app.

### 4.4 Sync protocol (replaces the v1.2 overlap window)

**Problem:** a timestamp cursor can miss a transaction that commits after a later-stamped one (C-02).

**Design:**

1. Each group has `groups.change_seq bigint`. Every write in a group MUST first lock the group row (`SELECT ... FOR UPDATE`), then run `UPDATE groups SET change_seq = change_seq + 1 ... RETURNING change_seq`. Every row inserted or updated in that transaction carries this value.
2. The lock is held until commit, so commits inside one group are serialised and their sequence numbers follow commit order. A client that has seen sequence N has seen every committed change below N.
3. The client keeps one cursor per group (highest applied sequence). A pull is `WHERE change_seq > cursor ORDER BY change_seq LIMIT 500`, repeated until empty. Rows are applied by primary key; duplicates are ignored.
4. Ledger rows are never updated. The mutable rows are: group settings, membership status and role, invitations (uses, revoked), comments (tombstone), attachments (status, tombstone), recurring templates (state). Each update takes a new sequence, so the pull returns the change.
5. Personal debts and repayments have no group. They are pulled in full for the user at session start and on a personal notice. The set is bounded (9.2).
6. A full resync of one group (replace its local rows atomically) happens when: the cursor is missing, the local schema changed, the group was purged and rejoined, or the server's `change_seq` is below the local cursor (which should never happen and is logged as a defect).
7. Write RPCs run with a statement timeout of 8 seconds [D?; tune in S2], so no lock is held long.

**Test:** T-SYNC-01 (10.5). Two concurrent writers in one group. A reader that sees sequence N never misses a row below N.

### 4.5 Realtime

- Realtime is a notification only. Payload: `{group_id, change_seq}`. Payloads never contain amounts, names or descriptions.
- Channels: `group:{group_id}` for group changes, and `user:{person_id}` for membership changes and personal debts.
- Authorisation on private channels uses RLS on `realtime.messages` [U]. Confirm the Broadcast-from-database API in spike S2 before Phase 2.
- Fallback if S2 fails: Postgres Changes. Known behaviour [V]: Postgres Changes applies RLS to INSERT and UPDATE, but not DELETE. A DELETE carries only the primary key when RLS is on. Ledger tables have no DELETE, so this does not matter for them, but it is the reason the design never relies on DELETE events.
- The client treats every notice as "pull now", never as data. Pulls also run on app focus and every 120 seconds while the group screen is open [D?].
- Connection states shown in the UI: Live; Reconnecting; Offline; plus "Last synced at HH:MM".

### 4.6 Outbox and offline rules

**Queued offline in Release 1:** create expense (including duplicate-to-draft submit); create settlement; create personal debt; record repayment; add comment; upload attachment (after its parent is acknowledged); confirm a variable occurrence.

**Online only:** group settings; invitations; join approvals; role changes; removal; leave; ownership transfer; archive; revise, reverse or refund (including settlement reversal); attachment deletion; account deletion; export.

Each queue row has: `op_id` (UUID v4 generated on the device; for creates it equals the new record's ID), `op_type`, `group_id` (nullable), `person_id`, `payload_json`, `payload_hash`, `state`, `attempts`, `next_attempt_at`, `last_error_code`, `created_at`.

**States and transitions**

- `pending` → `in_flight`. The worker picks rows FIFO per group. An attachment waits until its parent is `acked`.
- `in_flight` → `acked`. The server returns the result. The local row becomes `sync_state = synced`. The committed row arrives by pull and replaces the local row by ID.
- `in_flight` → `retry_wait` on a network error, timeout or HTTP 5xx. Backoff is min(300, 2^attempts) seconds. After 8 attempts → `failed`.
- `in_flight` → `rejected` on a typed business error: `NOT_MEMBER`, `ROLE_INSUFFICIENT`, `GROUP_ARCHIVED`, `OVER_SETTLEMENT`, `OVER_REFUND`, `VALIDATION`, `VERSION_CONFLICT`, `QUOTA_EXCEEDED`, `IDEMPOTENCY_CONFLICT`, `REVERSAL_IS_FINAL`. Rejected items stay in "Needs your attention" with the reason. The user can edit and resubmit (a new op_id) or discard.
- `retry_wait` → `pending` when due. `SESSION_EXPIRED` → `pending` after re-authentication, without counting an attempt.
- Any state → `discarded` when the user's membership for the group becomes `left` or `removed` (the user is told), or when the user discards it.

**Retries** always reuse `op_id`. The server returns the stored result for a known op (6.7), so a retry after a lost response never duplicates a record (E-SYNC-05).

**Balance effect.** Positions, suggestions and analytics use `synced` rows only. Pending amounts appear as a separate line, "Waiting to sync: +₹X / −₹Y", and never change the headline position.

**Revalidation.** Every queued op is authorised again at commit by the RPC (7.5). Client-side checks at enqueue time are advisory only.

### 4.7 Authentication, session and routing

- **Google sign-in:** the app obtains a Google ID token with a raw nonce and passes the SHA-256 of the nonce to Google. It then calls `supabase.auth.signInWithIdToken({ provider: 'google', token, nonce: rawNonce })`. Supabase nonce validation stays enabled [V]. Skipping it is forbidden.
- Confirm the library and API names in spike S1 [U].
- **Google Cloud:** an Android OAuth client bound to the package name and to the signing certificate fingerprints; a Web client ID used as the token audience. Configure in Phase 1.
- **Session storage:** the Supabase session goes through a custom storage adapter backed by expo-secure-store. If a session exceeds the store's size limit [U], the adapter keeps a random 256-bit key in SecureStore and stores the session encrypted with that key in private app storage. Plain AsyncStorage MUST NOT hold the session. The Supabase React Native guide uses AsyncStorage [V], so its storage advice is not followed here.
- **Client options:** `persistSession: true`, `autoRefreshToken: true`, `detectSessionInUrl: false`. Auto-refresh starts when the app becomes active and stops otherwise [V].
- **Routing:** the root layout shows a splash until the session state is known. The tabs (Home, Groups, Add, Activity, Profile) MUST NOT mount without a valid session. The local database opens only inside the authenticated branch. Protected-route mechanism [U], spike S1.
- **Deep links while signed out:** an invite link is held in memory, sign-in runs, then the invite preview is shown (S-22).
- **Session expiry or revocation** (HTTP 401 or failed refresh): server calls stop, the database and drafts are kept, and the user re-authenticates. Sign-out is a separate deliberate action (4.8).

### 4.8 Local database, encryption and sign-out

- One database file per signed-in user: `splitify-<user_uuid>.db`, encrypted with SQLCipher (`useSQLCipher` plus `expo prebuild`). The key is 32 random bytes created on first sign-in for that user and stored in expo-secure-store under a name derived from the user UUID.
- At open: `PRAGMA key` is set immediately. `PRAGMA cipher_version` MUST return a value, or the app fails closed with an error screen. Without SQLCipher, `PRAGMA key` silently does nothing [V], so this check is required.
- **Sign-out (user action):** if the outbox has `pending`, `in_flight` or `retry_wait` rows, show the count and require "Discard and sign out" or "Cancel". Then, in order: stop realtime and workers → close the database → delete the database file with its `-wal` and `-shm` files → delete the database key → clear in-memory caches → delete cached attachments → sign out of Supabase with local scope [U: exact call].
- **Session expiry:** keep the database and outbox. After re-authentication, if the user ID matches, resume. If it differs, run the sign-out wipe for the previous user first.
- **Migrations:** forward-only Drizzle migrations bundled in the app [U: `useMigrations`, S3]. Each migration runs in a transaction. The outbox and cursor tables are never dropped. If the local schema version is newer than the app build, the app blocks use and asks for an update.
- **Android backup:** database and attachment-cache directories are excluded from auto-backup [U: manifest rule, S1].

### 4.9 Invitations and deep links

**Link and QR invitations.** A random 256-bit token. The server stores only SHA-256(token). The token travels in the URL fragment: `https://<owner>.github.io/join/#<token>`. Browsers do not send a fragment to the web server, so hosting logs do not record it [design; verify in S5]. App Links use `android:autoVerify="true"` on `/join/*`, and `assetlinks.json` is served under `/.well-known/`. GitHub Pages needs a `.nojekyll` file for dot-folders to be served [U, S5]. The custom scheme `splitify://join#<token>` is a fallback only. Another app can claim a custom scheme on Android, so the scheme path never auto-accepts.

**Preview.** `preview_invitation(token)` is rate-limited. It returns the group name and member count. Accepting needs an explicit tap.

**In-app invitation by email.** The owner or admin enters an email address. The server stores `hash(normalised email, per-deployment salt)` in `group_invitations.email_hash`. Nothing is emailed. The invitee sees the invitation under "Invitations" only when signed in with a Google account whose verified email hashes to the same value. The owner's response is identical whether or not an account exists (E-INV-11).

**Invitation fields:** `group_id`; exactly one of `token_hash` or `email_hash`; `created_by`; `expires_at` (default 7 days, maximum 14); `max_uses` (link default 5; email invitation 1); `uses`; `revoked_at`.

**Redemption (`redeem_invitation`):** lock the invitation row; reject if revoked, expired or exhausted; increment `uses`; create a membership with status `pending_approval` if the group requires approval (default off, Q-3), otherwise `active`. Redeeming again as the same person is idempotent. Rejoining after removal needs a new invitation or approval, and that is audited.

**Rate limits:** creating invitations, 20 per person per day. Preview and redeem, 10 attempts per person per hour. Counters live in `rate_limits`. Per-IP limits are not available inside RPCs [U].

### 4.10 Attachments

1. **Capture.** Resize so the long edge is at most 2048 px. Compress to JPEG, PNG or WebP, to at most 1 MB (quality loop). Strip GPS and other location metadata. Compute SHA-256.
2. **Intent.** `create_attachment_intent` checks active membership and quotas (6), inserts a `pending` row, and returns the path `{group_id}/{attachment_id}` with a signed upload URL (TTL 5 minutes [D?]).
3. **Upload.** The client PUTs to the private bucket. Retries reuse the same attachment ID; a repeated PUT overwrites the same object, so retries cannot create duplicates.
4. **Finalise.** The `finalize_attachment` Edge Function downloads the object with the service role and checks: size ≤ 5,242,880 bytes; magic bytes match the declared MIME type (JPEG `FF D8 FF`, PNG `89 50 4E 47 0D 0A 1A 0A`, WebP `RIFF????WEBP`); SHA-256 matches. On success it sets `uploaded`. On failure it sets `failed` with a reason and removes the object.
5. **Download.** `issue_attachment_url` re-checks active membership and returns a signed URL with a 60-second TTL [V: `expiresIn` is in seconds]. The app downloads at once into the private cache. URLs are never stored.
6. **Quotas** [D?]: 5 attachments per expense or settlement; 1 MB client target and 5 MB server ceiling per file; 50 MB per user; 100 MB per group; soft alert at 800 MB project-wide; uploads stop at 950 MB of the 1 GB Free allowance.
7. **States.** Pending → Uploading (progress shown) → Uploaded, or Failed (retry). The record shows "Receipt not uploaded" until the upload succeeds. The app never shows a false success (E-ATT-06).
8. **Deletion.** `delete_attachment` (uploader, or owner or admin) tombstones the row with a reason and triggers the object removal Edge Function. If removal fails, the object is marked `delete_pending` and retried when an owner or admin next opens the group.
9. **Evidence.** A payment screenshot is labelled "User-supplied evidence. Not verified payment." (4.6 v1.2; E-ATT-07).
10. **No thumbnails in Release 1.** Image transformations are not on the Free plan [V]. Lists show an icon; the image loads on open and is then cached.

### 4.11 Navigation and screen states

- **Tabs:** Home, Groups, Add (bottom sheet), Activity, Profile. The People view opens from Home (tapping a person) and from a group's Balances. It is not a sixth tab.
- **Home "Needs attention":** invitations; join approvals awaiting an owner or admin; rejected or failed queue items; variable bills waiting for an amount; failed uploads; personal-debt notices.
- **Every data screen implements:** loading (skeleton); empty (with the next action); error (with retry); offline (cached, with "Last synced"); pending (per-row badge); success (confirmation); stale (banner when the last successful sync is older than 24 hours [D?]). Destructive actions show a confirmation that states the consequence.

---

### 4.12 Form field rules

Each field is validated at input (inline) and again in the use case and the RPC. Amounts use the parser in 5.1.

| Form | Field | Required | Default | Rule and message |
|---|---|---|---|---|
| Expense | Amount | yes | empty; keypad opens | 1 paisa to ₹10,00,00,000 (10 crore). "Enter an amount from ₹0.01 to ₹10 crore." |
| Expense | Description | yes | empty | 1 to 200 characters. |
| Expense | Category | yes | Other | Fixed list (v1.2 4.8). |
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
| Group settings | Approval for joins | yes | off | Owner or admin may change it (Q-3). |
| Invitation | Expiry, uses | yes | 7 days; 5 uses | Expiry 1 to 14 days; uses 1 to 50. |
| Invitation | Email | for in-app invitations | empty | Valid format. The response is the same whether or not an account exists (E-INV-11). |
| Profile | Name | yes | from Google | 1 to 60 characters. |

Duplicate taps: the submit control is disabled after the first tap, and the request carries the same op_id (S-01).

### 4.13 Flow states

Every flow has an empty state, an error state, and an offline behaviour. Where a flow cannot work offline it says so before the user starts.

| Flow | Empty | Error | Offline |
|---|---|---|---|
| Sign-in | not applicable | cancelled; Play services missing; nonce mismatch (S-20, S-21) | cannot sign in; message says so |
| Home | "No groups or debts yet." with Create group | retry | cached totals with "Last synced" |
| Groups list | Create or join a group | retry | cached |
| Group balances | "All settled in this group." | retry | cached |
| Add expense | form | inline validation; `OVER_CAP` | queued, shown as "Waiting to sync" |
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
| Export | not applicable | file error with retry | allowed from the last sync, marked as such |
| Attachment | "No receipts." | `QUOTA_EXCEEDED`; Failed with retry | queued; uploads resume |
| Sign-out | not applicable | unsent count shown | blocked until discarded (4.8) |
| Account deletion | not applicable | `ACCOUNT_DELETE_BLOCKED` with reasons (C5) | disabled |

Notifications: v1 has no push. Invitations, join approvals, payments, edits and removals appear under "Needs attention" and in Activity the next time the app opens or syncs (L8-F06).

---

## 5. Accounting engine (normative)

The engine is pure TypeScript in `src/domain/accounting`. The server re-computes every allocation and attribution in SQL (6.5). Both implementations must pass the golden vectors in 5.12 and a 10,000-case randomised differential test (S6).

### 5.1 Money

- Amounts are integer paise (1 INR = 100 paise). Currency is always `INR` (CHECK constraint). `MAX_PAISE = 10_000_000_000` (₹10 crore) per record [D?].
- **Parsing** `parseInrToPaise(text)`:
  1. Remove spaces and the ₹ sign. Reject empty input, a leading minus or plus, exponents, and more than two decimal digits.
  2. Accept plain digits (`1500`, `1500.5`, `1500.50`) or Indian grouping (`1,50,000.50`). Commas must sit exactly where Indian grouping puts them (last three digits, then groups of two). Any other comma placement is rejected.
  3. Convert with integer string arithmetic: whole part × 100 + fractional part padded to two digits.
  4. Reject zero and values above `MAX_PAISE`.
- **Display:** a hand-written formatter (no Intl dependency) that groups the integer part the Indian way (lakh, crore) and always shows two decimals. This avoids the Hermes Intl support question [U]. See GV-15.
- **Arithmetic bound:** with amounts ≤ 10^10 and integer weights with total ≤ 10^4, every intermediate product is ≤ 10^14, below 2^53 (about 9.0 × 10^15). JavaScript numbers are therefore exact. Any change to these bounds MUST re-check this inequality. Database columns are `bigint`.
- **Transport:** amounts travel as JSON integers, which are exact below 2^53.

### 5.2 Time

- Dates and month boundaries use India Standard Time (UTC+05:30, no daylight saving). The client applies the fixed offset. The server uses `Asia/Kolkata`.
- `occurred_on` is a date the user chooses. It may be from 366 days in the past to one day in the future. `created_at` is set by the server with `now()`. The device clock is never trusted for ordering (S-06).
- Month attribution uses `occurred_on`.

### 5.3 Split methods

**Participants** are a non-empty set of accounts. A new record may only include active members. A revision may carry forward a former member who was already on the original record, but may not add one (S-24). Ordering key: the participant's `person_id` as lowercase canonical UUID text, ascending.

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
- A payer need not participate, and a participant need not pay (spec 3.3).

### 5.4 Payers and nets

- Payers are distinct accounts. Each `paid_i > 0`. Payers sum to the total exactly. The default is one payer for the full amount. Multiple payers are entered as exact amounts, or split equally with `alloc`.
- For each record: `net_i = paid_i − share_i`. Σ net = 0 (INV-03, INV-04, INV-09).

### 5.5 Pairwise attribution: "direct" (corrected from review A)

**Requirement:** "you owe the people who paid for your share" (decision 7).

The earlier draft paired debtors with creditors in key order, so one payer absorbed a debtor's whole share before the next payer was touched. That is deterministic but does not match "direct", so it is replaced by the rule below.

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

The attribution is computed once at commit and stored in `expense_transfers`, which is immutable. The client recomputes it for previews, and the two must match (GV-08, GV-09).

**Pair balance.** `owes(a, b)` is the signed amount a owes b in one group. Positive means a owes b. Antisymmetry: `owes(b, a) = −owes(a, b)`.

```
for each expense transfer d → c of amount t, in a row with sign s:  owes(d, c) += s × t
for each settlement from x to y of amount t, in a row with sign s:  owes(x, y) −= s × t
```

**Position** of person i, where positive means owed to i: `position(i) = −Σ_b owes(i, b)`. Σ_i position(i) = 0 (INV-11).

### 5.6 Settlements

- **Record fields:** payer and payee (two distinct accounts), `amount_minor > 0`, method (cash, UPI, bank transfer, other), optional reference (≤ 100 characters), optional note (≤ 500 characters). Status is always `recorded`. No "verified" state exists (spec 4.6; decision 6).
- **Scope:** group or personal. A group settlement affects the group's `owes`. A personal settlement (repayment) reduces one personal debt.
- **Recording** happens inside the group lock (or the two person-row locks for personal scope). It is rejected unless `amount ≤ max(0, owes_scope(payer, payee))`, with error `OVER_SETTLEMENT` showing the amount owed (INV-13, INV-16). Either party of the pair may record.
- **Direct view:** for each person, the amount owed in either direction, from `owes`.
- **Simplify (per group, default off):** uses positions only. The largest creditor is matched with the largest debtor, ties by ascending key, repeatedly. Suggestions are never written to the ledger (INV-12).
- **Circular case (spec 11.2.2):** A owes B 100, B owes C 100, C owes A 100. All positions are zero, so simplified suggestions are empty. The direct view still shows the three debts.
- **Reversal:** a `reversal` row with sign −1 and `reverses_id` unique. Allowed for the recorder, the counterparty, or a group owner or admin (group scope). A reason of at least three characters is required. Reversing restores the prior balance exactly (GV-10). A reversal cannot itself be reversed: record a new settlement instead.
- **Former members.** A group settlement may name a former member as payer or payee, so that a residual can be cleared. The active party records it. The former member cannot see or reverse it (A9 requires active membership for group-scope actions). A new expense never adds a former member (S-24).

### 5.7 Personal debts

- **Fields:** lender, borrower, `principal_minor > 0`, `kind` ∈ {`loan`, `on_behalf`}, description, category (shown for `on_behalf` only; default Other), `occurred_on`, `created_by` (one of the two parties). In every case the borrower owes the lender the principal. The four phrasings map as follows (L8-F02):

  | Phrase in the app | Lender | Borrower | `kind` | Counts as the user's spending |
  |---|---|---|---|---|
  | I lent money | me | them | `loan` | no |
  | I borrowed money | them | me | `loan` | no |
  | I paid on someone's behalf | me | them | `on_behalf` | no (it is their consumption) |
  | Someone paid on my behalf | them | me | `on_behalf` | yes: full amount, in the chosen category, dated `occurred_on` |
- **Creation precondition:** the two accounts share at least one group with status `active` at that moment (decision 5).
- **Visibility:** both parties, immediately (decision 4). Visibility persists after the shared group ends.
- **Repayments** are settlements with scope `personal`. Either party may record one. The amount must not exceed the outstanding balance (`OVER_SETTLEMENT`; no overpayment in v1). A repayment from the borrower reduces `owes(borrower, lender)`.
- **Reversal:** the recorder or the counterparty, with a reason. A debt may be cancelled by its creator only while it has no repayments. Otherwise its repayments must be reversed first.
- Personal debts never create expense rows and never enter group positions (INV-17). The People view shows group and personal amounts separately, then a labelled combined figure: "Net across group and personal records" (INV-18).

### 5.8 Revisions, reversals and refunds: append-only ledger

- **Ledger tables:** `expenses`, `expense_payers`, `expense_shares`, `expense_transfers`, `settlements`, `personal_debts`. These are insert-only. No UPDATE, no DELETE, and no grant for either.
- **`entry_kind`** ∈ {`expense`, `revision`, `reversal`, `refund`} with `sign` = +1 for expense and revision, −1 for reversal and refund. `reverses_id` (reversal) and `revises_id` (revision) are unique. `refund_of_id` links a refund to its head.
- **Effective amount** of any row = sign × amount. The balance of a record is the sum over all its rows (INV-14, INV-15).
- **Revision** (one transaction, two rows): a reversal of the current head, which copies its payers and shares with sign −1; then a new revision with sign +1 and the new inputs. The client passes `expected_head_id`. If the head has moved, the request fails with `VERSION_CONFLICT` and nothing is written (E-SYNC-02, S-02).
- **Full reversal:** one reversal row copying the head's payers and shares with sign −1. A reason is required.
- **Reversal of a reversal** is forbidden (`REVERSAL_IS_FINAL`). To restore a record, the user duplicates it into a new draft.
- **Refund** R of head E (`R ≤ E.total − refunds already recorded`, else `OVER_REFUND`):
  - payer allocation `alloc(R, paid_E)`, share allocation `alloc(R, share_E)`;
  - one refund row with sign −1, total R, those payers and shares;
  - attribution computed from the refund row's own nets (GV-11).
  - Σ net change = 0.
- **Duplicate:** creates a local draft with a new op_id and copied inputs. It has no ledger row and no balance effect until finalised (INV-25).
- **Edit after settlement:** allowed for the record's author (OD-12, confirmed by the owner). The revision creates a delta. Existing settlements are unchanged. The UI marks each affected settlement "Expense changed after this payment", with the current amounts shown (spec 11.1.10).

### 5.9 Recurring bills

- **Template fields:** group; mode `fixed` or `variable`; `amount_minor` (fixed) or `expected_minor` (variable, a hint only); split method and inputs; participants; `day_of_month` 1–31; `starts_on`; optional `ends_on`; state `active`, `paused` or `ended`; `version`.
- **Due date** for day d in month m: min(d, last day of m). Day 31 in February becomes 28 or 29 February (GV-13). Dates are IST.
- **Occurrence key:** `UNIQUE(template_id, due_date)`. Generation uses `INSERT ... ON CONFLICT DO NOTHING`, so the first insert wins and repeats do nothing (INV-19, GV-14).
- **When generation runs:** lazily, when a member opens the group or syncs, through `generate_due_occurrences(group_id)`. That RPC is idempotent and locks the group. Free-plan scheduling is not required [U whether pg_cron exists; not needed].
- **Fixed mode:** generation creates a finalised expense in the same transaction, with the template's amount and split. The occurrence is `posted`.
- **Variable mode:** generation creates a `pending_amount` occurrence. Nothing posts and no balance changes until an active member confirms the amount (`confirm_occurrence`), which creates the expense and marks the occurrence `posted`. Unconfirmed occurrences stay in "Needs attention" and never auto-post (S-17).
- **Skip:** the occurrence becomes `skipped` with a reason. No expense.
- **Pause:** no occurrences are generated while paused. Paused months are not backfilled on resume [OD-07, default].
- **End:** no occurrences after `ends_on`, or after a manual end.
- **Participant change:** if a participant is no longer active when an occurrence would be generated, the occurrence becomes `needs_review`. Nothing posts. An owner or admin must edit the template. Splits never change silently.
- **Template edits** affect future occurrences only (E-REC-03). Posted expenses are unaffected because they are ledger rows.

### 5.10 Analytics and summaries

- **Spending** for a person in a period = Σ sign × share over expense-type rows in the period. Refunds reduce it.
- **Paid by a person** = Σ sign × paid.
- **Group total** for a period = Σ sign × total over expense-type rows.
- **Not spending:** loans, repayments, settlements, and `on_behalf` debts where the user is the lender.
- **Spending:** an `on_behalf` debt where the user is the borrower (someone paid for them) counts as the user's spending on the debt date. Cancelling that debt removes it again. Repaying it never counts again (no double counting).
- **Lent and borrowed:** principal of personal debts by direction. Outstanding = principal − net repayments.
- Period comparisons use the same definitions. Only `synced` rows are included. Pending rows are shown as a separate note.

### 5.11 Invariants

Each invariant has at least one automated test (10.3). Enforcement column: where the rule is enforced.

| ID | Invariant | Enforced by |
|---|---|---|
| INV-01 | Every amount is an integer in [1, MAX_PAISE]. | Domain validation; CHECK constraints. |
| INV-02 | Currency is INR. | CHECK. |
| INV-03 | For every expense-type row, Σ payers = total. | Deferred constraint trigger. |
| INV-04 | For every expense-type row, Σ shares = total. | Deferred constraint trigger. |
| INV-05 | Shares ≥ 0; payer amounts > 0; total > 0. | CHECK; validation. |
| INV-06 | Each share is the floor or ceiling of its exact quota; ties by ascending key. | Property test. |
| INV-07 | Basis points sum to exactly 10,000. | Validation. |
| INV-08 | Share weights are positive integers with sum ≤ 10,000. | Validation. |
| INV-09 | For each expense-type row, Σ net = 0. | Deferred trigger; property test. |
| INV-10 | For each row, each creditor receives exactly its net and each debtor pays exactly its debt. | Deferred trigger on `expense_transfers`; property test. |
| INV-11 | Σ position = 0 for every group. | Property test. |
| INV-12 | Simplify output changes no row. | Snapshot integration test. |
| INV-13 | No settlement exceeds the owed amount, checked inside the locked transaction. | RPC; concurrency test (T-SET-01). |
| INV-14 | Ledger rows are never updated or deleted. `reverses_id` and `revises_id` are unique. A reversal is never reversed. | No grants; triggers; unique indexes. |
| INV-15 | Every balance equals a full replay of all rows. | Rebuild test. |
| INV-16 | Σ personal repayments (net of reversals) ≤ principal. | RPC; concurrency test. |
| INV-17 | Personal debts create no expense row and no group balance. | Schema; integration test. |
| INV-18 | Combined figure = group owes + personal owes, shown with both parts. | Domain test. |
| INV-19 | `UNIQUE(template_id, due_date)`; generation is idempotent. | Unique index. |
| INV-20 | An archived group accepts no writes; no delete path exists. | RPC guards; policy lint. |
| INV-21 | Self-leave requires zero owes and zero waiting items for the leaver in that group. | RPC. |
| INV-22 | A final statement is immutable and visible only to its subject. | Insert-only table; RLS. |
| INV-23 | A refund is ≤ the remaining refundable amount; both allocations sum to R. | RPC; property test. |
| INV-24 | A revision's net effect equals its new version alone. | Integration test. |
| INV-25 | Duplicate creates a draft only, with zero balance effect until finalised. | Integration test. |
| INV-26 | A replayed op_id with the same payload returns the stored result; with a different payload it returns `IDEMPOTENCY_CONFLICT`. | RPC; test. |
| INV-27 | Every person referenced by a record is an account, or a former member whose account was deleted (tombstone). | Foreign keys; trigger. |
| INV-28 | Exactly one active owner per group that is not archived. | Partial unique index; deferred trigger. |

### 5.12 Golden vectors

These vectors must pass in TypeScript and in SQL. Ordering keys are the lowercase UUID strings; examples use short names (A < B < C < P1 < P2) for readability.

**Allocation**

- **GV-01:** 10,000 paise among A, B, C (equal) → A 3,334; B 3,333; C 3,333.
- **GV-02:** 2 paise among A, B, C → A 1; B 1; C 0.
- **GV-03:** 1,000 paise, shares 1 : 2 : 3 → 167; 333; 500.
- **GV-04:** 1,000 paise, percentages 33.33 / 33.33 / 33.34 (basis points 3,333 / 3,333 / 3,334) → 333; 333; 334.
- **GV-05:** 1,000 paise, custom with adjustment +200 for A and equal split of the rest → A 467; B 267; C 266.
- **GV-06:** 1 paisa among seven participants → the first key gets 1; the others get 0.
- **GV-07:** an exact split short by one paisa → rejected with `VALIDATION`.

**Attribution (direct)**

- **GV-08 (spec 5.2):** nets A +50,000; B −10,000; C −40,000. Result: B → A 10,000; C → A 40,000.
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

## 6. Data model and database enforcement

### 6.1 Principles

- PostgreSQL is authoritative. Money is `bigint` paise. Timestamps are `timestamptz` set by the server.
- Identifiers are UUIDs. Device-generated UUIDs are used only as `op_id`s and as IDs of creates made from the device.
- Ledger tables are insert-only. Mutable tables are listed in 4.4 item 4.
- Every table in the `public` schema has RLS enabled. Helper functions live in a non-exposed `private` schema.

### 6.2 Tables

| Table | Purpose and key constraints |
|---|---|
| `people` | One row per account identity. `id` uuid; `user_id` unique, null after account deletion; `display_name` 1–60 characters; `status` active or former; `created_at`. |
| `profiles` | Personal data of an account. `user_id` primary key, cascades from `auth.users`; name; timestamps. Deleted on account deletion. |
| `app_secrets` | Private. Salt for email hashes. Readable only by definer functions. |
| `groups` | `name` 1–80; `description` ≤ 500; `currency_code` = INR; `require_approval` default false; `status` active or archived; `archived_at`; `created_by`; `change_seq`; `version`. |
| `group_members` | `(group_id, person_id)` unique; `role` owner, admin or member; `status` active, pending_approval, left or removed; `joined_at`, `left_at`, `removed_at`, `removed_by`, `reason`; `version`; `change_seq`. Partial unique index on `group_id` where role = owner and status = active (INV-28). |
| `group_invitations` | Section 4.9 fields. Check: exactly one of `token_hash` or `email_hash` is set. |
| `categories` | Global fixed list (spec 4.8). |
| `tags` | `(group_id, name)` unique; names lowercase, ≤ 30 characters; at most 30 per group. |
| `expenses` | `id`; `group_id`; `entry_kind`; `sign`; `total_minor` in [1, MAX]; `description` 1–200; `category_code`; `occurred_on`; `split_method`; `split_input` jsonb (for the edit screen only); `reverses_id` unique; `revises_id` unique; `refund_of_id`; `recurring_occurrence_id` unique; `created_by`; `op_id`, unique with `created_by`; `created_at`; `change_seq`. |
| `expense_payers` | `(expense_id, person_id)` primary key; `amount_minor > 0`; `change_seq`. |
| `expense_shares` | `(expense_id, person_id)` primary key; `amount_minor ≥ 0`; `change_seq`. |
| `expense_transfers` | `(expense_id, debtor_id, creditor_id)` primary key; `amount_minor > 0`; `change_seq`. |
| `expense_tags` | `(expense_id, tag_id)`. |
| `settlements` | Group or personal scope; `payer_id` ≠ `payee_id`; `amount_minor > 0`; `method`; `reference`; `note`; `entry_kind` recorded or reversal; `sign`; `reverses_id` unique; `reason` (required and ≥ 3 characters for reversal); `created_by`; `op_id`; `change_seq`. |
| `personal_debts` | `lender_id` ≠ `borrower_id`; `principal_minor > 0`; `label`; `description`; `category_code`; `occurred_on`; `entry_kind` debt or reversal; `reverses_id` unique; `reason`; `created_by` ∈ {lender, borrower}; `op_id`. |
| `comments` | `target_type` expense or settlement; `target_id`; `group_id`; `author_id`; `body` 1–1,000; `created_at`; `deleted_at` (the only mutable column, a tombstone); `change_seq`. |
| `attachments` | `group_id`; `target_type`; `target_id`; `storage_path` unique; `mime` in {jpeg, png, webp}; `size_bytes` in [1, 5,242,880]; `sha256` (32 bytes); `uploaded_by`; `status` pending, uploading, uploaded, failed, delete_pending or deleted; `failure_reason`; `deleted_at`, `deleted_by`, `delete_reason`; `change_seq`. |
| `recurring_templates` | As 5.9. `state` active, paused or ended; `version`; `change_seq`. |
| `recurring_template_participants` | `(template_id, person_id)`. |
| `recurring_occurrences` | `UNIQUE(template_id, due_date)`; `state` pending_amount, posted, skipped or needs_review; `expense_id` unique; `reason`. |
| `final_statements` | Insert-only snapshot written when a member leaves or is removed: group, person, generated_at, body (JSON with positions and per-counterparty owes at that sequence). |
| `audit_events` | Insert-only. `id` bigserial; `group_id` nullable; `actor_person_id`; `action`; `entity_type`; `entity_id`; `reason`; `payload` (IDs, versions, role names; no free text from other fields); `created_at`. |
| `idempotency_keys` | `(actor_person_id, op_id)` primary key; `request_hash` bytea; `result` jsonb; `created_at`. Pruned after 30 days. |
| `rate_limits` | `(person_id, bucket)` primary key; `window_start`; `count`. |
| `app_config` | `min_supported_version`, `schema_version`, feature flags. |

### 6.3 Constraints and triggers

- **Deferred balance triggers** (per expense-type row, at commit): Σ payers = total (INV-03); Σ shares = total (INV-04); Σ net = 0 (INV-09); attribution sums match each person's net (INV-10).
- **Row-level triggers:** every referenced person has a membership row in that group (any status). Participants of a new record are active members (S-24). A `reversal` or `revision` row references a head of the same group. A reversal cannot reference a reversal. Settlement payer and payee belong to the group (group scope) or are the two parties of the debt (personal scope).
- **Insert-only triggers** on all ledger and audit tables: raise on UPDATE or DELETE. Comments allow only the `deleted_at` update.
- **Group change sequence:** a trigger on each synced table stamps `change_seq` from the locked group's counter. A missing lock raises an error.

### 6.4 Row Level Security

Helpers in `private` (STABLE, SECURITY DEFINER, `search_path = ''`, executable by `authenticated` only where policies need them):

- `private.my_person_id()`: the `people` row for `auth.uid()`.
- `private.member_status(group_id)`, `private.member_role(group_id)`: for the caller.
- Policies use `auth.uid()` and these helpers only. No policy reads `user_metadata` (T-RLS-09).

| Table | Read (SELECT) | Write |
|---|---|---|
| `profiles` | own row | none directly (RPC for name change) |
| `people` | own row, or any person who shares an active group with the caller | none |
| `groups` | active member | none directly (RPCs) |
| `group_members` | active member of the group | none directly |
| `group_invitations` | owner or admin of the group | none directly |
| `expenses` and child tables | active member of the group | none directly |
| `settlements` (group scope) | active member of the group | none directly |
| `settlements` and `personal_debts` (personal scope) | the two parties | none directly |
| `comments` | active member | none directly |
| `attachments` | active member | none directly (RPCs and Edge Functions) |
| `recurring_*` | active member | none directly |
| `final_statements` | the subject only | none |
| `audit_events` | owner or admin of the group; each person for their own actions | none |
| `idempotency_keys`, `rate_limits`, `app_secrets`, `app_config` (sensitive) | none | none |
| `categories` | authenticated | none |
| `tags` | active member | via RPC |

Rules:

- Former members (left or removed) match no group policy after their status changes. Their historical rows are not visible (OD-15, resolved by spec 4.2 acceptance 6).
- Every write policy that exists MUST have a WITH CHECK clause equal to its USING clause.
- Storage bucket `receipts` is private. No direct client SELECT or INSERT. Downloads go through `issue_attachment_url`; uploads through signed URLs from `create_attachment_intent`.

### 6.5 RPC catalogue

All RPCs: SECURITY DEFINER; `SET search_path = ''`; schema-qualified relations; `REVOKE EXECUTE FROM PUBLIC, anon`; `GRANT EXECUTE TO authenticated`. Each RPC resolves `auth.uid()` to a `people` row, checks membership and role from the policy table (7.2), takes the locks in 6.6, enforces the invariants, writes audit events, and returns a typed result.

| RPC | Actor | Lock and concurrency control | Idempotent (op_id) |
|---|---|---|---|
| `create_group(name, description)` | authenticated | none | yes |
| `update_group_settings(group_id, expected_version, patch, reason)` | owner or admin | group lock; version check | yes |
| `archive_group(group_id, reason)` / `unarchive_group` | owner | group lock | yes |
| `create_invitation(group_id, kind, max_uses, expires_at, email)` | owner or admin | none | yes |
| `revoke_invitation(invitation_id)` | creator, owner or admin | row lock | yes |
| `preview_invitation(token)` | authenticated | none; rate-limited | no |
| `redeem_invitation(token)` | authenticated | invitation row lock | yes |
| `list_my_invitations()` | authenticated | none | no |
| `decide_join(group_id, person_id, approve, reason)` | owner or admin | group lock | yes |
| `change_member_role(group_id, person_id, new_role, expected_version, reason)` | owner (admin and member roles) | group lock; version check | yes |
| `remove_member(group_id, person_id, reason, expected_version)` | owner (any non-owner); admin (member role only) | group lock; version check | yes |
| `leave_group(group_id)` | member or admin with zero owes and no waiting items | group lock | yes |
| `transfer_ownership(group_id, to_person_id, reason, typed_confirmation)` | owner | group lock; demote before promote | yes |
| `create_expense(group_id, payload)` | active member | group lock | yes |
| `revise_expense(expense_id, expected_head_id, payload, reason)` | author; owner; admin for member-authored records | group lock; head check | yes |
| `reverse_expense(expense_id, reason)` | author; owner; admin for member-authored records | group lock; head check | yes |
| `refund_expense(expense_id, amount, reason)` | as reverse | group lock | yes |
| `record_settlement(scope, group_id, personal_debt_id, payee_id, amount, method, reference, note)` | either party of the pair | group lock, or both person rows in ascending key order | yes |
| `reverse_settlement(settlement_id, reason)` | recorder; counterparty; group owner or admin | the parent's lock | yes |
| `create_personal_debt(counterparty_id, direction, amount, description, category, occurred_on)` | either party | both person rows in ascending key order | yes |
| `reverse_personal_debt(debt_id, reason)` | creator (no repayments); otherwise reverse repayments first | both person rows | yes |
| `upsert_recurring_template(...)` | owner or admin | group lock; version check | yes |
| `set_recurrence_state(template_id, state, expected_version, reason)` | owner or admin | group lock | yes |
| `generate_due_occurrences(group_id)` | active member | group lock; unique key | internal (key: template and due date) |
| `confirm_occurrence(occurrence_id, payload)` | active member | row lock | yes |
| `skip_occurrence(occurrence_id, reason)` | owner or admin | row lock | yes |
| `create_comment(target, body)` | active member | group lock | yes |
| `create_attachment_intent(target, mime, size, sha256)` | active member | group lock; quota check | yes |
| `finalize_attachment(attachment_id)` (Edge Function) | uploader | row lock | yes |
| `issue_attachment_url(attachment_id)` | active member | none | no |
| `delete_attachment(attachment_id, reason)` | uploader; owner or admin | row lock | yes |
| `request_account_deletion(confirmation)` (Edge Function) | self | none | yes |
| `export_data(scope)` (Edge Function) | self; group members for group scope | none | no |
| `app_health()` | anyone | none | no |

### 6.6 Concurrency and lock order

- **Lock order:** group row → caller's membership row → person rows in ascending UUID order → target rows. Deadlock-free by construction.
- **Group lock:** `SELECT ... FROM groups WHERE id = $1 FOR UPDATE`, held to commit. It serialises writes within a group and gives the change sequence (4.4).
- **Optimistic checks:** `expected_head_id` for revisions and reversals; `expected_version` for settings, roles and recurring templates. A mismatch returns `VERSION_CONFLICT` and writes nothing.
- **Races that must be safe (each has a test):** two settlements of the full amount (T-SET-01); two repayments whose sum exceeds the balance (T-REP-01); two concurrent redemptions of a single-use invitation (T-INV-02); two transfers of ownership (T-OWN-01); two revisions of one head (T-REV-01); removal during a queued write (T-SYNC-03).
- **Statement timeout:** 8 seconds [D?].

### 6.7 Idempotency

- The key is `(actor_person_id, op_id)`. `request_hash` = SHA-256 of the canonical JSON of the payload (sorted keys, no whitespace).
- Same key and same hash: return the stored `result` (E-SYNC-05, E-DEBT-08).
- Same key and different hash: `IDEMPOTENCY_CONFLICT`, nothing written (E-SYNC-06).
- Retention 30 days; pruned lazily.

### 6.8 Audit events

Each event has actor, target, timestamp, reason where required, and version numbers. Events: `GROUP_CREATED`, `GROUP_SETTINGS_CHANGED`, `GROUP_ARCHIVED`, `GROUP_UNARCHIVED`, `INVITE_CREATED`, `INVITE_REVOKED`, `INVITE_REDEEMED`, `INVITE_EXHAUSTED`, `JOIN_APPROVED`, `JOIN_REJECTED`, `MEMBER_ROLE_CHANGED`, `MEMBER_REMOVED` (reason required), `MEMBER_LEFT`, `OWNERSHIP_TRANSFERRED` (both IDs), `EXPENSE_CREATED`, `EXPENSE_REVISED` (reason required), `EXPENSE_REVERSED` (reason required), `EXPENSE_REFUNDED`, `SETTLEMENT_RECORDED`, `SETTLEMENT_REVERSED`, `DEBT_CREATED`, `REPAYMENT_RECORDED`, `DEBT_REVERSED`, `OCCURRENCE_POSTED`, `OCCURRENCE_SKIPPED`, `ATTACHMENT_UPLOADED`, `ATTACHMENT_DELETED`, `FINAL_STATEMENT_ISSUED`, `ACCOUNT_DELETED`, `DATA_EXPORTED`.

---

---

## 7. Roles, permissions and lifecycle

### 7.1 State machines

| Object | States and transitions |
|---|---|
| Membership (`group_members.status`) | `pending_approval` → `active` (approved) or `removed` (rejected). `active` → `left` (self-leave, 7.4), `removed` (owner or admin, with reason). `left` or `removed` → `active` or `pending_approval` only through a new invitation or join (same person row; audited). Only `active` grants access. |
| Invitation | `open` → `exhausted` (uses reached max) → end; `open` → `revoked` (by creator, owner or admin); `open` → `expired` (time). A single-use invitation ends at `exhausted`. |
| Ownership | Exactly one active owner. Transfer: owner → admin, target admin or member → owner, in one transaction (7.4). |
| Group | `active` ⇄ `archived` (owner only). No delete state. |
| Account | `active` → `deleted` (irreversible; profile removed; person row marked former). |
| Expense (ledger) | Head → `revised` (new head row) or `reversed` (reversal row). Refund rows stack until refunds reach the total. A reversed head is terminal. |
| Settlement | `recorded` → `reversed` (terminal). |
| Personal debt | `open` → settled (derived when outstanding = 0). `open` → cancelled (debt reversal, only with no repayments). |
| Recurring template | `active` ⇄ `paused` → `ended` (terminal). |
| Occurrence | Fixed: `posted` or `skipped`. Variable: `pending_amount` → `posted` or `skipped`. Any: `needs_review` → edit → `posted` or `skipped`. |
| Attachment | `pending` → `uploading` → `uploaded` or `failed` (retry → `pending`). `uploaded` → `delete_pending` → `deleted` (terminal). |
| Queue operation | Section 4.6. |
| Session | `signed_out` → `authenticated` → `expired` (re-authenticate) or `signed_out` (sign-out with wipe). |

### 7.2 Permission matrix

Columns: **O** owner, **A** admin, **M** member, **P** pending approval, **F** former (left or removed), **N** signed-in non-member, **S** signed out. **Y** allowed, **N** denied, **Cx** conditional (footnotes). Every cell is enforced by RLS or by an RPC check, and is generated from one TypeScript table in `src/domain/policies/` (the app reads the same table only to hide controls). Changes from the matrix in v1.2 are marked in Annex C.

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
- **C2.** Admins may act only on records authored by members (role member). They may not act on records authored by the owner or by another admin. This narrows the v1.2 row "Edit or moderate another member's transaction" for admins. **OD-11, owner to confirm.**
- **C4.** The person is active, has zero owes in the group, and has no waiting items in the group. The owner must transfer ownership first (A20). If the owner is the only active member, the owner must archive the group instead.
- **C5.** The account owns no non-archived group with other active members, has zero owes in every group and personal debt, and has no waiting items. Otherwise deletion is refused with `ACCOUNT_DELETE_BLOCKED`, listing the reasons.
- **C6.** The person is the payer or the payee of that settlement. Group-scope settlements require active membership. A former member keeps the right to reverse a personal-scope settlement they are party to.
- **C7.** Holds a valid invitation or join path. Rate limits apply (4.9). Approval follows the group setting.

**Archived groups.** Only A2, A13, A21, A23, A24, A26 and A27 remain allowed. Settlements are paused; members settle outside the app and the balance stays visible. The owner may unarchive to record settlements (OD-09).

### 7.3 Role and membership invariants

- **I-1.** Exactly one active owner per group that is not archived (INV-28).
- **I-2.** Nobody changes their own role or status (no self-promotion, no self-demotion).
- **I-3.** A removal (A16, A17) requires the target's role to be below the actor's role. Admins may remove only members. Owners may remove admins and members.
- **I-4.** An owner cannot be removed, demoted or leave while still owner. Ownership moves first (A20).
- **I-5.** Every membership or role change writes an audit event in the same transaction and increments `version`.
- **I-6.** An invitation confers only the `member` role. A role change is a separate audited action (A18).

### 7.4 Ownership, leave, removal, archive

- **Ownership transfer (A20).** The owner types the group name to confirm and may give a reason. The target must be active. In one transaction under the group lock: the old owner becomes admin; the target becomes owner; both `version`s increase; one audit event records both IDs. If two transfers race, one succeeds and the other gets `VERSION_CONFLICT` (T-OWN-01).
- **Owner leaving.** Blocked with `OWNER_MUST_TRANSFER`. If the owner is the only active member, the owner must archive the group.
- **Self-leave (C4).** Allowed only at zero owes and with no waiting items for the leaver in that group (decision 9; INV-21). The membership becomes `left`. A final statement is written in the same transaction (7.4 final statement below).
- **Removal (A16, A17).** Reason required, minimum three characters. Allowed at any balance (decision 9). The membership becomes `removed`. The removed person keeps their ledger rows, which others still depend on. Access ends at commit, because RLS stops matching the person. The client purges on its next pull or check (7.6).
- **Final statement.** Written when a person leaves or is removed. It contains the group name, the date, and the person's owes and receivables per counterparty in that group at that change sequence. It is insert-only, visible only to its subject (A26), and immutable (INV-22). The person is shown it on the removed screen and can export it.
- **Archive (A13).** Owner only. The group becomes read-only for every member (7.2). Unarchive is also owner only.
- **Deletion.** No delete path exists (decision 13).

### 7.5 Commit-time authorisation (replaces "revalidate on reconnect")

Each queued operation, and each direct action, is checked inside the RPC transaction. Enqueue-time checks are advisory only.

1. Resolve the actor from `auth.uid()`. Never from the payload.
2. Lock the group row, then the actor's membership row. Require status active (or pending where the action allows it) and a role that matches the matrix row.
3. Reject writes if the group is archived (`GROUP_ARCHIVED`).
4. Apply the idempotency check (6.7).
5. Check `expected_head_id` or `expected_version` against the target row (`VERSION_CONFLICT`).
6. Validate the payload against the domain rules (5.3 to 5.9). Validation is repeated in SQL.
7. Write rows, increment `change_seq`, write audit events, store the idempotency result, commit.

Result codes: `NOT_MEMBER`, `ROLE_INSUFFICIENT`, `GROUP_ARCHIVED`, `VERSION_CONFLICT`, `IDEMPOTENCY_CONFLICT`, `OVER_SETTLEMENT`, `OVER_REFUND`, `REVERSAL_IS_FINAL`, `VALIDATION`, `QUOTA_EXCEEDED`, `SESSION_EXPIRED`. The client never retries `NOT_MEMBER` or `ROLE_INSUFFICIENT` automatically (E-SYNC-03).

### 7.6 Local purge on removal

Triggered by: a `user:` notice showing the membership changed; a pull that returns an empty or forbidden response for the group; or the membership check on app focus.

1. Cancel in-flight operations for the group.
2. Discard queued operations for the group, with a notice listing what was not sent.
3. Delete local rows with that `group_id`, the group's cursor, cached attachments for the group, and any drafts for the group.
4. Keep only the final statement, fetched through A26.

Server RLS is the hard control. The purge limits what an offline device keeps (C-06). Test: T-PURGE-01.

---

## 8. Security and privacy

### 8.1 Assets

Ledger integrity; member identities (name, verified email, Google subject); receipts and payment screenshots; invitation tokens and email hashes; session material; the local database key; backups; the service-role key; OAuth client configuration; personal data in logs.

### 8.2 Threats and controls

| # | Attacker | Threat | Control | Verification |
|---|---|---|---|---|
| T1 | Outsider with the public key | Writes rows through the REST API | No write grants on any table; RPCs require `auth.uid()` and membership | T-RLS-01 |
| T2 | Signed-in stranger | Calls RPCs with another group's ID | Membership check on every RPC; no client-supplied actor | T-RLS-02 |
| T3 | Any member | Forges `created_by` or another person's ID | Actor from `auth.uid()` only; payload IDs validated against membership | T-RPC-03 |
| T4 | Malicious admin | Shifts balances by revising members' expenses | Admin limited to member-authored records (C2); each revision audited with reason and visible | E-RBAC-07, E-RBAC-08 |
| T5 | Malicious member | Revises own expenses after payments | Revisions keep full history; settlements flagged "Expense changed after this payment" | E-ACC-17 |
| T6 | Removed member with cached data | Reads group data offline | Server denies at commit; client purge (7.6); attachment cache deleted | E-SYNC-03, T-PURGE-01 |
| T7 | Removed member with queued writes | Replays a write after removal | Commit-time authorisation rejects with `NOT_MEMBER` (7.5) | E-SYNC-03 |
| T8 | Holder of a leaked invitation link | Joins a group | Expiry; bounded uses (5 by default); revocation at any time; preview before join; rate limits. Approval is off (Q-3), so a leaked link admits up to its use limit before it expires or is revoked | E-INV-01 to E-INV-13 |
| T9 | Anyone | Learns whether an email has an account | Identical response; hashed matching; rate limits | E-INV-11 |
| T10 | Malicious app on Android | Hijacks a custom-scheme link | Scheme is fallback only; no auto-accept; explicit confirmation | T-DEEP-01 |
| T11 | Holder of a signed URL | Downloads a receipt later | 60-second TTL; re-checked on issue; never stored | E-ATT-10 |
| T12 | Malicious file upload | Spoofed MIME, oversized file, polyglot | Magic bytes; size; SHA-256; server validation; private bucket | E-ATT-04, E-ATT-05 |
| T13 | Lost or stolen unlocked phone | Reads ledger or session | SQLCipher; keys in SecureStore; session encrypted; screen capture hidden on balance screens [U: API, S1] | T-DEV-01 |
| T14 | Device backup extraction | Reads database or tokens | Auto-backup exclusion (4.8); keys never in backups | T-DEV-02 |
| T15 | Compromised dependency | Malicious code in the app | Lockfile; exact pins for native modules; `npm audit` in CI; reviewed upgrades | CI gate |
| T16 | Developer error | Service-role key in the bundle | Bundle scan in CI; key only in Edge Function and GitHub Actions secrets | T-SEC-01 |
| T17 | Backup exposure | Full ledger read from a dump | Encrypted with age; key held by owner; restore drill | T-BKP-01 |
| T18 | Guessing invitation tokens | Brute force | 256-bit random tokens; stored hashed; rate limits | T-INV-07 |
| T19 | Operator error | Direct edit of history | Insert-only triggers; migrations through version control; audit of schema changes [design] | T-LEDGER-01 |
| T20 | Quota abuse | Fills storage or Realtime | Per-user and per-group quotas; project alert; rate limits | T-QUOTA-01 |

### 8.3 Authentication rules

- Google is the only sign-in method in Release 1 (decision 1). Email codes, phone sign-in and passwords are not implemented.
- Nonce validation is on (4.7). Tokens are never logged.
- Sensitive actions (ownership transfer, account deletion) require a fresh Google sign-in in the same session. The engineer confirms the Supabase mechanism in S1 [U].
- Sessions: short access tokens; refresh-token rotation and reuse detection are Supabase defaults [U: confirm in S1].
- A session whose user is deleted on another device fails on its next call (HTTP 401). The app then runs the sign-out wipe (S-19).

### 8.4 Authorisation rules

- Every decision is made by RLS or an RPC, never by the client.
- SECURITY DEFINER RPCs: `search_path = ''`, schema-qualified relations, `REVOKE EXECUTE FROM PUBLIC, anon` [V: Supabase's guidance is that any role, including `anon`, can run database functions by default, and that SECURITY DEFINER must set `search_path`].
- No dynamic SQL built from input. A lint rule forbids string-built SQL in migrations.
- Policies never read `user_metadata`, which the user can edit (T-RLS-09).

### 8.5 Data at rest and on the device

- Local database encrypted (SQLCipher). Key in SecureStore. Fails closed if encryption is absent (4.8).
- Drafts live in the same encrypted database.
- Attachment cache in app-private storage, deleted on sign-out, on removal, and after its last use plus 24 hours [D?].
- Auto-backup excluded for the database and cache directories.
- Balance and receipt screens set the platform secure-screen flag so screenshots and app-switcher previews are blank [U: API in S1]. Default on (OD-28).

### 8.6 Attachments

- Private bucket; no public URLs; no direct client access; downloads through `issue_attachment_url` (60-second TTL).
- Files are validated on the server by content, not by name or declared MIME (4.10 step 4).
- Images are served to the app with an attachment disposition and `X-Content-Type-Options: nosniff` where the platform lets us set them.
- EXIF and GPS metadata are stripped on the device. The server cannot verify this, so it is documented as a client control [design]. Spike S1 confirms the chosen library strips GPS. If it does not, a native metadata-stripping step is added before Phase 6 [U].
- Quotas as in 4.10 step 6.

### 8.7 Logging and crash reporting

- Logs never contain amounts, names, emails, descriptions, tokens, signed URLs or invitation tokens. A logging wrapper enforces this and a test checks it.
- Server logs come from Supabase's log service. Retention [U]. Edge Function logs redact request bodies.
- No third-party crash or analytics SDK in Release 1 (OD-26). If one is added later it needs a privacy review and must not capture financial fields.

### 8.8 Privacy, legal and store requirements

**India: Digital Personal Data Protection Act 2023 and DPDP Rules 2025.** Rules notified 13 November 2025 [V: Bar and Bench report; the Gazette itself was not checked]. Most data-fiduciary obligations apply from about 13 May 2027 [V: same source]. Build for them now:

- **Notice and consent** at first sign-in, before any data is stored: purposes (shared expense tracking, group sharing, receipts), data categories, retention, the grievance contact, and how to withdraw (account deletion).
- **Age.** The app is for adults. Onboarding asks the user to confirm they are 18 or over [D?]. Processing a child's data needs verifiable parental consent under the Act. **Counsel to confirm.**
- **Grievance contact:** a dedicated mailbox published in the app and the privacy policy. The owner provides it.
- **Breach runbook:** detection, assessment, notification to the Board and affected users within the timelines in the Rules [U: exact timelines].
- **Data location:** Supabase project in `ap-south-1` (Mumbai) [S]. Supabase acts as processor. Cross-border conditions to be confirmed [U].
- **Personal or domestic exemption:** assumed not to apply, because the developer runs a multi-user service for others. **OD-24, counsel to confirm** [U: section numbers].
- **Retention and erasure:** account deletion removes the profile and personal data. The person row becomes "Former member". Ledger rows remain, because other members rely on them. The retention period for those rows is **OD-05: default 8 years, counsel to confirm.** Attachments are deleted with the account unless another member's record still references them, in which case the object is kept until that record is deleted.

**Google Play** [V unless marked]. These rules apply only if the app is published on Google Play. The circle's sideloaded APK is not subject to them, but the DPDP duties still apply, so the in-app deletion and the privacy notice are kept:

- In-app account deletion is required for apps that allow account creation, even where some features work without an account. A web link where users can request deletion is also required, and it is entered in the Data safety form.
- Retention for security, fraud prevention or legal reasons is permitted if disclosed in the privacy policy.
- The deletion page and privacy policy are hosted on the owner's `github.io` site. A custom domain is not required by any finding; the exact wording on functional web pages is [U].
- The Data safety form declares: personal information (name, email, account identifiers); financial information (transactions); photos (receipts). Declarations must match the shipped behaviour.

**Apple (later, iOS only)** [V]: guideline 4.8 requires an equivalent login option when a third-party login such as Google sign-in is offered. The equivalent must limit data collection to name and email, allow the user to keep their email private, and not collect advertising interactions without consent. Sign in with Apple satisfies this. Guideline 5.1.1(v) requires in-app deletion. Whether Google ID-token sign-in triggers the credential-revocation clause is [U]. A reported rejection of Google-only sign-in is secondary evidence only [U].

### 8.9 Secrets and dependencies

- Service-role key: GitHub Actions secrets and Edge Function environment only. Never in the app or the repository.
- Publishable (anon) key: may be in the app; RLS and RPC checks are the protection.
- `.gitignore` is empty today. It MUST be written before the first commit, ignoring at least: `node_modules/`, `.env*`, `*.jks`, `*.keystore`, `*.dump`, `*.age`, `android/build/`, `.expo/`, `supabase/.branches/`, `*.log`.
- Keystores and their passwords are stored offline, encrypted, in two places.
- The lockfile is committed. CI runs `npm audit --omit=dev` and fails on high severity. Dependabot alerts [U: availability for a private repository on the Free plan].
- Native module versions are exact pins.

---

## 9. Infrastructure, cost and operations

### 9.1 Cost

Exchange rate for INR figures: ₹85 per US$ [U; owner to confirm].

| Item | Monthly | One-time | Notes |
|---|---|---|---|
| Supabase Free (two projects: dev and prod) | ₹0 | | [V] Free plan limits in 9.2. |
| GitHub private repository, Linux Actions within included compute | ₹0 | | [V] US$12 monthly included compute; Linux US$0.006 per minute. About 2,000 Linux minutes per month (derived). |
| Google Play developer account | | not needed | Q-1: sideloaded APK. Fallback only if installs are blocked: US$25 once. |
| Hosting for invite links, privacy policy, deletion page (`github.io`) | ₹0 | | [S] |
| Email | ₹0 | | No email in v1. |
| Backup storage (GitHub artifacts, 14 days; monthly personal copy) | ₹0 | | [U] Artifact storage limit for a private repository. |
| EAS Build Free | ₹0 | | [S] 15 Android builds per month. Not needed: release builds run locally. |
| Supabase Pro (fallback) | ≈ ₹2,125 | | [V] From US$25 per month. Trigger in OD-21. |
| **Running cost (Release 1)** | **₹0** | **₹0** | Play fallback would add ₹2,125 once. |

### 9.2 Capacity on the Free plan

Quotas: database 500 MB; file storage 1 GB; egress 5 GB per month; 50,000 monthly active users; 2 million Realtime messages per month; 200 peak Realtime connections; 100 Realtime messages per second; 100 channel joins per second [V]; Realtime payload 256 KB (broadcast), 1,024 KB (Postgres Changes) [V]; maximum file upload 50 MB, with the global limit set in Storage settings [S].

| Scenario | Storage (per month) | Time to fill 1 GB | Other quotas |
|---|---|---|---|
| Private circle: 15 people, 4 groups, 60 expenses per month, 30% with a receipt at about 400 KB | about 7 MB | about 11 years | Egress about 0.1 GB; well below 5 GB |
| Heavy: 50 people, 1,000 expenses per month, 40% with a receipt at about 400 KB | about 160 MB | about 6 months | Egress: about 12,500 receipt views before 5 GB |

Conclusions:

- Storage is the first quota to bind, and only in the heavy case. The soft alert (800 MB) and the upload stop (950 MB) apply to both.
- Database: about 3 KB per expense including indexes [S, estimate]. 500 MB holds roughly 150,000 expenses.
- Realtime: one connection per device in the foreground. The circle stays far below 200.
- Projects pause after one week of low activity [V]. Keep-alive is in 9.6.
- The Personal debts pull (4.4 item 5) is bounded by the number of personal debts a user has; the design assumes under 1,000 rows per user.

### 9.3 Environments

- **Local:** Supabase CLI stack in Docker, when Docker is available. Optional.
- **Dev:** a Supabase Free project. Migrations apply here first. Developer builds point here.
- **Prod:** the second Supabase Free project, holding the circle's real data.
- The Free plan allows two active projects [V], so no staging project. Migration tests run in CI on a fresh local stack. Branching is not assumed [U].
- Expo builds: development build for dev; release build for prod. Configuration by build profile, never by editing source.

### 9.4 CI/CD (GitHub Actions, private repository, Linux runners only)

Every push and pull request:

1. `npm ci`, lint (including the domain import rule, 4.1), typecheck, format check.
2. Unit and property tests. The domain suite must pass in full.
3. Golden vectors in TypeScript (5.12).
4. `npm audit --omit=dev` (fails on high); secret scanning; bundle scan for `service_role`.

Pull requests and merges to main:

5. Start the local Supabase stack, apply migrations, run pgTAP suites (RLS, RPC, invariants, the policy matrix in 10.4), check the schema against the migration history (no drift), and run the golden vectors in SQL.
6. Integration tests against the local stack (outbox replay, sync cursor, purge).

Nightly:

7. Android emulator (KVM on Linux runners [U]) with Maestro end-to-end flows.
8. Encrypted backup and reconciliation (9.5).
9. Keep-alive ping (9.6).
10. Security probes: cross-group reads, signed-URL probes, removed-member probes.

Release builds are made locally on Windows (9.8). Estimated Linux minutes: about 1,100 per month, within the included 2,000 (derived).

### 9.5 Backups and restore

- **Database:** nightly `pg_dump --format=custom` with a read-only role over the Supabase Postgres connection [U: direct versus pooled connection on Free, S4]. The output is encrypted with `age` to the owner's public key before upload. The private key lives in the owner's password manager.
- **Storage:** weekly copy of the private bucket, objects encrypted the same way.
- **Retention:** nightly artifact for 14 days [OD-18]. A monthly copy to a personal drive, made by the owner.
- **Restore drill:** before any real data is entered (Phase 7), then quarterly. Restore into a clean local Supabase stack. Run reconciliation: for every expense-type row, Σ payers = total and Σ shares = total; for every group, Σ position = 0; compare row counts with prod. Record the result in `documents/ops/restore-log.md`.
- **Never overwrite production from a dump.** Corrections are compensating entries (9.9).

### 9.6 Keep-alive and pause

- A GitHub Actions schedule every three days calls `app_health()`, which reads nothing sensitive.
- Scheduled workflows in public repositories are disabled after 60 days without repository activity [V, corrected in fact-check]. For private repositories the behaviour is not documented [U]. The owner makes a commit every month as a precaution.
- Whether scheduled calls count as project activity [U, S4]. The nightly backup connection may count, but that is unverified. The app's own use is the reliable signal.
- If the project pauses: unpause in the dashboard, check `app_health()`, post a status note in the circle, and restore from backup only if data is missing. Record an incident.

### 9.7 Versioning and minimum client version

- App version uses semantic versioning. Android `versionCode` increases with every release.
- `app_config.min_supported_version` is read on launch. Below the minimum, the app shows an update screen and blocks writes. If config cannot be read, the app stays in cached read-only mode.
- Schema changes are additive first. A breaking RPC change adds a new RPC name; the old name stays until the minimum version is raised.
- No over-the-air updates in Release 1 [D?]. Native changes and schema changes make a second delivery channel more risk than benefit.

### 9.8 Release and distribution (Android, signed APK)

Decision Q-1: the circle installs a signed APK that the owner shares inside the group. There is no store listing in Release 1.

1. Create the release keystore offline (for example with `keytool`), with a strong password held in the password manager. Keep two encrypted copies in separate places. Every release is signed with this key. A different key forces every phone to uninstall first (9.9).
2. Build the release APK locally with JDK 17 and Gradle (`./gradlew assembleRelease`), with R8 enabled. Verify the signature with `apksigner verify` [U: exact tooling, S8].
3. Compute the SHA-256 of the APK and put it in the release notes, so each member can check the file they received.
4. Run the release checklist: migrations applied to dev and then prod, with a fresh backup first; restore drill passed in the last 90 days; in-app account deletion works; the privacy notice and consent screen appear at first sign-in; smoke test on one device (sign-in, add expense, upload receipt, invite link).
5. Share the APK in the group chat. Each member allows installation from that app (the Android "install unknown apps" setting) and installs it. The app checks `app_config` for a minimum version on launch (9.7). Updates are new APKs shared the same way, signed with the same key.
6. **Developer verification risk.** Google's requirement that sideloaded apps come from verified developers starts on 30 September 2026 in Brazil, Indonesia, Singapore and Thailand, and expands globally in 2027 [V: Google announcement]. India is not named in the first wave. Before Phase 7, check in the Android developer console whether a limited-distribution account (announced for August 2026, up to 20 devices) suits a circle of this size [U]. If installs are blocked, the fallback is Play closed testing (US$25 once).
7. Play listing items (store listing, Data safety form, Play policy checks) do not apply to a sideloaded APK. The DPDP duties still apply, so the privacy notice, in-app deletion and privacy policy remain.

### 9.9 Operations runbook outline

| Situation | Response |
|---|---|
| A record is wrong | Freeze the group by archiving it (owner). Take a backup. Identify the rows from the audit log. Correct only with compensating entries (revision, reversal, refund, settlement reversal). Tell the circle. |
| Corruption or accidental loss | Restore the latest encrypted dump into a scratch stack. Verify. Replay affected rows as compensating entries. Never overwrite production. |
| Quota at 80% | Storage: new uploads show a warning. At 950 MB uploads stop. Egress or Realtime: app notice. If sustained, decide on Pro (OD-21). |
| Project paused | Section 9.6. |
| Anon key exposed | Rotate the publishable key; ship an app update that uses the new key. RLS still protects data. |
| Service-role key exposed | Rotate immediately in Supabase; update Edge Function secrets and Actions secrets; review audit logs and storage access since exposure. |
| Google OAuth client secret exposed | Rotate in Google Cloud and Supabase; update the app configuration; users re-sign in. |
| Upload abuse | Disable uploads (quota set to zero in `app_config`); purge affected objects; review audit events. |
| Account deletion request by email | Perform deletion through the app flow on the user's behalf only after verifying identity by the Google account; record in the log. |
| Personal-data breach | Follow the DPDP breach runbook (8.8): assess, contain, record, notify within the required timelines. |
| Keystore lost | Updates must be signed with the same key. A new key means each phone uninstalls the app, then installs the new APK. Uninstalling removes the local database and its key, so drafts and unsent items are lost. Server data is unaffected and returns on sign-in. Hence the two offline backups. |

---

## 10. Quality and test strategy

### 10.1 Test layers

| Layer | Tools | Covers | Runs |
|---|---|---|---|
| Unit | Jest | money parsing and formatting, allocation, validation, policy lookups | every push |
| Property | fast-check | invariants INV-01 to INV-28 | every push (1,000 runs); nightly (100,000 runs) |
| Database | pgTAP on the local stack | every RLS and RPC cell; invariants; idempotency; version checks; triggers | pull requests |
| Integration | Jest against the local stack | outbox replay; sync cursor; purge; realtime notices | pull requests |
| End-to-end | Maestro on an Android emulator | sign-in gate; invitation; add expense; offline queue; removal; receipts | nightly; release candidate |
| Security | scripts | cross-group reads; signed URL probes; removed-member probes; bundle scan; logging scan | nightly |
| Manual | scripted UAT with the circle (10.8) | real devices, real Google accounts | before release and monthly |

**Accessibility baseline:** every control at least 48 dp; text scales to 200% without clipping (tested at 1.3 and 2.0 font scale); TalkBack labels on all controls; colour contrast tokens tested against WCAG AA; reduced-motion respected. Manual checks with TalkBack before each release [U: tooling].

**Localisation:** en-IN only in Release 1. Dates in IST; amounts in the Indian format (5.1).

### 10.2 Gates

- Domain code (`src/domain/accounting`, `src/domain/policies`): line coverage ≥ 98%, branch coverage ≥ 95%, mutation score ≥ 85% [D?; Stryker]. Surviving mutants in rounding, sign and policy checks are killed or documented.
- Every change to accounting code needs its own unit and property test (spec 10.14).
- A failing golden vector or differential test blocks merge.
- Release requires the full suite, a restore drill within 90 days, and the UAT script.

### 10.3 Property tests

- Allocation: random totals from 0 to 10^12 paise; 1 to 50 participants; each method; sums exact; shares non-negative; deterministic on re-run; independent of input order (E-ACC-11, E-ACC-12).
- Attribution: random records; each creditor receives its net; each debtor pays its debt; determinism (INV-10).
- Ledger: random sequences of expenses, revisions, reversals, refunds, settlements and their reversals; Σ position = 0 at every step; no settlement overdraws; the balance after a replay equals the cached balance (E-ACC-13, E-ACC-14, INV-15).
- Model-based test: a reference model of balances, compared with the implementation at every step of random action sequences.
- TypeScript versus SQL differential: 10,000 random cases; identical outputs (S6).

### 10.4 RBAC test design

- One TypeScript policy table (`src/domain/policies/matrix.ts`) lists A1 to A27 across the seven states and the conditions C1 to C7. It is serialised to JSON once and read by pgTAP and Jest.
- pgTAP iterates every (state, action) pair, plus fixture variants for the conditions (author, reversed, archived, zero balance, sole member, owner-authored record, member-authored record). Each case asserts allowed or denied and, when denied, the error code.
- **Drift guard:** a test fails if `pg_policies` or the RPC list differs from the JSON table.
- Negative tests run with the publishable key, with no session, with an expired token, and with a revoked token.
- Invariant tests run inside transactions that roll back.

Test IDs: T-RLS-01 (direct write denied); T-RLS-02 (cross-group RPC denied); T-RLS-09 (no `user_metadata` in policies, a static test); T-RPC-03 (forged actor ignored).

### 10.5 Concurrency, idempotency and sync simulation

- **Deterministic simulator:** N virtual devices, each with an in-memory encrypted-database test double (or the real SQLite in Node for the data layer), against a real local Supabase stack. The clock and ID generator are injected. Interleavings are scripted, not random, and random interleavings run in the nightly suite.
- **T-SYNC-01:** two writers commit in one group; a reader that has seen sequence N never misses a row below N.
- **T-SYNC-02:** a long write transaction blocks a second writer; the reader's cursor stays consistent.
- **T-SYNC-03:** a queued write is in flight when the member is removed; the write is rejected with `NOT_MEMBER`; nothing is written.
- **T-SET-01:** two concurrent settlements of the full amount; exactly one succeeds.
- **T-REP-01:** two concurrent repayments whose sum exceeds the balance; exactly one of the excess succeeds.
- **T-INV-02:** two concurrent redemptions of a single-use invitation; one succeeds.
- **T-OWN-01:** two concurrent ownership transfers; exactly one owner afterwards.
- **T-REV-01:** two concurrent revisions of the same head; one succeeds, the other gets `VERSION_CONFLICT`.
- **T-DUP-01:** commit succeeds, response is lost, client retries with the same op_id; exactly one record.
- **T-RECON-01:** random sequences of network drops and reconnects; the final state equals the server.

### 10.6 Acceptance catalogue

- **Normative:** the 98 scenarios in `documents/review/E-qa-rbac.md` section 6.3, IDs E-AUTH, E-RBAC, E-INV, E-OWN, E-ACC, E-DEBT, E-REC, E-ATT, E-SYNC and E-BKP. Each must pass before the phase in 10.7 that owns it.
- **Supplements** (not in v1.2 section 11 or the E catalogue):

| ID | Scenario | Expected |
|---|---|---|
| S-01 | Double-tap "Save" | One record (op_id). |
| S-02 | Two devices revise the same head | Second gets `VERSION_CONFLICT`; nothing written. |
| S-03 | Offline settlement and online settlement overdraw the balance | The second commit is rejected with `OVER_SETTLEMENT`; the item appears under "Needs your attention". |
| S-04 | Payer later removed | Record unchanged; former member shown; they cannot act. |
| S-05 | Reversal of a reversal | `REVERSAL_IS_FINAL`. |
| S-06 | Device clock three days ahead | `occurred_on` checked against server date; `created_at` set by server. |
| S-07 | Device time zone changed | IST dates unchanged. |
| S-08 | Day 31 in February; 29 February 2028 | Clamped and leap-year-correct (GV-13). |
| S-09 | Storage quota reached during attachment | `QUOTA_EXCEEDED`; expense saved; attachment shows Failed; no false success. |
| S-10 | Session expires during an upload | After sign-in, the upload resumes with the same attachment ID. |
| S-11 | One person redeems the same invitation on two devices | One membership. |
| S-12 | Owner edits group settings while ownership is transferred | One owner; the stale settings change gets `VERSION_CONFLICT`. |
| S-13 | Removed member submits a queued edit | `NOT_MEMBER`; nothing written. |
| S-14 | Restore of a backup with an unknown schema version | Refused before any write (E-BKP-02). |
| S-15 | Direct API call creates payers one paisa short | Rejected at commit by the deferred trigger. |
| S-16 | Refund more than the remaining amount | `OVER_REFUND`. |
| S-17 | Variable bill unconfirmed for 60 days | Still pending; no balance change; listed in Needs attention. |
| S-18 | Removed person opens the app | Removed screen; local data purged; final statement readable. |
| S-19 | Account deleted on another device | Next call returns 401; sign-out wipe runs. |
| S-20 | Google sign-in cancelled, or Play services missing | Error state; no session. |
| S-21 | Nonce mismatch | Sign-in rejected. |
| S-22 | Invitation opened while signed out | Sign-in, then preview, then explicit accept. |
| S-23 | Invitation link opened without the app | Landing page explains installation; the page does not process the token. |
| S-24 | New expense includes a former member | Rejected (`VALIDATION`); carry-forward allowed only in a revision of an existing record. |
| S-25 | Single expense of exactly ₹10 crore; ₹10 crore plus one paisa | Accepted; rejected. |

### 10.7 Measurable exit criteria per phase

- **Phase 0:** spikes S1 to S9 closed with evidence; golden vectors pass in TypeScript; domain import rule active; decisions Q-1 to Q-4 answered.
- **Phase 1:** E-AUTH-01, E-AUTH-02, E-AUTH-03, E-AUTH-07 and E-AUTH-10 pass; cold start to the sign-in gate under 3 seconds on the reference emulator; no session material in plain storage (a grep test); CI lint, typecheck and unit jobs green on main.
- **Phase 2:** E-RBAC-01 to E-RBAC-20, E-INV-01 to E-INV-15 and E-OWN-01 to E-OWN-14 pass; every matrix row A1 to A27 has a passing pgTAP case; a second device shows a committed change with p95 ≤ 3 seconds over 50 trials; a removed member has zero successful reads or writes over 20 trials, including a queued write.
- **Phase 3:** E-ACC-01 to E-ACC-18 pass; property tests 10,000 runs with zero counterexamples; TypeScript and SQL agree on 10,000 differential cases; domain coverage and mutation gates met.
- **Phase 4:** E-DEBT-01 to E-DEBT-08 pass; a fixture of 50 relationships reconciles group plus personal totals with zero difference; no expense row appears in personal totals.
- **Phase 5:** E-REC-01 to E-REC-05 pass; five repeated generations produce one occurrence per due date; historical occurrences show zero difference after a template edit.
- **Phase 6:** E-ATT-01 to E-ATT-10 and E-SYNC-01 to E-SYNC-10 pass; zero signed URLs issued to non-members in 100 probes; zero duplicate expenses or attachments in 100 forced-retry trials; backup and restore round trip gives identical totals.
- **Phase 7:** release checklist (9.8) complete; restore drill within 90 days; deletion web link resolves; UAT script passed by the circle; no open priority-1 defect; the nightly reconciliation job has passed for 14 consecutive days.

### 10.8 Manual UAT script (the circle)

1. Sign in with Google on a new phone; the profile name is pre-filled and editable.
2. Create a group; invite a member by link; the member opens the link, previews the group, and joins after approval.
3. Add an expense with three payers, one of them outside the split; check the attribution shown matches the rule (5.5).
4. Record a partial settlement; check the balance; reverse it with a reason.
5. Revise the expense after the settlement; the settlement shows the change flag.
6. Create a variable recurring bill; confirm an amount; check the expense appears once.
7. Attach a receipt on a poor connection; check the pending, uploaded and failed states.
8. Turn on airplane mode; add an expense; reconnect; check it syncs once.
9. Create a personal debt with a circle member; both phones show it; repay in part.
10. Remove a member with a balance; check the final statement and the removed member's screen.
11. Export CSV; check the columns and totals.
12. Sign out with an unsent item; check the warning; discard; sign in as another person; check no data from the first person remains.

---

## 11. Roadmap and gates

| Phase | Scope | Gate to start the next phase |
|---|---|---|
| 0 | Spikes S1 to S9. Domain import rule. Golden vectors in TypeScript. This specification accepted. | Spike evidence in `documents/spikes/`. Q-1 to Q-4 answered. |
| 1 | Expo SDK 58 project; lint, format, typecheck; token theme; routes with auth gate; Google sign-in; secure session storage; SQLCipher database and migrations; profile; CI (lint, typecheck, unit). | 10.7 Phase 1 criteria. |
| 2 | Schema v1 for people, groups, membership and invitations; RLS; RPCs for these; pgTAP matrix; realtime notices; group screens; invitations; join approval. | 10.7 Phase 2 criteria. |
| 3 | Accounting engine in TypeScript and SQL; expenses (five split methods, payers, revisions, reversals, refunds); group balances; expense screens. | 10.7 Phase 3 criteria. |
| 4 | Settlements; personal debts; People view; suggestions. | 10.7 Phase 4 criteria. |
| 5 | Recurring templates; occurrences; variable confirmation; lazy generation. | 10.7 Phase 5 criteria. |
| 6 | Attachments; comments; outbox hardening; purge; export (JSON and CSV). | 10.7 Phase 6 criteria. |
| 7 | Account deletion (in-app and web link); consent and privacy notice; restore drill; keystore; signed APK for the circle; developer-verification check; release build. | 10.7 Phase 7 criteria. |
| 8 (later) | iOS with Sign in with Apple; restore (v1.1); custom categories; reminders; OCR; PDF statements. | Own checklist for each item. |

Phases run in order. Spikes S1 and S3 block Phase 1. S2 and S5 block Phase 2. S6 blocks Phase 3. S4 blocks the nightly backup in Phase 7. S8 blocks Phase 1 device builds, and falls back to Linux CI for end-to-end tests. S9 blocks distribution to the circle.

---

## 12. Phase 0 verification spikes (blocking)

Each spike produces evidence in `documents/spikes/` and updates this specification if a fact differs.

| Spike | Question | Method | Blocks |
|---|---|---|---|
| S1 | Google sign-in on an Android development build with Supabase: exact package and API names; nonce flow; session size limit and storage adapter; protected-route API; metadata stripping by the chosen image library; auto-backup exclusion rule; secure-screen flag API; fresh-sign-in mechanism for sensitive actions. | Minimal app; run on an emulator. | Phase 1 |
| S2 | Realtime: Broadcast-from-database API and `realtime.messages` RLS with the pinned client; fallback to Postgres Changes; behaviour after removal; p95 latency. | Two devices; removal test. | Phase 2 |
| S3 | Local database: expo-sqlite with `useSQLCipher` in a development build; `cipher_version` check; drizzle-orm 0.45.4 Expo driver exports `useLiveQuery` and `useMigrations`; drizzle-kit pairing; Jest preset name. | Build and open an encrypted database; run migrations; run a live query. | Phase 1 and Phase 3 |
| S4 | Supabase Free operations: pg_dump connectivity from GitHub Actions (direct versus pooled); Storage listing and removal from an Edge Function; Edge Function limits; whether scheduled calls count as activity; pg_cron availability (not required). | Test project. | Phase 7 (backups) |
| S5 | GitHub Pages App Links: `.nojekyll`; `/.well-known/assetlinks.json` served with the right type; `autoVerify` on device; fragment-based token flow; landing page behaviour. | Test site; Android device. | Phase 2 (invitations) |
| S6 | Accounting: TypeScript and SQL allocation and attribution; 10,000 random differential cases; golden vectors. | Test harness. | Phase 3 |
| S7 | CI database tests: Supabase CLI start on GitHub Actions Linux; migrations; pgTAP; schema drift check. | Test repository. | Phase 2 (database tests) |
| S8 | Windows toolchain: JDK 17, Android SDK 37, emulator; Maestro on Windows. | Local install (section 13). | Phase 1 (device builds); end-to-end falls back to Linux |
| S9 | Google OAuth consent: "Testing" status limits (test-user cap, refresh-token lifetime); whether Supabase sessions depend on Google's refresh token under the ID-token flow; effect of moving the consent screen to production with basic scopes. | Google Cloud console; test accounts. | Phase 7 (distribution to the circle) |

---

## 13. Developer environment on this computer

Checked on 31 December 2026: Windows 11 Home; 23 GB RAM; AMD Ryzen 7 (8 cores, 16 threads); about 189 GB free on D:; Node.js v26.15.1; npm 11.21.3; Git 2.56.1; Java 27 only; Android SDK not installed; no Docker, Supabase CLI, GitHub CLI, EAS CLI or Maestro. No Mac.

Steps, in order:

1. **Node.** Check the Node range that Expo SDK 58 supports [U]. If Node 26 is outside it, install an LTS release with nvm-windows and pin it in `.nvmrc`.
2. **Git ignore.** Write `.gitignore` (8.9) before any commit. Currently empty.
3. **JDK 17.** Install Microsoft OpenJDK 17 (`winget install Microsoft.OpenJDK.17`) [S]. Keep Java 27 for other tools. Set `JAVA_HOME` to JDK 17 for Gradle builds only.
4. **Android SDK.** Install Android Studio. In SDK Manager install Platform 37 with sources, build-tools and the emulator [S]. Set `ANDROID_HOME` to `%LOCALAPPDATA%\Android\Sdk` and add `platform-tools` to PATH. Confirm `adb --version`.
5. **Virtualisation.** Confirm hardware virtualisation is on in BIOS and that Windows Hypervisor Platform is enabled, so the emulator runs [U: check].
6. **Docker.** Not installed. Local Supabase needs Docker Desktop (check its licence terms for this use) or Docker Engine in WSL2. Optional, because database tests run in CI.
7. **Supabase CLI.** Use `npx supabase` pinned as a dev dependency [U].
8. **GitHub CLI.** Optional. Install with winget for checking CI runs.
9. **Maestro.** Confirm Windows support (S8). Otherwise run end-to-end on Linux CI.
10. **iOS.** Not possible locally without a Mac. Phase 8 uses cloud builds or a Mac, with Sign in with Apple first.
11. **Repository state.** One commit (`Initial commit`); `documents/` untracked. Commit only when the owner asks.

---

## 14. Decision register

### 14.1 Owner answers (31 December 2026)

| ID | Question | Options | Default if not answered | Needed by |
|---|---|---|---|---|
| Q-1 | How should the circle install the app? | Decided: a signed APK shared within the group. Play closed testing is the fallback if installs are blocked. | Sideloaded APK | Phase 7 |
| Q-2 (OD-12) | Can a record be edited after a payment has been recorded against it? | Decided: yes, by its author, with a reason, and each affected payment is flagged. | Yes, flagged | Phase 3 |
| Q-3 (OD-13) | Should a join through an invitation link need owner or admin approval? | Decided: no approval. Redeeming a valid link joins at once, within its use limit and expiry. Approval stays available as a group setting. | No approval | Phase 2 |
| Q-4 | Should import and restore be in Release 1? | Decided: export only in Release 1. Restore arrives in v1.1 and creates new groups only. | Export only | Phase 6 |

### 14.2 Defaults in effect (change by telling the engineer)

| ID | Topic | Default |
|---|---|---|
| OD-03 | Overpayment | Rejected. Credit balances are a v1.1 topic. |
| OD-04 | Settlement reversal | Recorder, counterparty, or group owner or admin (A8, A9). |
| OD-05 | Retention after account deletion | Pseudonymised ledger kept for 8 years. **Counsel to confirm** (8.8). |
| OD-07 | Recurring pause | No backfill on resume. |
| OD-08 | Maximum amount | ₹10 crore per record. |
| OD-09 | Archived group | Read-only; settlements paused; owner may unarchive. |
| OD-10 | Ownership transfer | Old owner becomes admin; typed confirmation; target must be active. |
| OD-11 | Admin moderation | Admins act only on member-authored records (C2). **Owner to confirm**, because it narrows the v1.2 matrix. |
| OD-14 | Invitations | Link: 7 days (maximum 14), 5 uses, preview then tap, no approval (Q-3). Email match: 1 use, 7 days. |
| OD-15 | Former members | No access to group data. Final statement only. Required by v1.2 acceptance 6. |
| OD-16 | Local encryption | Yes (SQLCipher). |
| OD-17 | Data region | `ap-south-1` (Mumbai) [S]. |
| OD-18 | Backups | Nightly encrypted dump; 14-day artifact; monthly personal copy; owner holds the key. |
| OD-19 | Repository | Public (owner's decision, 31 December 2026); Linux CI only. Backups and exports are never stored as repository artifacts unencrypted. |
| OD-20 | Attachments | 1 MB client target; 5 MB server ceiling; 5 per record; 50 MB per user; 100 MB per group; alert at 800 MB; uploads stop at 950 MB. |
| OD-21 | Supabase Pro | Stay on Free. Upgrade if storage passes 800 MB, if an outage exceeds 48 hours, or if backups prove insufficient. |
| OD-22 | Google OAuth consent | "Testing" with circle accounts as test users, until S9 says otherwise. |
| OD-23 | iOS | Later. Sign in with Apple required first. |
| OD-24 | DPDP applicability | Assume it applies. **Counsel to confirm.** |
| OD-25 | Exchange rate for cost figures | ₹85 per US$ [U]. |
| OD-26 | Crash and analytics SDKs | None in Release 1. |
| OD-27 | Stale-data banner | After 24 hours without a successful sync. |
| OD-28 | Secure-screen flag on balance screens | On [U: API in S1]. |
| OD-29 | Over-the-air updates | None in Release 1. |
| OD-30 | Who may record a settlement | Either party of the pair only. An owner or admin recording payments between two other members is an option the owner may enable (L8-F03, D3). |

---

## Annex A. Changes from requirements v1.2

| v1.2 clause | Change in v2.0 | Source |
|---|---|---|
| 2.1, 4.1, 12: email OTP | Removed. Google only. | Decision 1; B-03, C-13, D-03 |
| 2.1, 3.4, 4.2, 12: name-only participants and snapshots | Removed. Every person is an account. | Decision 3; B-01, A-F12 |
| 3.4, 4.2, 2.3, matrix: delete group | Removed. Archive only. | Decision 13; A-F08, B-13, E |
| 4.2: membership status "invited" | Invitations are a separate table. Membership statuses: pending_approval, active, left, removed. | E-07, E-15 |
| 4.2: admin may change ordinary members' roles | Admins change no roles in Release 1. The matrix wins. | E-01 |
| 4.2: "admin-vs-admin restrictions must be explicit" | Admins may not remove, demote or moderate other admins or the owner. | E-02 |
| 4.2: "delete/archive the group" | Archive only. | Decision 13 |
| 4.2: no leave rule | Self-leave at zero balance; removal at any balance; final statement. | Decision 9; A-F09, E-03 |
| 4.3: "Edit, archive and reverse" | Revision, reversal and refund. No "archive" of a record. | A-F01 |
| 4.3: "Custom" split | Equal plus per-person adjustments. | Decision 11; A-F07 |
| 4.3: multiple currencies at data-model level | INR only. | Decision 8; A-F16 |
| 4.4: personal debts "independent of groups" | Creation requires a shared active group. Visible to both parties. | Decisions 4 and 5; A-F03 |
| 4.5: 5 MB images | 1 MB client target; 5 MB server ceiling. | D-05; OD-20 |
| 4.6: "payment status must be explicit" | Status `recorded` only. No verified state. | Decision 6; A-F05 |
| 4.6: overpayment | Rejected at the locked commit. | A-F04, OD-03 |
| 4.7: fixed monthly recurrence without modes | Fixed and variable modes; lazy idempotent generation. | Decision 10; A-F10 |
| 4.9: import and restore in the initial release | Export in Release 1. Restore in v1.1. | Q-4 |
| 5.4: rounding "such as stable ordering" | Defined key-ordered largest remainder, with golden vectors. | A-F06 |
| 5.5: "controlled revision workflow" | Append-only ledger. Revision is a reversal plus a new row. | A-F01, B-04 |
| 6.1: SQLite, TanStack Query and Zustand together | SQLite is the only money store. TanStack Query is for non-financial calls. Zustand is UI state. | C-01 |
| 6.1: NativeWind | Token module and StyleSheet. | C-14 |
| 6.3: overlap-window sync cursor | Group change sequence. | C-02 |
| 6.3: realtime as data source | Realtime is a notice only; the client fetches rows. | C-05 |
| 6.4: "establish independent backups" | Nightly encrypted dumps; restore drills. | D-01 |
| 9 Phase 7: "supported Android and iOS devices" | Android only in Release 1. | Decision 12; E-14 |
| 11.9: "stale offline write rejected" | Commit-time authorisation (7.5). | E-06 |
| 12: Free plan "suitable for development" | Free for Release 1 with monitoring, backups and upgrade triggers (OD-21). | D-01, D-02 |

---

## Annex B. Traceability of critical and high findings

| Finding | Resolved in |
|---|---|
| A-F01 edit or reverse undefined | 5.8 |
| A-F02 settlement race | 5.6, 6.6, T-SET-01 |
| A-F03 personal-debt scope | 5.7; decisions 4, 5 |
| A-F04 overpayment | 5.6; INV-13, INV-16 |
| A-F05 settlement status | 5.6; decision 6 |
| A-F06 rounding | 5.3; GV-01 to GV-06 |
| A-F07 custom split | 5.3; decision 11 |
| A-F08 group delete | decision 13 |
| A-F09 leave and remove | 7.4; decision 9; INV-21 |
| A-F10 recurring modes | 5.9; decision 10; GV-13, GV-14 |
| A-F11 account deletion versus ledger | 8.8; OD-05 |
| B-01 name-only participants | decision 3; INV-27 |
| B-02 direct writes bypass invariants | 4.3; 6.4; 6.3 triggers; T-RLS-01 |
| B-03 email OTP | decision 1 |
| B-04 revisions and reversals | 5.8 |
| B-06 signed URL TTL | 4.10; T11 |
| B-07 invitation design | 4.9; 7.1; E-INV |
| B-08 deep link hijack | 4.7; 4.9; T10 |
| B-09 account deletion | 8.8; C5 |
| B-10 Apple guideline 4.8 | 8.8 (before iOS) |
| B-11 DPDP | 8.8; OD-24 |
| B-12 sum invariants | 5.11; 6.3 |
| B-13 group delete | decision 13 |
| B-14 function permissions | 6.5; 8.4 |
| C-01 three stores | 4.2 |
| C-02 cursor | 4.4 |
| C-03 queueable operations | 4.6 |
| C-04 server accounting | 5.12; 6.5; 10.3 |
| C-05 realtime | 4.5 |
| C-06 purge | 7.6 |
| C-07 pending in balances | 4.6 |
| C-08 sign-out and switching | 4.8 |
| C-09 encryption | 4.8; OD-16 |
| C-10 migrations | 4.8 |
| D-01 backups | 9.5 |
| D-02 keep-alive and pause | 9.6 |
| D-03 email quota | decision 1 |
| D-04 App Links without a domain | 4.9 |
| D-05 image size | 4.10; OD-20 |
| D-06 deletion web link | 8.8 |
| E-01 admin role changes | 7.2 (A18, A19) |
| E-02 admin versus admin | 7.2; 7.3 I-3 |
| E-03 owner leave | 7.4 |
| E-04 account deletion | 7.2 C5; 8.8 |
| E-05 sign-out cache | 4.8 |
| E-06 revalidation | 7.5 |
| E-07 invitation states | 4.9; 7.1 |
| E-08 audit rules | 5.8; 7.2 C1, C2 |
| E-11 idempotency and versions | 6.6; 6.7 |
| E-12 measurable exits | 10.7 |
| E-13 coverage thresholds | 10.2 |
| E-14 iOS gate | Phase 7; decision 12 |

---

## Annex C. Corrections to specialist reports

1. **Direct attribution (review A, section 4.4).** Debtors were paired with creditors in ID order, so one payer absorbed a whole share before the next was used. Replaced by proportional allocation (5.5). GV-09 shows the difference.
2. **Owner can promote to admin (review E, matrix row A16).** E's footnote gave the owner a conditional right. The owner should be able to promote directly, as the v1.2 matrix states. The conditional applied to admins promoting members, which E-01 already removes. Corrected in 7.2 (A18).
3. **Former member access (review B, OD-9).** B defaulted to read-only access for former members. v1.2 acceptance 6 requires that a removed member loses access to group records. Corrected to no access (OD-15).
4. **Invitation token location (review D, section 3.3).** D placed the token in the URL path, where hosting may log it. Moved to the fragment (4.9).
5. **Image sizes (review B versus D).** B: 5 MB per image and 100 MB per group. D: 1 MB target, 200 MB per group. Resolved as 1 MB target, 5 MB ceiling, 100 MB per group, 50 MB per user (OD-20).
6. **Storage capacity (review D, section 3.2).** D assumed 400 KB images and 1,000 expenses per month, which gives about six months to fill 1 GB. This is kept as the heavy case; the private-circle case is far lower (9.2).
7. **Backup availability (review D).** D stated that Free database backups are not downloadable. The cited page does not say so (fact-check F). The design uses its own dumps and does not rely on that claim (9.5).
8. **GitHub scheduled workflows (review D, section 3.6).** The 60-day auto-disable rule applies to public repositories only (fact-check F). Corrected in 9.6.
9. **Build quota (review E, section 4).** E cited a 2023 figure of about 30 builds. D cited the current pricing page at 15 Android and 15 iOS builds per month. D's figure is used, flagged [S] for re-check (9.1). Builds are local, so the quota is not critical.
10. **Email delivery claim (review D).** D said a custom domain is needed for a transactional email provider to reach arbitrary recipients. Refuted by fact-check F. No email is sent in v1, so this does not affect the design.
11. **Google OAuth test users (review D, D-10).** D cited a 100 test-user cap, which the cited page does not state (fact-check F). The 7-day refresh-token expiry is confirmed. S9 determines whether it affects the ID-token flow at all.
12. **Realtime design (review C, section 3.2).** Broadcast-from-database is kept, but it is flagged [U] until S2 confirms the API.
13. **Drizzle live queries (review C).** C was internally inconsistent about `useLiveQuery`. Flagged [U] until S3.
14. **Invitations by email (review B, section 3.7).** Email-based invitations are replaced by a hashed match inside the app, because no email is sent in v1.
15. **Owner-record moderation (review E, OD-3).** E defaulted to admins being unable to touch owner records, which the v1.2 matrix does not state. Kept as the default but marked for owner confirmation (OD-11).

---

## Annex D. Product-flow review: status and gaps

The product-flow lens (L8) was stopped during the first run. Its file, `documents/review/L8-product-flows.md`, holds findings L8-F01 to L8-F05 only. Findings F06 to F50 were never produced, so the full flow audit is not complete.

| L8 finding | Outcome |
|---|---|
| F01 name-only people and placeholders | Rejected by decision 3. Accounts only. |
| F02 private personal debts | Superseded by decision 4 (visible to both). Its four-phrasing mapping and the spending rule are adopted (5.7, 5.10). |
| F03 settlement trust model | Adopted in part: immediate recording and reversal (decision 6). Confirmation is not a gate. Recording rights are OD-30. Over-settlement is rejected rather than warned, under OD-03. |
| F04 leave, remove, archive, delete | Decisions 9 and 13 govern: self-leave blocked until zero; removal allowed; archive only. L8's option to leave with a balance and to delete with a 30-day recovery window is not taken. |
| F05 restore | Import creates new groups only, never overwrites. Deferred to v1.1 (Q-4). |
| F06 no push notifications | Adopted: "Needs attention" and Activity on open (4.13). |

**Still not audited** (to cover before Phase 2): expense edit flows beyond the form rules; the People view layout; summary screens; search and filters in Activity; empty and error states for every analytics screen; the onboarding sequence after first sign-in; accessibility of the bottom sheet; and the 45 findings from L8 that were not produced. A full product-flow audit is an extra run that should be scoped by the owner before it is started.

---

*Evidence for every finding is in `documents/review/`. Fact-check verdicts are in `documents/review/F-fact-check.md`. Fourteen owner decisions are in section 1; four items need an answer before implementation (section 14.1).*
