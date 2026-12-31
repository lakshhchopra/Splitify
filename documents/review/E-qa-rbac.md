# Lens E review: test strategy and role/permission lifecycle

Spec reviewed: `d:/Github-Lakshh/Splitify/documents/Splitify_Product_Engineering_Specification.md` (v1.2). Section references (e.g. 4.2) point to that file.

## 1. Summary

The spec states the right security intent (server-enforced RBAC, immediate revocation, no destructive history edits) but leaves the permission lifecycle partly contradictory and incomplete. The matrix says only owners change admin roles, while the role model lets admins change ordinary members' roles, and admin-vs-admin rules are left "to be explicit". Owner leave, transfer, last-owner, orphaned-group, account deletion and sign-out with a pending queue are undefined. Stale-authority checks for queued writes have no commit-time algorithm. Phase exit criteria and accounting coverage/mutation thresholds are not measurable. This report resolves these with a complete permission matrix, a state model, a layered test plan, a 98-scenario acceptance catalogue and an RBAC test design. Eight owner decisions remain open, each with a default that lets implementation proceed.

## 2. Findings

Severity: critical / high / medium / low. No finding is critical, because the spec does not by itself expose data; these gaps would produce wrong authorisation if implemented literally.

| ID | Sev | Spec ref | Problem | Failure scenario | Resolution |
|---|---|---|---|---|---|
| E-01 | high | 4.2 role model vs permission matrix | Admin may "change ordinary members' roles", but the matrix says only Owner can add or demote admins. The only role change an admin could make on an ordinary member is promotion to Admin, which the matrix forbids. | An admin promotes a member to admin through a direct RPC or UI path, and the spec does not say whether the matrix or the role model wins. The RLS policy and the screen disagree. | Admins cannot change any role (matrix wins). Strike the admin clause in 4.2. Owner decision OD-1 offers the alternative of admins promoting members to Admin. |
| E-02 | high | 4.2 "Admin-vs-admin restrictions must be explicit and safe" | No admin-vs-admin rule is stated. | Admin A removes admin B, then B's removal of ordinary members is still allowed, or A demotes B while B is mid-moderation. | Admins MUST NOT remove, demote, or moderate records of any admin or the owner. Only Owner can remove or demote admins (matrix row A15/A17). |
| E-03 | high | 4.2, 2.3 | Owner leave, last-owner, ownership transfer target, owner-less groups and self-leave flow are undefined. The decision "self-leave blocked until zero balance" has no owner-specific rule. | Sole owner leaves; group has no owner; no one can archive or manage it. Or the owner leaves while still holding a non-zero balance. | See Design 3.3. Owner MUST transfer before leaving. If the owner is the last active member, the only exit is archive. A DB constraint enforces exactly one active owner per non-archived group. |
| E-04 | high | 4.1 account deletion; 4.2 retention; 6.4 | Account deletion of a user with ledger history, an owned group or open balances is not specified. The spec also requires historical records to remain. | User deletes their account; their expenses vanish and balances of others silently change, or deletion fails with no explanation. | Deletion is blocked while the user owns any non-archived group or has non-zero balances (owner decision OD-4 covers the default). Otherwise the profile is anonymised (display name replaced by a tombstone label) and ledger rows are retained. |
| E-05 | high | 4.1 sign-out and session expiry; 6.3 | Sign-out with pending outbox items and the cached SQLite group data is not specified. "Never expose group data while signed out" is not enforced for the local cache. | Shared phone: user A signs out, user B signs in and reads A's cached group data from SQLite, or A's queued writes are replayed under B's session. | On sign-out, the client MUST wipe group tables, attachment caches and outbox rows of the signed-out user, after showing a blocking list of unsent items. Outbox rows are keyed by user ID and are never replayed for another user. |
| E-06 | high | 6.3 "On reconnect, revalidate membership"; 11.9 | No algorithm for "revalidate". Membership is checked at enqueue time, reconnect time, or not at all, and the race between reconnect and removal is open. | Member queues an expense offline; admin removes the member; member reconnects. The queue checks at reconnect and the expense commits in the window before the removal commit. | Authority is checked only at commit, inside the server RPC transaction (see Design 3.5). Every queued op carries `group_id`, `actor_id`, `idempotency_key` and `expected_version`. Rejected ops get a typed code and stay visible to the user; they are never silently dropped. |
| E-07 | medium | 4.2 invitations; 8 `group_invitations` | Invitation states are not defined. The member enum lacks join approval (2.1 promises it). Token TTL, use limits and email binding are not specified. User lookup by email leaks account existence. | Link is used by a second person after the first accepts; revoked link still accepted; email lookup reveals whether an address has an account. | Invitation states, token rules and lookup privacy are fixed in Design 3.4. Membership enum is extended with `pending_approval`. |
| E-08 | medium | 4.2 matrix row "Edit or reverse own transaction ... subject to audit rules"; row "Edit/moderate another member's transaction" | "Subject to audit rules" is undefined. The spec does not say whether admins may alter owner-authored records. | Admin edits the owner's expense amount to shift a balance. Or a member silently edits a finalized expense after a settlement referenced it. | Finalized records change only by revision or reversal with a mandatory reason and an `audit_events` row. Admins MUST NOT edit or reverse owner-authored records (OD-3 default). Members may revise their own finalized expense (see OD-7). |
| E-09 | medium | 4.6 settlement reversal | Who may reverse a settlement is not stated. | Any member reverses a settlement between two others. | Reversal is allowed for the recording actor, the payer, the payee, an admin, or the owner, with a reason. Admins cannot reverse a settlement they are not a party to unless it was recorded by an owner-authored or admin-authored action (OD-8). |
| E-10 | medium | 4.2 immediate revocation; owner decision "personal debts visible to both parties" | Removal scope is ambiguous: group access is revoked, but personal debts between two people are not group data. The spec does not say whether a removed member keeps personal debts linked to the group. | Removed member still sees group-linked expense in a personal-debt view. | Group revocation applies to every group-scoped row (groups, members, expenses, settlements, attachments, comments, audit). Personal debts are not group-scoped and remain visible to both parties by owner decision. A personal debt MUST NOT be created with a group ID in v1. |
| E-11 | medium | 4.3 idempotency keys; 6.3 conflict detection; 8 | No schema, key scope or TTL for idempotency keys. No optimistic concurrency column is named. Tests 11.4, 11.7 and 11.14 cannot be designed without them. | Retry after timeout creates a second expense because the key is per-screen, not per-user. Two admins edit the same expense; last write wins silently. | `idempotency_keys` table with unique `(actor_id, key)`, 30-day TTL, stored `request_hash` and `result_ref`. `version` integer column on `groups`, `group_members`, `expenses`, `settlements`, `attachments`; updates use `WHERE version = expected`. |
| E-12 | medium | 9 phase exit criteria | Exit criteria are not measurable (see Section 6.2 rewrites). | Phase 2 is declared done with one device tested and no latency measured. | Each exit criterion is replaced by a numeric or binary gate in Section 6.2. |
| E-13 | medium | 5; 9 Phase 3 "exhaustive unit/property tests" | No coverage or mutation threshold for the accounting module. | Engine ships with 60% branch coverage and surviving mutants in the rounding tie-break. | Domain/accounting coverage thresholds and mutation thresholds are set in Section 6.5. |
| E-14 | low | 1 Platforms: Android and iOS; 9 Phase 7 "supported Android and iOS devices" | Owner decision is Android first for a private circle, but Phase 7 requires iOS devices. | Release is blocked waiting for iOS devices that the owner does not have. | Phase 7 release gate requires Android only for v1. iOS becomes a gate only if the owner later adds it (OD-9). |
| E-15 | low | 3.4 and 4.2 membership enum | "Archived" member is used in 3.4 and 4.2 but is not a status; `left`, `removed` are. | Implementer adds an `archived` member status, causing a third non-active state with unclear access rules. | Member status enum is exactly `invited`, `pending_approval`, `active`, `left`, `removed`. "Archived" refers to the group, not the member. |

## 3. Design

### 3.1 States

Membership status (`group_members.status`): `invited`, `pending_approval`, `active`, `left`, `removed`.

Only `active` grants read or write access. `invited` and `pending_approval` grant no group data, not even the group name. `left` and `removed` grant no group data after the commit, but the rows remain for the ledger.

Roles (`group_members.role`): `owner`, `admin`, `member`. Exactly one active owner per non-archived group.

Invitation status (`group_invitations.status`): `pending`, `accepted`, `declined`, `revoked`, `expired`, `exhausted`. Only `pending` can be accepted.

Group status: `active`, `archived`. There is no delete state (2.3, 4.2).

Session states: `signed_out`, `authenticated`, `expired`. An expired session is treated as signed out for all server calls.

### 3.2 Complete permission matrix

Columns: Owner (O), Admin (A), Member (M), invited or pending_approval (I), left or removed (X), non-member (N), signed-out (S). Y = allowed. N = denied. C = conditional, see footnotes. Every cell MUST be enforced by RLS or a server RPC and MUST be generated from one TypeScript table in `src/domain/policies/` (the mobile client reads the same table only to hide controls).

| ID | Action | O | A | M | I | X | N | S |
|---|---|---|---|---|---|---|---|---|
| A1 | Read group, members, expenses, settlements, balances, attachments metadata | Y | Y | Y | N | N | N | N |
| A2 | Read archived group (read-only) | Y | Y | Y | N | N | N | N |
| A3 | Create expense, settlement, comment, attachment in active group | Y | Y | Y | N | N | N | N |
| A4 | Edit own draft expense | Y | Y | Y | N | N | N | N |
| A5 | Revise own finalized expense (new revision, reason required) | C1 | C1 | C1 | N | N | N | N |
| A6 | Reverse own expense or settlement (compensating record, reason) | C1 | C1 | C1 | N | N | N | N |
| A7 | Revise or reverse another member's transaction | Y | C2 | N | N | N | N | N |
| A8 | Delete own attachment (tombstone) | Y | Y | Y | N | N | N | N |
| A9 | Delete another member's attachment | Y | C2 | N | N | N | N | N |
| A10 | Edit group settings (name, description, currency, icon, cycle) | Y | Y | N | N | N | N | N |
| A11 | Archive or unarchive group | Y | N | N | N | N | N | N |
| A12 | Create or revoke invitation | Y | Y | N | N | N | N | N |
| A13 | Approve or reject join request (`pending_approval`) | Y | Y | N | N | N | N | N |
| A14 | Remove an ordinary member (role `member`) with reason | Y | Y | N | N | N | N | N |
| A15 | Remove an admin | Y | N | N | N | N | N | N |
| A16 | Promote member to admin | C3 | N | N | N | N | N | N |
| A17 | Demote admin to member | Y | N | N | N | N | N | N |
| A18 | Transfer ownership to an active admin or member | Y | N | N | N | N | N | N |
| A19 | Leave group (self) | C4 | C4 | C4 | N | N | N | N |
| A20 | Delete group | N | N | N | N | N | N | N |
| A21 | View audit log for group | Y | Y | N | N | N | N | N |
| A22 | Export group data (CSV, backup) | Y | Y | Y | N | N | N | N |
| A23 | Accept invitation token | N | N | N | Y (own invite only) | N | Y (valid token) | N |
| A24 | Request own account deletion | C5 | C5 | C5 | C5 | C5 | Y | N |

Footnotes:
- C1: the actor is the author of the transaction, the transaction is not already reversed, and the group is active.
- C2: the target transaction or attachment was not authored by an owner, and was not authored by an admin other than the actor (E-02). Admins MUST NOT act on owner-authored or admin-authored records other than their own.
- C3: only if OD-1 chooses "admins may promote members". Default: N.
- C4: `active` and zero net balance in the group. For owner: also requires ownership transfer first, or the group is archived. An owner who is the last active member MUST archive instead.
- C5: allowed only when the user owns no non-archived group and has zero outstanding personal and group balances (OD-4). Otherwise the request is rejected with `ACCOUNT_DELETE_BLOCKED` and the reasons are listed.
- Any action on an archived group is denied except A2, A11, A21, A22, and A19 (leave).

Role-change and removal invariants (enforced in DB, not only in RPC):
- I-1: exactly one `owner` with `status = 'active'` per non-archived group (partial unique index plus a deferred constraint trigger).
- I-2: an actor cannot change their own role (self-promotion and self-demotion are denied).
- I-3: the target's role must be strictly below the actor's role for A14 (`member` only) and A17 (`admin` only, actor `owner`).
- I-4: an owner cannot be removed, demoted or left while they are the owner (must transfer first).
- I-5: any role or status change writes an `audit_events` row in the same transaction.

### 3.3 Owner transfer, last-owner and orphaned-group rules

- Transfer (A18): single transaction. Requires confirmation UI (typed group name or explicit checkbox), an optional reason, and the target's `status = 'active'`. The old owner becomes `admin` (default; OD-2 may change this). The new owner becomes `owner`. Both rows' versions increment. The `audit_events` row records both user IDs.
- Owner leave: blocked (`OWNER_MUST_TRANSFER`). The UI offers transfer or archive.
- Last active member: owner MUST archive, not leave. Archived groups keep their ledger (2.3, 4.2).
- Orphan prevention: there is no path that leaves a non-archived group with zero active owners. If a bug or manual DB action produces one, the group is read-only until an operator restores an owner, and the restore is audited. This is a manual procedure, documented in the runbook (no automatic promotion of an admin).

### 3.4 Invitation rules

- Token: 256-bit random, base64url. The database stores only `SHA-256(token)`. The token is shown once in the link or QR. Tokens are never logged.
- Link invitations: `expires_at` default 7 days, `max_uses` default 10, revocable by owner or admin (A12). Each acceptance increments `uses`; at `uses = max_uses` the status becomes `exhausted`.
- Email- or user-bound invitations: single-use, bound to a normalised email, accepted only by an authenticated user whose verified email matches. Status `accepted` on first success.
- Join approval (`pending_approval`): a link join creates a membership row with `pending_approval` if the group has approval on; an owner or admin approves (A13). Approval is not automatic.
- Acceptance is an RPC (`accept_invitation(token)`) that locks the invitation row `FOR UPDATE`, checks status, expiry, uses, and that the target is not `left` or `removed` for this group (a removed user needs a new invitation from an admin or owner, and that re-invite is audited).
- Lookup: user lookup by email MUST return the same response shape whether or not the account exists and MUST be rate-limited per actor (E-07). Lookup creates an invitation only; it does not reveal group membership.
- Rate limits: invitation creation 20 per actor per hour; accept attempts 10 per IP per 15 minutes (values are design defaults, see OD-6).

### 3.5 Stale authority and queued writes

Every outbox op stores: `op_id`, `user_id`, `group_id`, `op_type`, `payload_hash`, `idempotency_key`, `expected_version` (of the target row when the draft was created), `enqueued_at`. Enqueue-time checks are advisory only.

At commit, the server RPC MUST, in one transaction:
1. Resolve `auth.uid()` from the JWT (never from the payload).
2. Lock the caller's `group_members` row `FOR UPDATE`; require `status = 'active'` and the role needed for the action (matrix row).
3. Reject if group `status = 'archived'` for writes.
4. Check idempotency key: same key and same `request_hash` returns the stored result; same key with different hash returns `IDEMPOTENCY_CONFLICT`.
5. Check `expected_version` against the target row; mismatch returns `VERSION_CONFLICT` and writes nothing.
6. Write, bump versions, write `audit_events`, record the idempotency result, commit.

Client result codes: `NOT_MEMBER`, `ROLE_INSUFFICIENT`, `GROUP_ARCHIVED`, `VERSION_CONFLICT`, `IDEMPOTENCY_CONFLICT`, `SESSION_EXPIRED`. Each rejected op is kept with status `rejected` and shown to the user with the reason. Retry is allowed only for `SESSION_EXPIRED` and network errors. The client MUST NOT retry `NOT_MEMBER` or `ROLE_INSUFFICIENT` automatically.

### 3.6 Sign-out and local data

- Sign-out MUST show unsent item count. Cancel keeps the session. Confirm wipes group tables, attachment cache, drafts and outbox rows for that user. Drafts are kept only if the session expired (not if the user chose sign-out), as the spec requires (4.1), and drafts are encrypted at rest with the platform secure store key.
- Realtime subscriptions are torn down on sign-out and on membership change.

## 4. External facts

| Claim | Value | URL | Status |
|---|---|---|---|
| Supabase Free: Realtime concurrent connections | 200 | https://supabase.com/pricing and https://supabase.com/docs/guides/realtime/limits | VERIFIED |
| Supabase Free: Realtime messages per month | 2 million included | https://supabase.com/pricing | VERIFIED |
| Supabase Free: Realtime messages per second | 100 | https://supabase.com/docs/guides/realtime/limits | VERIFIED |
| Supabase Free: channel joins per second | 100 | https://supabase.com/docs/guides/realtime/limits | VERIFIED |
| Supabase Realtime payload size: broadcast / Postgres changes | 256 KB / 1,024 KB | https://supabase.com/docs/guides/realtime/limits | VERIFIED |
| Supabase Free: MAU / database / file storage / egress | 50,000 / 500 MB / 1 GB / 5 GB | https://supabase.com/pricing | VERIFIED |
| Supabase Free: maximum file upload size | 50 MB | https://supabase.com/pricing | VERIFIED |
| Supabase Free: project pauses after inactivity | after 1 week | https://supabase.com/pricing | VERIFIED |
| Supabase Free: daily backups | not included | https://supabase.com/pricing | VERIFIED |
| Supabase Auth: built-in email provider limit | 2 emails per hour on every plan; configurable with custom SMTP or Send Email hook | https://supabase.com/docs/guides/auth/rate-limits | VERIFIED |
| Supabase Auth: OTP/magic-link request limit | 30 requests per 5 minutes per IP (burst 30) | https://supabase.com/docs/guides/auth/rate-limits | VERIFIED |
| Supabase Auth: OTP/magic-link per-user window | 60 seconds | https://supabase.com/docs/guides/auth/rate-limits | VERIFIED |
| Expo Build (formerly EAS Build) free quota | about 30 low-priority builds per month, up to 15 iOS (2023 changelog); reset monthly; no overage on Free | https://expo.dev/changelog/2023-08-01-eas-free-plan-limits.md | UNVERIFIED (current figure not confirmed; the docs page returned 404 when fetched; check https://expo.dev/pricing before relying on it) |

## 5. Open owner decisions

- OD-1 Role changes. Options: (a) owners only, matches matrix (default); (b) admins may promote members to admin, never demote or remove admins. Default: (a). Affects A16 and C3.
- OD-2 Transfer ownership. Options: (a) immediate on confirm, old owner becomes admin (default); (b) target must accept within 7 days; (c) old owner becomes member. Default: (a).
- OD-3 Admin moderation of owner records. Options: (a) admins cannot touch owner-authored records (default); (b) admins can revise with reason. Default: (a).
- OD-4 Account deletion. Options: (a) block while owning a non-archived group or having non-zero balances, then anonymise profile and keep ledger (default); (b) hard delete with ledger rows re-attributed to a tombstone user. Note: the India data-protection regime may affect this choice; owner should confirm with counsel before launch. Default: (a).
- OD-5 Removed-member history view. Options: (a) removed members see nothing of the group after removal (default); (b) they keep read-only access to expenses they took part in. Default: (a).
- OD-6 Invitation defaults. Link: 7 days and 10 uses; email invite: single-use, 7 days. Options: keep or change values. Default: as stated.
- OD-7 Own-expense revision window. Options: (a) revisions allowed at any time, each visible in history (default); (b) revisions only before any settlement references the expense; (c) 24-hour window. Default: (a).
- OD-8 Settlement reversal authority. Options: (a) recorder, payer, payee, admin or owner (default); (b) recorder or owner only. Default: (a).
- OD-9 Platform scope. Options: (a) Android only for v1 release gate (default); (b) Android and iOS. Default: (a).
- OD-10 Sign-out with unsent items. Options: (a) block until user discards or syncs (default); (b) discard silently. Default: (a).

## 6. Tests that prove the resolutions

### 6.1 Test layer map

| Layer | Tooling | What it covers | Runs in |
|---|---|---|---|
| Unit | Jest, pure TypeScript | Money, split math, rounding, validation, policy table lookups | Every commit |
| Property | fast-check (UNVERIFIED for this repo, not installed) | Accounting invariants and permutation properties | Every commit, 1,000 runs; nightly 100,000 |
| Database RLS/RPC | pgTAP on local Supabase CLI (UNVERIFIED Docker availability) | Every matrix cell, invariants I-1 to I-5, idempotency, version checks | Every commit touching `supabase/` |
| Integration | Jest against local Supabase, outbox and Realtime | Outbox replay, reconnect, membership revocation, sync | Pull requests |
| E2E | Maestro on Android emulator | Sign-in gate, invitation flow, add expense, offline queue, removal | Nightly and release candidate |
| Security | Scripted cross-group and signed-URL probes | Attachment URL leakage, cross-group reads, service-role absence in bundle | Pull requests |

### 6.2 Phase exit criteria rewritten as measurable

- Phase 0: "Approved schema" becomes: every table in section 8 has a migration, RLS enabled, and a reviewed entry in the RBAC matrix. "Passing accounting spike tests" becomes: 100% of spike unit tests pass and property tests pass 10,000 runs with zero counterexamples.
- Phase 1: "App starts" becomes: cold start on the reference Android emulator under 3 seconds to the auth gate. "Unauthenticated users cannot access protected features" becomes: E2E flows 1.x all pass, and A1 through A22 return denied for S state. "Baseline CI checks pass" becomes: lint, typecheck, unit and format jobs all green on the default branch.
- Phase 2: "Changes appear on other devices after server commit" becomes: p95 under 3 seconds from commit to a second device rendering the change, over 50 trials on Wi-Fi. Every matrix row A1 to A24 has a passing pgTAP case. Removed-member revocation: zero successful reads or writes from a removed session in 20 trials, including a queued write.
- Phase 3: "Accounting invariants pass" becomes: all invariants in 6.4 pass, property tests 10,000 runs with no counterexample, and the coverage and mutation thresholds in 6.5 are met.
- Phase 4: "Reconcile independently and together" becomes: for a fixture set of 50 relationships, group balance plus personal-debt balance equals the combined total with zero difference, and no expense appears in personal-debt totals.
- Phase 5: "Recurring generation is idempotent" becomes: running generation 5 times for the same template and month produces exactly one occurrence per due date; historical occurrences have zero diffs after a template edit.
- Phase 6: "Notes and images work securely" becomes: all attachment scenarios in Section 6.3 pass; zero signed URLs issued to a non-active member in the security probe; zero duplicate expenses or attachments in 100 forced-retry trials.
- Phase 7: "Release checklist passes on supported devices" becomes: E2E smoke suite passes on the Android emulator and on one physical Android device (OD-9). Backup restore round-trip yields identical ledger totals.

### 6.3 Acceptance catalogue (98 scenarios)

Format: ID | Layer | Preconditions | Steps | Expected. Users are named by role (O owner, A admin, M member, X removed, N non-member). Times are for a group with three active members unless stated.

Authentication (E-AUTH)
- E-AUTH-01 | E2E | Fresh install | Launch app | Auth gate shown; no tabs reachable.
- E-AUTH-02 | E2E | Signed out | Attempt deep link to group | Redirected to auth; no group data rendered.
- E-AUTH-03 | E2E | Google test account | Complete Google sign-in | Session stored in secure store; Home loads.
- E-AUTH-04 | E2E | Email OTP enabled | Request OTP, enter code | Session established; wrong code shows error; no session created.
- E-AUTH-05 | I | OTP requested 31 times in 5 min from one IP | Send request | Rate-limited response; no email sent after limit.
- E-AUTH-06 | I | Expired access token, valid refresh | Call group read | Refresh succeeds transparently.
- E-AUTH-07 | I | Refresh token revoked | Call group read | `SESSION_EXPIRED`; drafts retained; returned to auth.
- E-AUTH-08 | E2E | Signed-in with 2 unsent items | Choose sign-out, then cancel | Session kept; items intact.
- E-AUTH-09 | E2E | Signed-in with 2 unsent items | Sign-out, confirm discard | Group tables, cache and outbox rows for user cleared.
- E-AUTH-10 | E2E | User A signed out, user B signs in on same device | Open Groups | Only B's groups visible; no A rows in SQLite.

RBAC matrix (E-RBAC, generated from policy table)
- E-RBAC-01 | DB | Group with O, A, M, X, N | Each row A1 for each state | Result equals matrix cell.
- E-RBAC-02 | DB | Same | Each row A2 (archived group) | Only O, A, M allowed reads; writes denied.
- E-RBAC-03 | DB | Same | A3 for each active role | Allowed for O, A, M; denied for I, X, N, S.
- E-RBAC-04 | DB | M authored expense E | M revises E (A5) | Allowed; new revision row; original unchanged.
- E-RBAC-05 | DB | M authored E, E reversed | M revises E | Denied (C1).
- E-RBAC-06 | DB | M authored E | Another M tries A7 | Denied.
- E-RBAC-07 | DB | A and O-authored E | A revises O's E (A7, C2) | Denied; O's E unchanged.
- E-RBAC-08 | DB | A and M-authored E | A revises M's E | Allowed with reason; audit row written.
- E-RBAC-09 | DB | A and another A | A removes other A (A15) | Denied.
- E-RBAC-10 | DB | A and M | A removes M (A14) with reason | Allowed; membership `removed`; audit row.
- E-RBAC-11 | DB | A and M | A promotes M (A16, OD-1 default) | Denied; no row change.
- E-RBAC-12 | DB | O and M | O promotes M to A | Allowed; audit row.
- E-RBAC-13 | DB | O and A | O demotes A to M (A17) | Allowed; audit row.
- E-RBAC-14 | DB | O and A | Caller sets own role to O (I-2) | Denied.
- E-RBAC-15 | DB | O and A | A tries to change group name (A10) | Denied.
- E-RBAC-16 | DB | O and M | M tries to create invitation (A12) | Denied.
- E-RBAC-17 | DB | O and M | M tries to archive group (A11) | Denied.
- E-RBAC-18 | DB | O and A | A archives group | Denied (A11 owner only).
- E-RBAC-19 | DB | Group | Any actor deletes group via direct SQL on `groups` | Denied; no DELETE policy exists.
- E-RBAC-20 | DB | O and A | Caller queries audit log (A21) | A allowed; M denied; X denied.

Invitations (E-INV)
- E-INV-01 | DB | O creates link invite | N accepts valid token | Membership `active`; invitation `uses` 1; audit row.
- E-INV-02 | DB | Link with max_uses 1 | Two accepts in parallel | Exactly one succeeds; other returns `exhausted`.
- E-INV-03 | DB | Link expired (`expires_at` past) | Accept | Denied `INVITE_EXPIRED`.
- E-INV-04 | DB | Link revoked | Accept | Denied `INVITE_REVOKED`.
- E-INV-05 | DB | Token stored as hash | Read `group_invitations` as O | No plaintext token column value present; token hash compared.
- E-INV-06 | DB | Email-bound invite for x@example.test | Accept as other verified email | Denied; invitation stays `pending`.
- E-INV-07 | I | Approval on | N joins via link | Membership `pending_approval`; no group data readable.
- E-INV-08 | DB | Pending approval | M approves | Denied (A13 owner or admin only).
- E-INV-09 | DB | Pending approval | A rejects | Membership removed from pending; audit row.
- E-INV-10 | DB | X (removed) holds old link | Accept | Denied unless a new invite was issued after removal.
- E-INV-11 | S | Email lookup for existing and non-existing address | Compare responses | Identical shape and timing bucket.
- E-INV-12 | I | 21 invitation creations in one hour by A | 21st call | Rate-limited.
- E-INV-13 | I | 11 accept attempts from one IP in 15 min | 11th call | Rate-limited.
- E-INV-14 | E2E | N opens invite link on Android | Sign in then accept | Group visible only after acceptance.
- E-INV-15 | DB | Invitation exhausted | Revoke | Status unchanged; no error to accepting user.

Ownership and lifecycle (E-OWN)
- E-OWN-01 | DB | O and A and M | O transfers to M (A18) | Old O becomes A; M becomes O; exactly one owner (I-1).
- E-OWN-02 | DB | Same | A attempts transfer | Denied.
- E-OWN-03 | DB | Same | M attempts transfer | Denied.
- E-OWN-04 | DB | Transfer target is X | Transfer | Denied (target must be active).
- E-OWN-05 | DB | O with M, non-zero M balance | O leaves (A19) | Denied `OWNER_MUST_TRANSFER`.
- E-OWN-06 | DB | O is sole active member | O leaves | Denied; archive offered.
- E-OWN-07 | DB | M with zero balance | M leaves | Membership `left`; ledger rows retained.
- E-OWN-08 | DB | M with non-zero balance | M leaves | Denied with balance reason.
- E-OWN-09 | DB | Attempt to write a second active owner row | Insert | Constraint violation.
- E-OWN-10 | DB | Archived group | M tries A3 | Denied `GROUP_ARCHIVED`; A2 still allowed.
- E-OWN-11 | DB | O owns group with balances | Account delete (A24) | Denied `ACCOUNT_DELETE_BLOCKED`, reasons listed.
- E-OWN-12 | DB | O owns no groups, zero balances | Account delete | Profile anonymised; ledger rows keep tombstone label; no rows deleted.
- E-OWN-13 | DB | M removed (X) | M reads group expenses | Denied; personal debts with same person still visible (E-10).
- E-OWN-14 | I | O archives group | Other devices open | Read-only state shown within p95 3 s.

Accounting engine (E-ACC; unit and property)
- E-ACC-01 | U | Expense 1000.00 INR, three equal participants | Split | Shares 33333+33333+33334 paise; sum equals total.
- E-ACC-02 | U | Exact split with sum mismatch by 1 paisa | Validate | Rejected with `SPLIT_SUM_MISMATCH`.
- E-ACC-03 | U | Percentages 33.33, 33.33, 33.34 | Validate | Accepted; 100.00 exactly at precision 2.
- E-ACC-04 | U | Percentages 33, 33, 33 | Validate | Rejected.
- E-ACC-05 | U | Share weights 1, 2, 0 | Validate | Rejected (must be positive).
- E-ACC-06 | U | Custom split: equal plus adjustments summing to zero | Split | Each share = equal share + adjustment; sum equals total.
- E-ACC-07 | U | Payers A 1500, B 900, C 600; total 3000 | Compute nets | Matches spec 5.2 table: +500, -100, -400 minus share distribution.
- E-ACC-08 | U | Payer not in participants | Compute | Payer's net equals paid amount; no share.
- E-ACC-09 | U | Total of payers differs from total by 1 paisa | Validate | Rejected.
- E-ACC-10 | U | Amount 0.01 INR split among 3 | Split | Largest remainder gives 1 paisa to first stable ID; sum 1.
- E-ACC-11 | P | Random totals (0 to 10^12 paise), 1 to 50 participants | Split any method | Sum of shares equals total; each share non-negative; deterministic on re-run.
- E-ACC-12 | P | Random permutation of participant input order | Split | Same allocation per participant ID (order independence).
- E-ACC-13 | P | Random expense sets | Sum of group nets | Equals zero exactly.
- E-ACC-14 | P | Random expense and settlement sequences | Rebuild balance from events vs cached | Identical.
- E-ACC-15 | U | Refund adjustment of 200 on 1000 expense | Apply | Net changes by refund type only; original expense unchanged.
- E-ACC-16 | U | Expense in INR and USD | Sum without conversion | Rejected `CURRENCY_MISMATCH`.
- E-ACC-17 | U | Expense edited after partial settlement | Revise | Revision creates delta; settlement unchanged; outstanding recalculated.
- E-ACC-18 | U | Circular debts A→B→C→A of 100 each | Simplify suggestions | Zero suggested transfers; originals unchanged.

Debts and settlements (E-DEBT)
- E-DEBT-01 | U | A lends 500 to B | Record | Receivable for A, payable for B; not in expense totals.
- E-DEBT-02 | U | Partial repayment 200 | Record | Outstanding 300.
- E-DEBT-03 | U | Repayment 400 with outstanding 300 | Record | Rejected `OVERPAYMENT` unless credit flow chosen.
- E-DEBT-04 | U | Full repayment | Record | Outstanding 0; status closed.
- E-DEBT-05 | U | Repayment reversal with reason | Reverse | Compensating row; outstanding restored.
- E-DEBT-06 | I | Personal debt between A and B | Analytics expense totals | Loan absent from consumption totals.
- E-DEBT-07 | I | Two debtors owe one creditor | Suggestions | Two transfers summing to totals.
- E-DEBT-08 | I | Settlement recorded twice with same idempotency key | Submit twice | One record; second returns stored result.

Recurrence (E-REC)
- E-REC-01 | I | Monthly template due day 5 | Generate for month | One occurrence with unique key.
- E-REC-02 | I | Same | Retry generation 5 times | Still one occurrence.
- E-REC-03 | I | Template amount changed | Edit template | Past occurrences unchanged; future uses new amount.
- E-REC-04 | I | Occurrence skipped | Run generation | No row for skipped date; skip recorded in audit.
- E-REC-05 | I | Template paused then resumed | Generation over pause window | No occurrences in pause; resume generates from next due date.

Attachments (E-ATT)
- E-ATT-01 | I | A active, uploads to own expense | Upload | Object in private bucket; metadata row `uploaded`.
- E-ATT-02 | I | X tries signed URL for attachment | Request | Denied; no URL issued.
- E-ATT-03 | I | M requests signed URL after removal, URL minted before removal | Download within TTL | Denied at re-check.
- E-ATT-04 | I | Upload with JPEG renamed to .png | Server validate | Rejected by content sniffing.
- E-ATT-05 | I | 6 MB compressed image | Upload | Rejected at app limit 5 MB.
- E-ATT-06 | I | Upload fails mid-way | Retry 3 times | Single object; UI shows failed then uploaded; no false success.
- E-ATT-07 | I | Attachment on payment screenshot | Read transaction | Labelled user-supplied; not verified.
- E-ATT-08 | I | Delete attachment as M (own) | Delete | Metadata tombstoned; object removed per retention; audit row.
- E-ATT-09 | S | Bucket policy probe with anonymous key | List and get objects | Denied.
- E-ATT-10 | S | Signed URL copied and shared | Use after TTL | Expired and denied.

Sync, concurrency and idempotency (E-SYNC)
- E-SYNC-01 | I | Two members add expenses concurrently | Both commit | Two rows; no loss; no duplicates.
- E-SYNC-02 | I | Two admins edit same expense with same expected_version | Both submit | One succeeds; other `VERSION_CONFLICT`; no silent overwrite.
- E-SYNC-03 | I | M offline with queued expense | Admin removes M; M reconnects | Op rejected `NOT_MEMBER`; not committed; shown to user.
- E-SYNC-04 | I | M offline with queued expense; M still active | Reconnect | Committed once; outbox row cleared.
- E-SYNC-05 | I | Commit timeout after server commit | Client retries with same key | Stored result returned; one row.
- E-SYNC-06 | I | Same key, different payload | Submit | `IDEMPOTENCY_CONFLICT`; no write.
- E-SYNC-07 | I | Realtime event lost (socket drop) | Reconnect | Client refetches; state equals server.
- E-SYNC-08 | I | Realtime event received for group M cannot read | Subscribe | No event payload delivered; no fetch succeeds.
- E-SYNC-09 | E2E | Device A adds expense | Device B open | Appears within p95 3 s.
- E-SYNC-10 | I | Outbox op for user A under user B session | Replay | Not replayed; purged on sign-out.

Backup and restore (E-BKP)
- E-BKP-01 | I | Export group data | Inspect file | Contains schema version and timestamp; no tokens or secrets.
- E-BKP-02 | I | Backup with schema version 0 | Restore | Rejected with version message; no writes.
- E-BKP-03 | I | Restore preview on existing group | Confirm | Shows diff; overwrite only after explicit confirmation.

Total: 98 scenarios.

### 6.4 RBAC test matrix design

- Source of truth: one TypeScript table `policy.ts` with rows A1 to A24 and columns for the seven actor states. The table is serialised to JSON once and read by both pgTAP and Jest.
- The pgTAP runner iterates every (state, action) pair: 7 × 24 = 168 cases, plus fixture variants for C1 to C5 (author, reversed, archived, balance zero, sole member). Each case asserts allowed or denied and, for denied, the error code.
- Drift guard: a test fails if the SQL policy list (from `pg_policies`) or RPC list does not match the JSON table.
- Negative tests run as each role with the anon key and with an expired JWT.
- Invariant tests I-1 to I-5 run inside transactions and roll back.

### 6.5 Coverage and mutation thresholds (accounting module, `src/domain/accounting/` and `src/domain/policies/`)

- Line coverage: at least 98%. Branch coverage: at least 95%. Enforced in CI; build fails below threshold.
- Mutation score: at least 85% (mutation tool to be chosen; StrykerJS is a candidate, UNVERIFIED for this repo). Surviving mutants in rounding, sign convention, and policy checks must be triaged, and each survivor either killed or documented.
- Property runs: 1,000 per commit, 100,000 nightly.
- Any change to accounting code requires its own unit and property case (spec 10.14).

### 6.6 Test environment and CI notes

- Local Supabase and pgTAP require Docker; CI needs a runner that supports Docker and an Android emulator for Maestro. Free runner minutes for private repositories are limited, so the E2E suite runs nightly and on release candidates, not per commit. (UNVERIFIED for current runner limits.)
- Fixtures use only synthetic users and addresses in the `.test` domain. No real emails, tokens or payment data are used in tests.

## 7. Checked and sound

- Money as integer minor units with ISO currency codes (5.1). Matches the test plan E-ACC-01 and E-ACC-16.
- Largest-remainder allocation with stable participant ID ordering (5.4). Testable as E-ACC-10 to E-ACC-12.
- Settlements reversed with compensating records; finalized history not deleted (4.6, 5.5). Tested by E-DEBT-05 and E-ACC-15.
- Payers and participants independent (3.3). Covered by E-ACC-08.
- Realtime used only as a change notification, with clients refetching committed rows (6.3). Covered by E-SYNC-07 and E-SYNC-08.
- Attachments in a private bucket with signed URLs after authorisation (4.5). Covered by E-ATT-02, E-ATT-03, E-ATT-09, E-ATT-10.
- Payment screenshots are user-supplied only (4.5, 4.6). Covered by E-ATT-07.
- No service-role key in the client (6.4). Add a bundle scan to the security probe.
- Recurring occurrences use a unique occurrence key (4.7). Covered by E-REC-02.
- One active owner rule exists in 4.2. Sound in intent; made enforceable by I-1.
