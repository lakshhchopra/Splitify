# Lens C review: Sync, offline, realtime and mobile stack (Splitify spec v1.2)

## 1. Summary

The v1.2 spec names the right building blocks (Supabase as authority, SQLite cache, outbox, Realtime as notification) but does not define the client protocol. It lists SQLite, Zustand and TanStack Query as overlapping state owners, has no sync cursor, no outbox states, no pending-balance rule, no removal purge and no sign-out wipe. Two critical gaps block implementation: the single source of truth for money data, and a cursor that can miss commits. The stack is buildable on Expo SDK 58 (stable, React Native 0.88.2, React 19.3.0). Email OTP conflicts with the owner's Google-only v1 decision. Resolutions below are normative and testable.

## 2. Findings

| ID | Severity | Spec ref | Problem | Failure scenario | Resolution |
|---|---|---|---|---|---|
| C-01 | critical | 6.1 State/data | Three overlapping stores (SQLite, TanStack Query, Zustand) are all listed for group/money data. | Two screens show different balances because one reads a query cache and another reads SQLite. | SQLite is the only store for money data (Design 3.1). TanStack Query MUST NOT cache money records. Zustand holds UI state only. |
| C-02 | critical | 6.3 | No sync cursor. Sequences and `now()` do not order commits. | Txn A takes `updated_at = 10:00:00.000`, txn B takes `10:00:00.200` and commits first. Client pulls at `since=10:00:00.100`, sees B, advances cursor, and A is never fetched. | Pull with an overlap window and idempotent version-guarded upserts (Design 3.3). |
| C-03 | high | 6.3, 4.x | Offline-queueable operations are never enumerated; no outbox states, no retry or permanent-failure rules. The `sync_outbox` table has no defined fields. | A queued role change or group archive replays after the user was demoted. | Enumerate queueable ops and states (Design 3.4). Membership, role, settings, archive and finalized-expense edits are online-only in v1. |
| C-04 | high | 5.2, 6.3 | The TypeScript domain engine computes splits; the spec does not say whether the server trusts client output. | A modified client submits shares that do not sum to the total; RLS passes; the ledger is wrong. | Server stores inputs (amount, method, participants, weights, exact or percentage values) and derives allocations in a trusted SQL function. Both implementations share golden test vectors (Design 3.5). |
| C-05 | high | 6.3, 2.1 | Realtime mechanism unspecified. Postgres Changes applies RLS to INSERT/UPDATE but not DELETE; DELETE carries only the primary key when RLS is on. Personal debts have no group, so there is no group channel to scope them. | A removed member's client receives DELETE primary keys for a group table. Personal-debt updates have no authorised channel. | Use notifications only (Design 3.2). Synced tables use soft delete (UPDATE), never hard DELETE. Personal debts use a per-user channel. |
| C-06 | high | 4.2, 6.3, 11.6 | Local purge on removal not specified. A removed user's offline device keeps group data and queued writes until next contact. | A removed member reads group expenses offline for days. | Purge on removal event or on the first authorisation failure (Design 3.6). Server RLS remains the hard control; the purge is best-effort offline. |
| C-07 | high | 5.6, 6.3 | Pending items' effect on balances undefined. Settlement suggestions could use unsynced rows. | A pending ₹900 expense is included in suggestions; the user pays a transfer that the server later rejects. | Confirmed totals use `sync_state='synced'` rows only. Pending deltas are shown separately and never feed suggestions (Design 3.7). |
| C-08 | high | 4.1, 6.4 | Sign-out, session expiry and account switching wipe not specified. | User A signs out; user B signs in on the same device and sees A's cached groups. | Per-user database, full wipe on sign-out, outbox guard (Design 3.8). |
| C-09 | medium | 6.1, 6.4 | Local database encryption at rest not addressed. | A rooted device or backup extracts plaintext financial records. | expo-sqlite SQLCipher with a key in platform-secure storage (Design 3.9). Owner decision OD-1. |
| C-10 | medium | 6.1 | Local migration policy missing; outbox could be destroyed by a rebuild. | A destructive "reset cache" migration drops unsent payments. | Forward-only migrations; outbox is never dropped; reset blocked while outbox is non-empty (Design 3.10). |
| C-11 | medium | 4.2, 4.5, 8 | Tombstones not defined for sync (reversal, attachment delete, membership removal, archive). | Reversed expense still shows as active on a device that missed the update. | Every synced row carries `row_version`, `updated_at`, `deleted_at`; tombstones retained 90 days, then full resync (Design 3.3). |
| C-12 | medium | 4.1, 6.4 | Google native flow unspecified; spec requires secure storage but the Supabase RN guide uses AsyncStorage. | Session tokens stored in plaintext AsyncStorage on Android. | Custom SecureStore-backed storage adapter; OAuth flow per Design 3.11. |
| C-13 | medium | 2.1, 4.1, 2.3 | Email OTP is in scope (2.1, 4.1, 12) but the product owner fixed Google-only sign-in for v1. | Client builds OTP screens and SMTP config that the owner excluded; the OTP provider quota becomes a cost. | Remove email OTP from v1 scope in 2.1, 4.1, 12 and the Phase 1 list. Keep Supabase email auth disabled. |
| C-14 | low | 6.1 | Styling library left open ("NativeWind or similar"); Expo Router auth gating not specified. | Styling library major version mismatches the SDK during build. | Choose a dependency-free token system; gate routes as in Design 3.11. |

## 3. Design

### 3.1 Layering and single source of truth

- Presentation (screens, components) reads only through hooks in `src/hooks` that call repositories.
- Application (use cases) validates input (Zod) and calls the domain module. No React or Expo imports.
- Domain (`src/domain/accounting`) is pure TypeScript with integer minor units. No SQLite, Supabase or React Native imports.
- Data: `src/data/local` (Drizzle over expo-sqlite), `src/data/remote` (Supabase RPC and queries), `src/data/sync` (pull, outbox worker, realtime listener).
- Choice: SQLite (Drizzle) is the sole store for money records, outbox and sync cursors. Justification: offline reads, transactional writes, and one place to purge or wipe. Live reactivity comes from the Drizzle `useLiveQuery` hook, which requires the database to be opened with `enableChangeListener: true` (verified).
- TanStack Query MUST NOT cache money records. It MAY wrap non-financial remote calls (invitation lookup, signed-URL requests). Reason: two caches of the same ledger diverge.
- Zustand MUST hold only UI state (active tab, filters, open sheets, theme, selected group ID). It MUST NOT hold financial records.

### 3.2 Realtime

- Use Broadcast-style notifications from the database (trigger-based fan-out to a private channel per group and per user; authorisation via RLS on `realtime.messages`; UNVERIFIED, confirm the exact API before implementation). Payload: `{ group_id, table, id, row_version, op }`. No money values in the payload.
- Channels: `group:{group_id}` for group tables; `user:{user_id}` for membership events and personal debts.
- Postgres Changes MAY be used for v1 only if Broadcast setup is blocked. Reason: Postgres Changes authorises every event per subscriber, and Supabase advises Broadcast above ~3,000 concurrent subscribers (verified).
- Clients MUST treat a Realtime event as "fetch now", never as data to apply.
- Connection state shown in UI: `Live` (channel subscribed and last pull under 60 s old), `Reconnecting`, `Offline` (no network).

### 3.3 Incremental sync protocol

- Every synced row has `server_updated_at timestamptz` (set by trigger with `clock_timestamp()`), `row_version bigint` (incremented by trigger), `deleted_at timestamptz null`.
- Hard DELETE MUST NOT be used on synced tables. Use soft delete via UPDATE so RLS applies to the change.
- Pull request: `since` = the minimum `server_updated_at` of the last applied batch minus `SYNC_OVERLAP = 60 s`. The client MUST re-read the overlap window.
- Apply rule: upsert by `id`; apply only if incoming `row_version` is greater than local. Replays are harmless.
- Overlap must exceed the longest write transaction. Write RPCs MUST complete within 10 s (enforced by timeout in the client and server statement timeout, UNVERIFIED value).
- Cursor is stored per `(user_id, group_id)` in `sync_cursor`.
- Tombstones (`deleted_at` set) are returned to clients for 90 days. If a client's cursor is older than 90 days, it MUST perform a full group resync (fetch all non-deleted rows, replace local group rows atomically).
- Periodic reconciliation: on each foreground start, compare row counts and max `row_version` per table per group; mismatch triggers full group resync.

### 3.4 Outbox state machine

Queueable offline in v1 (only these):
1. Create expense (with split inputs), create settlement, create personal debt, record repayment, add comment, upload attachment (depends on a parent record).

Online-only in v1: membership changes, invitations, role changes, ownership transfer, group settings and archive, edits and reversals of finalized expenses or settlements, attachment deletion. Reason: each has permission or conflict semantics that cannot be revalidated safely offline.

States: `pending` → `in_flight` → `acked` (row set to `sync_state='synced'`).
- `in_flight` → `retry_wait` on network error or 5xx. Backoff: 2^n seconds, capped at 300 s; maximum 8 attempts, then `failed`.
- `in_flight` → `rejected` on 4xx: validation failure, `PERMISSION_DENIED`, `MEMBERSHIP_REVOKED`, `CONFLICT`. Rejected items stay visible in an error list until the user discards them. Their payload is kept only for the user to review.
- `pending` on a removed group → `discarded` with user notice.

Ordering: FIFO per group. Attachment upload waits for its parent to be `acked`.

Idempotency: the client generates `op_id` (UUID v4). For creates, the record `id` equals `op_id`. Server table `idempotency_keys(user_id, op_id, result_hash, created_at)` with primary key `(user_id, op_id)`; a replay returns the stored result.

Revalidation: every queued op is sent through one RPC, which in one transaction checks `auth.uid()` membership status is `active`, role permits the action, the group is not archived, then applies the op. Revocation therefore fails at submit time.

### 3.5 Server-side accounting

- The RPC stores split inputs, and a trusted SQL function computes allocations by largest-remainder with the tie-break rule from spec 5.4. The client-provided allocation, if sent, is compared and rejected on mismatch.
- The SQL function and the TypeScript domain module MUST pass the same golden vectors (including `₹1,000` across 3 participants, and 1-paisa totals across 7 participants).
- Check constraints: payer totals equal expense total; allocation totals equal expense total (deferred constraint trigger).

### 3.6 Removal and purge

- Server sets `membership.status='removed'`, which RLS uses to deny reads and writes immediately (spec acceptance 6).
- On the `user:{user_id}` membership event, or on the first 401/403/empty response for a group the client holds, the client MUST: cancel in-flight ops for the group; delete `pending` and `retry_wait` outbox rows for that group (with a notice); delete all local rows with that `group_id`; delete cached attachment files; delete the group's `sync_cursor` row.
- Removed group drafts are discarded, not kept (OD-2).

### 3.7 Pending items in balances

- Rows created locally carry `sync_state` in `{pending, synced, rejected}`.
- Confirmed balances, settlement suggestions and monthly summaries MUST filter `sync_state='synced'`.
- The UI shows a separate line "Pending: +₹X / −₹Y (not yet confirmed)". Pending amounts MUST NOT change the headline net position.
- After ack, the server row arrives through pull and replaces the local row by `id`.

### 3.8 Account switching and sign-out

- Database file is per user: `splitify-<user_id>.db`. Opened only after a session exists.
- Sign-out: block if the outbox has `pending`/`retry_wait` rows, showing the count and asking for explicit discard (OD-3). Then stop Realtime, stop the sync worker, close the database, delete the database file and its `-wal`/`-shm` files, delete the SQLCipher key, clear the in-memory query cache, and call Supabase sign-out (local scope; UNVERIFIED API name).
- Account switch = sign-out wipe followed by sign-in. Outboxes MUST NOT be shared across users.
- Session expiry: keep the database and outbox; resume on re-authentication if the user ID matches; otherwise run the sign-out wipe path.

### 3.9 Encryption at rest

- Enable expo-sqlite SQLCipher through config plugin property `useSQLCipher` (default false; verified), then `npx expo prebuild`. Not available in Expo Go.
- Key: 32 random bytes generated on first run, stored in platform-secure storage (expo-secure-store). Set with `PRAGMA key` right after opening.
- Startup MUST check `PRAGMA cipher_version`. If empty, fail closed (`PRAGMA key` silently does nothing without SQLCipher; verified).

### 3.10 Local migrations

- Drizzle SQL migrations are bundled into the app; the Expo path uses `useMigrations` from `drizzle-orm/expo-sqlite/migrator` with `babel-plugin-inline-import` (verified).
- Migrations are forward-only and each runs in a transaction.
- Outbox and `sync_cursor` tables are never dropped; migrations that change them MUST copy data.
- Cache-only tables may be rebuilt by full resync.
- If the local schema version is newer than the app, block use and prompt update.

### 3.11 Auth, session and routing

- Google: native Google Sign-In package (`@react-native-google-signin/google-signin` 17.0.0), obtaining an ID token, then Supabase `signInWithIdToken` (UNVERIFIED API name; confirm against Supabase docs). Fallback: browser OAuth via `expo-auth-session` if the native package is blocked.
- Supabase client: `react-native-url-polyfill/auto` imported in the client module (verified); `persistSession: true`, `autoRefreshToken: true`, `detectSessionInUrl: false` (verified); `startAutoRefresh()` on AppState `active` and `stopAutoRefresh()` otherwise (verified).
- Storage: custom adapter over expo-secure-store with chunking for values over the SecureStore size limit (limit UNVERIFIED). The Supabase quickstart uses AsyncStorage (verified), which does not meet spec 4.1's secure-storage requirement.
- Routing: root layout shows a splash until session state is known. Protected groups (tabs, groups, add, activity, profile) MUST NOT mount without a session. Expo Router `Stack.Protected` is the expected mechanism (UNVERIFIED). SQLite is opened only inside the protected branch.
- Connection status and sync status shown in the header.

### 3.12 Version table

| Item | Version | Evidence |
|---|---|---|
| Expo SDK (target) | 58 (npm `latest` 58.1.5) | Expo changelog lists SDK 58 (Oct 15, 2026) and SDK 59 beta (Dec 16, 2026); npm dist-tags (verified) |
| React Native | 0.88.2 | `bundledNativeModules.json` on sdk-58 branch (VERIFIED) |
| React | 19.3.0 | same (VERIFIED) |
| expo-router | ~58.1.2 | same (VERIFIED) |
| expo-sqlite | ~58.0.20 | same; docs recommend ~58.0.20 (VERIFIED) |
| expo-secure-store | ~58.0.4 | same (VERIFIED) |
| expo-file-system | ~58.0.18 | same (VERIFIED) |
| expo-image-manipulator | ~58.0.16 | same (VERIFIED) |
| expo-auth-session / expo-linking | ~58.0.21 / ~58.0.18 | same (VERIFIED) |
| react-native-reanimated | 4.7.1 (bundled) | bundled JSON (VERIFIED); npm latest 4.9.0 is not bundled, do not use |
| react-native-gesture-handler | ~3.3.0 (bundled) | bundled JSON (VERIFIED); npm latest 3.5.2 not bundled |
| drizzle-orm | 0.45.4 (npm latest) | npm (VERIFIED); confirm `useLiveQuery` exists in installed version (UNVERIFIED) |
| drizzle-kit | UNVERIFIED | not checked |
| @supabase/supabase-js | 2.121.0 (npm latest) | npm (VERIFIED); RN compatibility per guide (VERIFIED) |
| @react-native-google-signin/google-signin | 17.0.0 | npm (VERIFIED); install page states Expo 54+ / RN 0.81+ (VERIFIED) |
| NativeWind | 4.2.7 (npm latest) | npm (VERIFIED); SDK 58 compatibility UNVERIFIED; not adopted |
| Zustand, TanStack Query, React Hook Form, Zod, Lucide, Jest, RNTL, Maestro | UNVERIFIED | not checked in this review |

Keep or replace decisions:
- Keep Expo SDK 58, Expo Router, Reanimated and Gesture Handler (use SDK-bundled versions). Reason: the SDK pins them.
- Keep expo-sqlite and Drizzle, add SQLCipher and `useLiveQuery`. Reason: offline ledger needs both.
- Replace "NativeWind or similar" with a token module plus `StyleSheet`. Reason: no styling dependency to version-match with the SDK.
- Keep Zustand for UI only; replace TanStack Query money caching with SQLite. Reason: C-01.
- Keep Lucide. Reason: no SDK coupling concern noted.

### 3.13 Windows Android and Mac requirements

Windows, Android (development build):
1. Install JDK 17 (Microsoft Build of OpenJDK 17: `winget install Microsoft.OpenJDK.17`); select "Set or override JAVA_HOME" (verified).
2. Install Android Studio (Standard). In SDK Manager install Android SDK Platform 37.0, Sources for Android 37.0, at least one Build-Tools version and Android Emulator (verified).
3. Set `ANDROID_HOME` to `%LOCALAPPDATA%\Android\Sdk`; add `platform-tools` to PATH; confirm `adb --version` (verified).
4. Create an emulator in Virtual Device Manager (verified).
5. `npx expo run:android` with `expo-dev-client`, or an EAS development build (verified).

Mac required for: iOS simulator and device builds; Xcode (version not stated by Expo docs; UNVERIFIED) with Command Line Tools and an iOS Simulator component (verified). Android work does not need a Mac. EAS cloud builds can produce iOS builds, but signing and simulator runs still need Apple tooling (UNVERIFIED for free-tier limits).

## 4. External facts

| Claim | Value | URL | Status |
|---|---|---|---|
| Expo SDK 58 released; SDK 59 beta listed | Oct 15, 2026; Dec 16, 2026 | https://expo.dev/changelog | VERIFIED |
| Expo npm latest tag | 58.1.5 | `npm view expo dist-tags` | VERIFIED |
| SDK 58 bundled React Native / React | 0.88.2 / 19.3.0 | https://raw.githubusercontent.com/expo/expo/sdk-58/packages/expo/bundledNativeModules.json | VERIFIED |
| SDK 58 bundled Reanimated / Gesture Handler | 4.7.1 / ~3.3.0 | same | VERIFIED |
| SDK 58 bundled expo-sqlite | ~58.0.20 | same; https://docs.expo.dev/versions/latest/sdk/sqlite/ | VERIFIED |
| expo-sqlite SQLCipher option | `useSQLCipher` config plugin, default false; needs prebuild; not Expo Go | https://docs.expo.dev/versions/latest/sdk/sqlite/ | VERIFIED |
| PRAGMA key no-op without SQLCipher; check `PRAGMA cipher_version` | as stated | https://docs.expo.dev/versions/latest/sdk/sqlite/ | VERIFIED |
| expo-sqlite change listener | `addDatabaseChangeListener`; requires `enableChangeListener: true` | https://docs.expo.dev/versions/latest/sdk/sqlite/ | VERIFIED |
| Drizzle Expo driver import | `drizzle-orm/expo-sqlite` | https://orm.drizzle.team/docs/connect-expo-sqlite | VERIFIED |
| Drizzle `useLiveQuery` | from `drizzle-orm/expo-sqlite`; needs change listeners | same | VERIFIED |
| Drizzle migrations | `useMigrations` from `drizzle-orm/expo-sqlite/migrator`; bundled with `babel-plugin-inline-import` | same | VERIFIED |
| Postgres Changes RLS | applied to INSERT/UPDATE only; not to DELETE; DELETE old record has only PK when RLS on | https://supabase.com/docs/guides/realtime/postgres-changes | VERIFIED |
| Postgres Changes DELETE filter | only with replica identity full | same | VERIFIED |
| Broadcast advised above | ~3,000 concurrent subscribers on same changes | same | VERIFIED |
| Supabase RN polyfill | `react-native-url-polyfill/auto` | https://supabase.com/docs/guides/auth/quickstarts/react-native | VERIFIED |
| Supabase RN session options | persistSession true, autoRefreshToken true, detectSessionInUrl false | same | VERIFIED |
| AppState auto refresh | startAutoRefresh on active, stopAutoRefresh otherwise | same | VERIFIED |
| Supabase RN storage in guide | AsyncStorage | same | VERIFIED |
| Google sign-in npm version | 17.0.0 | `npm view @react-native-google-signin/google-signin version` | VERIFIED |
| Google sign-in requirement | Universal Sign In package: Expo 54+, RN 0.81.0+ | https://react-native-google-signin.github.io/docs/install | VERIFIED |
| Android on Windows JDK | JDK 17 (Microsoft OpenJDK 17) | https://docs.expo.dev/get-started/set-up-your-environment/ | VERIFIED |
| Android SDK for build | Android SDK Platform 37.0 + Sources | same | VERIFIED |
| iOS requirements | Xcode from App Store, CLT, iOS Simulator; no Xcode version stated | same | VERIFIED (version UNVERIFIED) |
| Watchman | only SDK 55 and earlier | same | VERIFIED |
| supabase-js npm latest | 2.121.0 | `npm view @supabase/supabase-js version` | VERIFIED |
| drizzle-orm npm latest | 0.45.4 | `npm view drizzle-orm version` | VERIFIED |
| NativeWind npm latest | 4.2.7 | `npm view nativewind version` | VERIFIED |
| signInWithIdToken, signOut scope, Stack.Protected, SecureStore size limit, broadcast_changes RLS on realtime.messages | — | — | UNVERIFIED (not fetched) |

## 5. Open owner decisions

- OD-1 Encrypt local database (SQLCipher). Options: yes (default; costs native build, no Expo Go) or no (plaintext on device). Default: yes.
- OD-2 Removed-group drafts. Options: discard (default; privacy) or keep for 30 days. Default: discard with notice.
- OD-3 Sign-out with unsent changes. Options: block until sent, or discard after explicit confirmation (default).
- OD-4 Offline scope. Options: v1 queues only creates and comments (default); or also repayments and settlements reversal (more risk, same ledger rules). Default: default list in 3.4.
- OD-5 Email OTP. The owner's Google-only decision conflicts with spec 2.1, 4.1 and 12. Default: remove email OTP from v1 (C-13). Owner confirmation needed only if they want it back, which costs SMTP quota.

## 6. Tests that prove the resolutions

1. Cursor overlap: insert txn A (delayed commit) and B (earlier commit); client pulls between them; A is received by the next pull (C-02).
2. Version guard: replay of an older `row_version` does not overwrite a newer local row (C-02, C-11).
3. Tombstone: reversed expense on a device that missed it shows as deleted after pull; cursor older than 90 days triggers full resync (C-11).
4. Hard DELETE ban: migration check fails if a synced table has a DELETE path (C-05).
5. Realtime: removed member receives no group INSERT/UPDATE events and no DELETE primary keys after removal (C-05, acceptance 6).
6. Removal purge: removal event deletes local group rows, outbox rows and attachment cache; offline first 403 triggers the same purge (C-06).
7. Stale queued write: queued expense for a group where membership was revoked is rejected with `MEMBERSHIP_REVOKED` and not applied (acceptance 9, C-03).
8. Idempotency: same `op_id` sent twice produces one expense and one attachment row (acceptance 14).
9. Server accounting: client sends tampered allocation; RPC rejects; golden vectors pass identically in SQL and TypeScript (C-04).
10. Pending exclusion: pending expense does not change confirmed net or settlement suggestions; UI shows pending line (C-07).
11. Account switch: user A data absent after sign-out and B sign-in; database file and SecureStore key removed (C-08).
12. Sign-out guard: pending outbox blocks sign-out until explicit discard (OD-3).
13. Encryption: app refuses to open the database when `cipher_version` is empty (C-09).
14. Migration: outbox survives a migration that rebuilds cache tables; reset blocked when outbox non-empty (C-10).
15. Session persistence: session token stored only via secure adapter; no token in AsyncStorage (C-12).
16. Route gating: no protected screen or SQLite open without session (acceptance 1).

## 7. Checked and sound

- Supabase as authoritative store with RLS and server-side privileged functions (6.3, 6.4).
- Realtime as notification, with clients fetching committed rows (6.3, 12).
- Modular monolith and domain layer independence (6.2).
- Integer minor units and largest-remainder rounding (5.1, 5.4).
- Soft-delete and compensating-record approach for financial history (5.5).
- Attachments in a private bucket with metadata in PostgreSQL (4.5).
- Expo SDK 58 is the current stable line; expo-sqlite and Reanimated are compatible with it through the bundled versions (VERIFIED).
- Drizzle Expo SQLite driver and migration approach (VERIFIED).
- Supabase RN quickstart session and AppState settings (VERIFIED).
