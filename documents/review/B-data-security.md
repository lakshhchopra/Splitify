# Lens B review: data model, RLS, server functions, security and privacy

Scope: Splitify Product & Engineering Specification v1.2 (`documents/Splitify_Product_Engineering_Specification.md`). Owner decisions treated as fixed: Google-only sign-in in v1, everyone in any record has an account, no paid domain, self-leave blocked until zero balance, groups archive only, personal debts visible to both parties, settlements count immediately and reverse with a reason, direct debts by default.

## 1. Summary

The spec states the right principles (RLS plus server-side checks, integer minor units, append-only history) but leaves the enforcement mechanics open. The three most serious gaps are: (a) the spec still allows name-only participants and email OTP, which contradict the owner's account-only decision; (b) nothing stops an authenticated client from writing financial rows directly through the public API, so accounting invariants would be bypassed; (c) the signed-URL model cannot meet "removed member loses access immediately" without a short TTL and a stated residual window. Also missing: an account-deletion design (Google Play requires in-app deletion plus a web link), an iOS login decision (Apple guideline 4.8), and any DPDP Act 2023 / Rules 2025 obligations. This report supplies the schema, RLS matrix, RPC catalogue, invitation and attachment designs, and a STRIDE table.

## 2. Findings

Severity: critical / high / medium / low. "Spec" refers to section numbers in v1.2.

| ID | Sev | Spec ref | Problem | Failure scenario | Resolution |
|---|---|---|---|---|---|
| B-01 | critical | 2.1, 4.2, 8, 12 | Spec allows "add people manually by name" and name-only snapshots. This contradicts the owner decision that everyone in any record has an account. | A user records a shared expense for "Ravi" who never signs up. Ravi's share can never be settled or disputed, and a name string is treated as a participant. | Remove name-only participants from v1. Every payer, participant, borrower, lender and payee MUST be a `people` row linked to an account (see schema). Historical names come only from the linked profile. |
| B-02 | critical | 6.4, 4.2 | No write path is restricted. Spec says "enforce in RLS" but never says insert/update/delete are revoked on financial tables. A hostile client holds the public anon key and a valid JWT, so PostgREST is open to it. | Client POSTs to `expense_splits` directly, or PATCHes `expenses.amount_minor`, bypassing the sum rule, payer checks and the audit trail. | Revoke INSERT/UPDATE/DELETE on all financial and membership tables from `anon` and `authenticated`. Financial writes go only through the RPCs in section 3.5. Enforce invariants in the database (deferred triggers, see B-12) so they also hold for any future RPC. |
| B-03 | high | 4.1, 12 | Email OTP is listed as an alternative in 2.1, 4.1, 11 and 12. The owner decided Google-only in v1. | Email OTP enables sign-ups that the Google-only model and invite-by-email flows were not designed for. | Remove email OTP from v1 scope. In Supabase Auth, disable the email provider for sign-up (exact dashboard toggle UNVERIFIED). Keep the scaffold out of the release build. |
| B-04 | high | 5.5, 4.3 | "Controlled revision/reversal workflow" is named but not defined. There is no rule for what a revision creates, and nothing prevents an UPDATE on a finalized row. | A member edits an expense amount after a settlement. The settlement no longer reconciles and history is lost. | Model every financial event as immutable (section 3.3). A revision inserts a new row with `revises_id`, and the prior row's `superseded_by` is set once by a trigger. A trigger rejects any other UPDATE or DELETE on finalized rows. |
| B-05 | medium | 4.2, 4.3 | "Edit or reverse own transaction subject to audit rules" is undefined (no window, no reason, no settlement interaction). | Member reverses an expense after half the group has settled, with no reason. | Define the rule in RPC `reverse_expense` / `revise_expense` (section 3.5). Reason MUST be non-empty. Once any settlement references the expense, a member can no longer reverse it; only admin/owner can, with reason. Owner decision OD-2 sets the window. |
| B-06 | high | 4.5, 6.4, 11.6 | Signed URL TTL is unspecified. The acceptance test requires that a removed member loses private-attachment access immediately. A signed URL is a bearer token and stays valid until expiry, whatever happens to membership. | Member is removed at 10:00:00 and downloads an attachment URL issued at 09:59:50 with a 1-hour TTL. | Issue URLs only through RPC `issue_attachment_url`, after an active-membership check, with `expiresIn` = 60 seconds (documented as seconds). Never cache signed URLs in SQLite or the outbox. Document the residual window of at most 60 seconds as accepted risk. The removal RPC SHOULD also revoke the member's local cache on next sync. |
| B-07 | high | 4.2 | Invitation design is incomplete: no token entropy, no hashing rule, no expiry default, no bounded-use mechanism, no rate-limit mechanism. The "find by email" lookup enables account enumeration. | Attacker brute-forces short codes, or uses lookup to learn which emails have accounts. | Tokens and redemption rules are specified in section 3.6. Lookup returns the same response whether or not the account exists, and is rate-limited. |
| B-08 | high | 4.1, 4.2 | Deep-link risk is unaddressed. Spec says "Expo-compatible OAuth/deep-link flow" and "secure invite links" but not how the token or OAuth code reaches the app. On Android, a custom scheme can be claimed by any installed app. | Malicious app registers the same custom scheme and captures an invite token or OAuth callback URL. | Use the native Google ID-token flow for sign-in (no redirect carrying credentials). For invites, the token is carried in a link, but redemption needs an authenticated session, shows a confirmation screen with the group name, and never auto-accepts. Bounded uses limit damage. Section 3.7. |
| B-09 | high | 4.1, 4.2, 12 | Account deletion is listed but undefined. Google Play requires an in-app deletion path plus a web link where users can request deletion (VERIFIED). Financial records of other people must be retained, which conflicts with simple deletion. | User deletes their account. Their shared expenses vanish and other members' balances break, or the record is kept with a real name and identity. | Section 3.8: separate `people` (pseudonymous identity) from `profiles` (personal data). Deletion nulls the link and personal fields, keeps financial rows referencing the `people.id`, and displays "Former member". Retention period for financial records is owner decision OD-3. |
| B-10 | high | 2.1, 6.1 (iOS), 9 | iOS is a stated platform, and Google is the only sign-in option. Apple guideline 4.8 says an app using a third-party login (Google Sign-In is named) to set up or authenticate the primary account must offer an equivalent login. The spec does not address this. | iOS build submitted with Google-only sign-in is rejected in review. | Before any iOS submission, add Sign in with Apple as an equivalent option (no cost). Android-first (owner decision) defers this. Section 4 records the verified guideline text and the unverified interpretation. |
| B-11 | high | 4.1, 6.4, 12 | No India DPDP Act 2023 / DPDP Rules 2025 obligations appear anywhere in the spec. | Launch collects names, emails and financial data of Indian users with no notice, no grievance contact and no breach process. | Add a compliance section (section 3.9): notice and consent at sign-in, grievance contact, breach response, erasure, retention, and data location. Obligations take effect around 13 May 2027 (secondary sources), but the design should be built now. |
| B-12 | high | 5.1, 5.2, 8 | Sum invariants (payers = total, splits = total, percentages = 100%) cannot be expressed as CHECK constraints across child rows. The spec does not say where they are enforced. | An RPC bug writes payers summing to total minus 1 paisa, and nothing catches it. | Deferred constraint triggers (`DEFERRABLE INITIALLY DEFERRED`) on `expense_payers` and `expense_splits` check that sums match `expenses.amount_minor` at commit. Section 3.3. |
| B-13 | high | 4.2, 12 | Group deletion remains in the spec ("delete/archive the group" in 4.2 and "archive/delete controls" in 3.4) despite the owner decision of archive only. | Owner deletes a group with 200 expenses. Ledger history is destroyed. | Remove delete from spec. Revoke DELETE on `groups`. All financial FKs use `ON DELETE RESTRICT`. Archive sets `archived_at` and blocks new financial writes via RPC. |
| B-14 | high | 6.4 | Supabase functions are executable by default by any role, including `anon`. Spec says "SECURITY DEFINER" nowhere and gives no hygiene rules. | A SECURITY DEFINER function owned by `postgres` is called as `anon` and reads other groups' rows, bypassing RLS. | Every function in exposed schemas: revoke EXECUTE from `public` and `anon`; grant only to `authenticated` where needed. Use `SECURITY INVOKER` where possible. Where DEFINER is needed, set `search_path = ''` and schema-qualify every relation. Helpers live in a non-exposed `private` schema (VERIFIED guidance, section 4). |
| B-15 | medium | 4.2 | Owner uniqueness and transfer atomicity are not specified. | Two concurrent transfers leave two active owners, or none. | Partial unique index `group_members(group_id) WHERE role='owner' AND status='active'`. Transfer is one RPC that locks the group row, demotes the old owner first, then promotes the new one, in one transaction. |
| B-16 | medium | 4.2 | Admin-vs-admin rules are unspecified ("must be explicit and safe"). | Admin A removes admin B. Admin B re-adds A's ally. | Default: admins MUST NOT remove, demote or re-role another admin (owner decision OD-6 confirms). Enforced in `remove_member` and `change_member_role`. |
| B-17 | medium | 4.4, 5.3 | Repayment cap is not enforced concurrently. | Two repayments of 600 each against a 1,000 balance both pass if each reads the balance before the other commits. | Lock the `personal_debts` row (`SELECT ... FOR UPDATE`) inside `record_repayment` and recompute outstanding before insert. Excess is rejected unless an explicit overpayment flow exists (out of v1). |
| B-18 | medium | 4.6 | Settlement reversal can be applied twice. Duplicate submission rule is stated but not designed. | Two reversals of the same settlement both succeed, driving the balance wrong. | Unique index on `settlement_events(reverses_id)`. Idempotency key on every mutation (section 3.5). |
| B-19 | medium | 4.7, 11.2 | Recurrence duplicate prevention is stated ("unique occurrence key") but the key is not defined. | Retry after timeout creates the same monthly bill twice. | Unique key `recurring_occurrences(template_id, due_date)`. Generation uses `INSERT ... ON CONFLICT DO NOTHING`. Past occurrences are never regenerated after a template edit. |
| B-20 | medium | 6.3, 11.6 | Realtime delivery is not proven to re-check membership. Acceptance test requires immediate loss of access. | Removed member's open channel still receives change notices, revealing activity timing even though fetches are denied. | Clients re-fetch through RPC/RLS (which is denied). Server-side removal also issues a targeted Realtime disconnect signal (mechanism UNVERIFIED). Notices contain IDs only, never amounts. |
| B-21 | medium | 4.2 | Self-leave rule (owner decision: blocked until zero balance) is absent from the spec. | Member leaves with an outstanding debt and their balance disappears from the group. | `leave_group` RPC computes the member's net across all group records and refuses if non-zero. Must-have acceptance test. |
| B-22 | medium | 4.5 | Attachment controls are incomplete: no quotas with numbers, EXIF stripping is client-side only (cannot be verified server-side), and server-side MIME and content validation is not defined. | A crafted file with a spoofed MIME type is stored and served as an image or HTML. Group storage fills the 1 GB free quota. | Section 3.4 defines server checks (magic bytes, size, sha256), quotas and the EXIF residual risk. |
| B-23 | medium | 6.4 | "Platform-secure storage" is unspecified. Supabase sessions can exceed the SecureStore value size limit (limit UNVERIFIED). On-device SQLite holding financial data is unencrypted by default. | Rooted device or backup extraction exposes session tokens or ledger cache. | Store session in SecureStore via a chunked adapter, or keep only a key there and encrypt the session blob. Decide on SQLCipher for local financial cache (OD-10 covers the cost/risk call). Exclude app data from Android auto-backup (UNVERIFIED configuration name). |
| B-24 | medium | 4.9, 12 | Backups: Free plan has no automatic backups (spec states this). Spec says "document backup and restore" but gives no mechanism. | Project paused or database lost; financial history gone. | Scheduled user-side export (section 3.8) plus owner decision OD-7 on paid backup. Restore validates schema version (acceptance 11.15). |
| B-25 | low | 4.2 | Admin invites and approvals are not tied to a role ceiling. An admin could invite someone directly as admin. | Admin grants admin role, violating "Add/remove or demote admins: Owner only." | Invitations carry role `member` only; any role change goes through `change_member_role` (owner only for admin). |
| B-26 | low | 4.5 | Comment author and timestamp are required, but comment edits are not addressed. | Author edits a comment to change the meaning after a dispute. | Comments are append-only; deletion is a tombstone with author and time retained. |
| B-27 | low | 4.1 | Spec does not forbid using `raw_user_meta_data` in policies. That field is client-editable. | A policy keyed on user metadata lets a user grant themselves a role. | Policies use only `auth.uid()` and rows in `group_members`. Static test greps migrations for `user_metadata`. |

Counts: critical 2 (B-01, B-02); high 11 (B-03, B-04, B-06, B-07, B-08, B-09, B-10, B-11, B-12, B-13, B-14); medium 11 (B-05, B-15 to B-24); low 3 (B-25, B-26, B-27). Total 27.

## 3. Design (what an engineer implements from)

### 3.1 Principles

- Authoritative store is PostgreSQL. Clients never write financial rows directly. Every financial mutation is one RPC that runs in one transaction.
- Money is `bigint` minor units. INR only in v1 (`currency_code` CHECK `= 'INR'`, exponent 2 from `currencies`). Multi-currency columns exist but are CHECK-restricted.
- Every table has `id uuid primary key default gen_random_uuid()`, `created_at timestamptz not null default now()`, `created_by` where applicable.
- Financial events are immutable. Corrections are new rows.
- Balances are views or functions derived from events. No stored balance is authoritative.

### 3.2 Identity tables

```text
people            id uuid PK, user_id uuid NULL UNIQUE REFERENCES auth.users ON DELETE SET NULL,
                  display_name text NOT NULL CHECK (char_length(display_name) BETWEEN 1 AND 60),
                  status text CHECK (status IN ('active','former')), created_at
profiles          user_id uuid PK REFERENCES auth.users ON DELETE CASCADE,
                  display_name text NOT NULL, email_hash bytea (for lookup, see 3.6), created_at, updated_at
                  -- personal data; deleted on account deletion
```

`people` is the only identity referenced by ledger rows. `profiles` holds personal data and is removed on deletion. A person row MUST exist for every account that is a participant anywhere. There is no name-only person.

### 3.3 Group, membership and ledger

```text
groups            id PK, name text CHECK(1..80), description text(<=500), icon_path text NULL,
                  currency_code char(3) DEFAULT 'INR' CHECK (currency_code='INR'),
                  created_by → people, created_at, archived_at NULL, version int DEFAULT 1
group_members     id PK, group_id → groups ON DELETE RESTRICT, person_id → people RESTRICT,
                  role text CHECK IN ('owner','admin','member'),
                  status text CHECK IN ('invited','active','left','removed'),
                  invited_by → people, joined_at, left_at, removed_at, removed_by, removal_reason text,
                  version int, UNIQUE(group_id, person_id)
                  UNIQUE INDEX ON group_members(group_id) WHERE role='owner' AND status='active'
                  INDEX ON group_members(person_id) WHERE status='active'

expenses          id PK, group_id → groups RESTRICT, entry_kind CHECK IN ('expense','revision','reversal'),
                  revises_id NULL → expenses, superseded_by NULL → expenses (set once),
                  description text(1..200), category_id → categories, occurred_on date,
                  amount_minor bigint CHECK (amount_minor > 0 for expense/revision; <0 for reversal is forbidden: reversal reverses via its own row copy),
                  split_method CHECK IN ('equal','exact','percentage','shares','custom'),
                  recurring_occurrence_id NULL UNIQUE → recurring_occurrences,
                  created_by → people, created_at, idempotency_key uuid, request_hash bytea
                  UNIQUE(created_by, idempotency_key)
expense_payers    (expense_id, person_id) PK, amount_minor bigint CHECK (> 0)
expense_splits    (expense_id, person_id) PK, share_minor bigint CHECK (>= 0), basis_value numeric(12,4) NULL
                  -- basis holds percent/weight/adjustment input for audit, not used for arithmetic
expense_tags      (expense_id, tag_id) PK
```

A reversal is an `expenses` row with `entry_kind='reversal'` and `revises_id` pointing at the original, with its own payer/split rows that negate the original (stored as positive amounts with sign in an `effect` column, or as an inverse direction; pick one and test it). A revision is the same pattern with `entry_kind='revision'`. The original row gets `superseded_by` set exactly once, by a trigger that checks it was NULL.

Deferred triggers:
- `expense_payers` sum per `expense_id` equals the total of the referenced expense row (or of the reversal/revision net effect), checked at commit.
- `expense_splits` sum equals the same total; for percentage the input basis must total exactly 10000 basis points (100.00%) before rounding.
- Every `person_id` in payers and splits has a `group_members` row for that group in any status (`active`, `left` or `removed`), because historical records keep the former member's row.

Immutability trigger on `expenses`, `expense_payers`, `expense_splits`, `settlement_events`, `personal_debt_events`: `BEFORE UPDATE OR DELETE` raises exception, except the single allowed `superseded_by` transition.

### 3.4 Settlements, personal debts, recurrence, attachments

```text
settlements       id PK, group_id NULL → groups RESTRICT, payer_id → people, payee_id → people,
                  amount_minor bigint CHECK (>0), method CHECK IN ('cash','upi','bank_transfer','other'),
                  reference text(<=100) NULL, note text(<=500) NULL, status CHECK IN ('recorded'),
                  -- 'verified' is NOT a permitted value in v1
                  created_by, created_at, idempotency_key, request_hash, CHECK(payer_id <> payee_id)
settlement_events id PK, settlement_id → settlements, event_kind CHECK IN ('recorded','reversal'),
                  reverses_id NULL UNIQUE → settlement_events, reason text CHECK (char_length(reason) >= 3 when reversal),
                  created_by, created_at
                  UNIQUE INDEX ON settlement_events(settlement_id) WHERE event_kind='reversal'

personal_debts    id PK, lender_id → people, borrower_id → people, principal_minor bigint CHECK(>0),
                  description, category_id NULL, occurred_on, created_by → people,
                  CHECK (created_by IN (lender_id, borrower_id)), CHECK (lender_id <> borrower_id),
                  idempotency_key, request_hash, created_at
personal_debt_events id PK, debt_id → personal_debts, event_kind CHECK IN ('repayment','reversal'),
                  amount_minor bigint CHECK (>0), reverses_id NULL UNIQUE, reason text, created_by, created_at

recurring_templates id PK, group_id → groups, state CHECK IN ('active','paused','ended'),
                  starts_on date, ends_on NULL, recurrence jsonb (validated), amount/split snapshot,
                  version int, created_by, created_at
recurring_occurrences id PK, template_id → recurring_templates, due_date date,
                  state CHECK IN ('pending','generated','skipped'), expense_id NULL,
                  UNIQUE(template_id, due_date)

attachments       id PK, group_id → groups, scope CHECK IN ('expense','settlement'), scope_id uuid,
                  storage_path text UNIQUE, mime_type CHECK IN ('image/jpeg','image/png','image/webp'),
                  size_bytes int CHECK (size_bytes BETWEEN 1 AND 5242880),
                  sha256 bytea CHECK (octet_length(sha256)=32), uploader → people,
                  status CHECK IN ('pending','uploaded','failed','deleted'),
                  deleted_at NULL, created_at
                  -- MAX 5 non-deleted attachments per scope (trigger)
```

Personal debts create a receivable for `lender_id` and a payable for `borrower_id` (derived, not stored). Repayments reduce outstanding; outstanding MUST NOT go below zero.

Attachment object path: `{group_id}/{attachment_id}`. The attachment ID is generated server-side and the extension is derived from the verified MIME type, never from the client name.

### 3.5 RLS matrix

Helper functions live in schema `private` (not exposed by the API): `private.is_active_member(group_id, uid)` and `private.member_role(group_id, uid)`, both `STABLE`, `SECURITY DEFINER`, `search_path = ''`, executable by `authenticated` only where policies need them. Policies use only `auth.uid()` and these helpers. Never use `user_metadata`.

| Table | SELECT | INSERT | UPDATE | DELETE |
|---|---|---|---|---|
| `profiles` | `user_id = auth.uid()` | none (created by trigger on signup) | `user_id = auth.uid()`, WITH CHECK same; column grant on `display_name` only | none (deletion RPC/Edge) |
| `people` | own row, or person in a shared active group | none direct | none direct | none direct |
| `groups` | active member (any role) | none direct (`create_group` RPC) | none direct (RPC) | none (revoked) |
| `group_members` | active member of the group | none direct | none direct | none |
| `group_invitations` | owner/admin of the group, or `created_by` | none direct | none direct | none direct |
| `expenses`, `expense_payers`, `expense_splits`, `expense_tags` | active member, or former member if that row's group is visible | none direct | none direct | none |
| `settlements`, `settlement_events` | active member of group, or the payer/payee for group-less rows | none direct | none direct | none |
| `personal_debts`, `personal_debt_events` | `lender_id` or `borrower_id` belongs to `auth.uid()` | none direct | none direct | none |
| `recurring_templates`, `recurring_occurrences` | active member | none direct | none direct | none |
| `attachments` | active member of `group_id` | none direct (intent RPC) | none direct | none direct |
| `audit_events` | owner/admin of group; or `actor` is `auth.uid()` for own actions | none direct (trigger from RPC) | none (append-only trigger) | none |
| `idempotency_keys` | none (server-only) | none | none | none |
| `categories`, `tags` (default rows) | any authenticated | group member for group rows | group admin for group rows | none (archive flag) |
| `currencies` | any authenticated | none | none | none |

Every write policy that does exist (only `profiles` update) MUST have a WITH CHECK clause equal to its USING clause. Former members MUST NOT see new records: SELECT on financial tables requires `status='active'` for records created after `left_at` / `removed_at`. Historical rows remain visible to former members only if the owner decides OD-11 (default: former members keep read access to records they were on, read-only).

Storage bucket `receipts` (private): SELECT and INSERT are denied directly to clients. Download only through `issue_attachment_url`. Upload is by signed upload URL issued by `create_attachment_intent`, which requires a `pending` attachment row owned by `auth.uid()` and an active membership.

### 3.6 RPC catalogue

All RPCs: `SECURITY DEFINER`, `SET search_path = ''`, schema-qualified relations, `REVOKE EXECUTE FROM PUBLIC, anon`, `GRANT EXECUTE TO authenticated`. Each MUST resolve `auth.uid()` to a `people` row, check membership and role through the policy function, and lock the group row (`SELECT ... FROM groups WHERE id=... FOR UPDATE`) for any financial write in that group. Idempotency: `idempotency_keys(user_id, key, request_hash, response_jsonb, created_at)` UNIQUE(user_id, key). Same key and same hash returns the stored response; same key with a different hash returns error `IDEMPOTENCY_KEY_REUSED`. Mutating RPCs marked "Yes" take `p_idempotency_key uuid`.

| RPC | Actor | Idempotency key | Concurrency control | Notes |
|---|---|---|---|---|
| `create_group(name, description)` | authenticated | Yes | none | Creates group and owner row |
| `update_group_settings(group_id, expected_version, patch, reason)` | owner/admin | Yes | optimistic version | Archive not included |
| `archive_group(group_id, reason)` | owner | Yes | group row lock | Sets `archived_at`; blocks new financial writes |
| `create_invitation(group_id, max_uses, expires_at)` | owner/admin | Yes | none | Returns plaintext token once; stores hash |
| `revoke_invitation(invitation_id)` | creator, owner, admin | Yes | row lock | Sets `revoked_at` |
| `redeem_invitation(token)` | authenticated | No (bounded uses) | `UPDATE ... WHERE uses < max_uses AND revoked_at IS NULL AND expires_at > now() RETURNING` | Returns group summary for confirmation |
| `confirm_invitation(token)` | authenticated | Yes | row lock on invitation | Creates active member row, role `member` only |
| `request_join(group_id)` / `decide_join(request_id, accept)` | requester / owner/admin | Yes | row lock | Join approval flow (spec 2.1) |
| `change_member_role(group_id, person_id, new_role, expected_version, reason)` | owner (for admin); owner/admin (for member) | Yes | optimistic version + group lock | Enforces B-16 and B-25 |
| `remove_member(group_id, person_id, reason, expected_version)` | owner (any), admin (member only) | Yes | group lock | Sets `removed`; reason required; access ends immediately |
| `leave_group(group_id)` | member | Yes | group lock | Refuses if net balance non-zero (B-21); owner must transfer first |
| `transfer_ownership(group_id, to_person_id, reason, confirm)` | owner | Yes | group lock; demote before promote | `confirm` must equal the literal string the UI requires |
| `create_expense(group_id, payload)` | active member | Yes | group lock | Validates split arithmetic in DB and in domain layer |
| `revise_expense(expense_id, expected_version, payload, reason)` | creator per OD-2; admin/owner | Yes | optimistic version + row lock | Inserts `revision`, sets `superseded_by` |
| `reverse_expense(expense_id, reason)` | creator per OD-2; admin/owner | Yes | row lock | Inserts `reversal` |
| `record_settlement(group_id NULL, payee, amount, method, reference, note)` | payer or payee of the settlement | Yes | group lock or debt-pair lock | Status `recorded` only |
| `reverse_settlement(settlement_id, reason)` | payer, payee, admin/owner | Yes | unique `reverses_id` | Reason min 3 characters |
| `create_personal_debt(counterparty, direction, amount, description, occurred_on)` | either party | Yes | none | Both must be people with accounts |
| `record_repayment(debt_id, amount, note)` | either party | Yes | `FOR UPDATE` on debt row | Rejects over-repayment (B-17) |
| `reverse_personal_event(event_id, reason)` | either party | Yes | unique `reverses_id` | Reason required |
| `set_recurrence_state(template_id, state, expected_version)` | group owner/admin/creator | Yes | optimistic version | pause/resume/end |
| `skip_occurrence(occurrence_id)` | active member | Yes | row lock | Sets state `skipped` |
| `generate_occurrence(template_id, due_date)` | service role or any active member | Internal key `(template_id, due_date)` | UNIQUE + `ON CONFLICT DO NOTHING` | Retry-safe (B-19) |
| `create_attachment_intent(scope, scope_id, mime, size, sha256)` | active member | Yes | count trigger (max 5) | Returns path and signed upload URL |
| `finalize_attachment(attachment_id)` | uploader | Yes | row lock | Server validates magic bytes (see 3.7) before `uploaded` |
| `issue_attachment_url(attachment_id)` | active member of group | No | none | Re-checks membership, TTL 60 s |
| `delete_attachment(attachment_id, reason)` | uploader, admin/owner | Yes | row lock | Tombstones row; object removed by job |
| `request_account_deletion()` | self | Yes | none | Edge Function: see 3.8 |
| `export_my_data()` | self | No | none | Returns versioned JSON, see 3.8 |

### 3.7 Invitations, attachments, sign-in

Invitation token: 32 bytes from a CSPRNG (`gen_random_bytes(32)` in PostgreSQL or `crypto.getRandomValues` in an Edge Function), base64url-encoded (43 characters). Store only `sha256(token)` as `bytea UNIQUE`. Lookup is by hash, so plaintext tokens never persist. Defaults: expiry 7 days (maximum 14 days), `max_uses` 1 for link invites, up to 5 for QR invites (OD-8). Token shown once at creation.

Rate limits (app-level table `rate_limits(key, window_start, count)`): redeem attempts 10 per user per hour; invitation creation 20 per user per day; email lookup 20 per user per hour. Limits are per authenticated user because Supabase RPCs do not expose a client IP (UNVERIFIED). Failure responses are identical for unknown, expired, revoked and exhausted tokens.

Email lookup for "invite existing account": the response is always "invitation sent" if the input is well formed, and invitation delivery is out-of-band. Never reveal whether an email has an account.

Attachments: server validates the first bytes against JPEG (`FF D8 FF`), PNG (`89 50 4E 47 0D 0A 1A 0A`) and WebP (`RIFF....WEBP`), checks size <= 5,242,880 bytes, and computes or verifies `sha256`. Validation runs in an Edge Function because Storage does not inspect content (verify before relying on it). EXIF location stripping is performed on-device and cannot be enforced server-side; document it as a client-side control. Quotas (defaults, OD-4): 5 attachments per transaction, 100 MB per group, and a project-wide alert at 800 MB of the 1 GB Free allowance. Images are served as `Content-Disposition: attachment` and `X-Content-Type-Options: nosniff`.

Google sign-in (native ID-token flow, recommended): generate a random raw nonce per attempt; pass its SHA-256 hex digest to the Google SDK; call `supabase.auth.signInWithIdToken({ provider: 'google', token: idToken, nonce: rawNonce })`. Supabase hashes the raw nonce and compares it with the token's nonce (VERIFIED). Do not enable "Skip nonce check" except as a documented fallback. Do not pass `nonce` on one side only (produces "either both exist or not" errors, from secondary sources). Browser PKCE alternative: `signInWithOAuth` with a custom scheme callback; the PKCE code verifier stops an intercepting app from redeeming the code, but the native flow avoids the redirect entirely and is the default.

Session storage: Supabase session stored via a custom storage adapter backed by SecureStore (chunked if the size limit requires it; limit UNVERIFIED). On sign-out or 401, clear the adapter and the local cache of private attachments.

### 3.8 Account deletion, export, retention

Flow (Google Play requires in-app initiation plus a web link):
1. In-app: Profile > Delete account. Blocked with an explanation while the user owns any group with other active members (transfer first) or has a non-zero net balance anywhere (B-21). Reason is optional.
2. Edge Function (service role, never in the app): sets `people.user_id = NULL`, `people.display_name = 'Former member'`, `people.status = 'former'`; deletes `profiles` row; removes the user's `group_members` as `left` with `left_at`; calls the auth admin delete on the Supabase user; deletes personal attachments that are not referenced by other members' records or tombstones them.
3. Ledger rows keep `person_id`, so other members' balances still reconcile. Retention period for financial rows after deletion: owner decision OD-3 (default: keep pseudonymised financial rows for 8 years, pending legal confirmation).
4. A public web page (free static hosting acceptable, UNVERIFIED for Play review) states how to request deletion and what is retained. Link is entered in Play Console and the Data safety form.

Export: `export_my_data()` returns JSON with `schema_version`, `exported_at`, the user's own profile, their person row, groups they are or were in with the records they participated in, attachment metadata (not bytes unless requested), and excludes tokens and auth secrets. Import validates `schema_version` and shows a preview before any write (acceptance 11.15).

### 3.9 DPDP Act 2023 and Rules 2025 (design obligations)

Status: Rules notified 13 November 2025; most data fiduciary obligations take effect after 18 months, around 13 May 2027 (secondary sources, VERIFIED as to secondary reporting only; primary Gazette UNVERIFIED). Design now:
- Notice and consent captured at first sign-in, in plain language, listing purposes (shared expense tracking) and data categories. Withdrawal path in Profile.
- Grievance contact published in the app and the privacy notice (a free mailbox is acceptable).
- Breach response runbook: detection, assessment, notification to the Board and affected users within the timelines the Rules set (UNVERIFIED exact timelines).
- Erasure and retention: Section 3.8. Retention exceptions for legal or financial record-keeping must be documented.
- Security safeguards: encryption in transit (TLS), access control via RLS, audit logs (`audit_events`), and log retention per the Rules (UNVERIFIED period).
- Data location and processors: Supabase is a processor. Choose the closest supported region (UNVERIFIED that a Mumbai region is available). Cross-border transfer conditions to be confirmed (UNVERIFIED).
- Personal or domestic purpose exemption (Act s.3(c)(i), UNVERIFIED): a developer-run multi-user service is unlikely to qualify; owner/legal to confirm (OD-12).

### 3.10 Audit

`audit_events(id bigint identity, group_id NULL, actor_person_id, action text, entity_type, entity_id uuid, reason text NULL, payload jsonb (no amounts or personal data beyond IDs and role names), request_id, created_at)`. Written only by the RPCs (or a trigger inside them). `REVOKE UPDATE, DELETE`; a trigger raises on any update or delete. Covers role changes, invitations, removals, settings changes, ownership transfer, reversals and attachment deletion (spec 4.2).

## 4. External facts

| Claim | Value | URL | Status |
|---|---|---|---|
| Apple guideline 4.8: apps using third-party or social login (Google Sign-In named) to set up or authenticate the primary account must also offer an equivalent login meeting three criteria (limits data to name and email; allows email to be kept private; no ad collection without consent) | Exact text quoted | https://developer.apple.com/app-store/review/guidelines/ | VERIFIED |
| Apple guideline 5.1.1(v): apps that support account creation must offer account deletion in-app; social-network credential revocation mechanism required when social login is used | Exact text quoted | https://developer.apple.com/app-store/review/guidelines/ | VERIFIED (text); whether Google ID-token sign-in counts as "social network" for the revocation clause is UNVERIFIED |
| Apple guideline 4.8 applied to Google-only sign-in (rejection practice) | Forum reports say Google-only without Sign in with Apple has been rejected; Apple's staff position not confirmed | https://developer.apple.com/forums/thread/760113 | UNVERIFIED (secondary forum evidence) |
| Google Play: apps that allow account creation must offer in-app account deletion and deletion of associated data | Required; web link also required and must be functional and name the app | https://support.google.com/googleplay/android-developer/answer/13327111?hl=en | VERIFIED |
| Google Play: retention exception for security, fraud prevention, regulatory compliance, with disclosure in privacy policy | Permitted with disclosure | https://support.google.com/googleplay/android-developer/answer/13327111?hl=en | VERIFIED |
| Google Play: account deletion applies even if some features work without account | Yes | https://support.google.com/googleplay/android-developer/answer/13327111?hl=en | VERIFIED |
| Google Play: web link may be hosted on any functional page (no custom domain requirement stated) | Not stated either way | https://support.google.com/googleplay/android-developer/answer/13327111?hl=en | UNVERIFIED |
| Supabase native Google sign-in: `signInWithIdToken` with provider `google`; raw nonce to Supabase, hashed nonce to Google; Supabase compares hashes | As described | https://supabase.com/docs/guides/auth/social-login/auth-google?platform=android | VERIFIED |
| Supabase default nonce validation on; "Skip nonce check" only if client library cannot handle nonces | Quoted | https://supabase.com/docs/guides/auth/social-login/auth-google?platform=android | VERIFIED |
| Supabase `createSignedUrl` `expiresIn` is in seconds (example 60 = one minute); no min/max stated | 60 s example | https://supabase.com/docs/reference/javascript/storage-from-createsignedurl | VERIFIED |
| Whether `createSignedUrl` requires select/RLS access on the object | Not stated | https://supabase.com/docs/reference/javascript/storage-from-createsignedurl | UNVERIFIED |
| Supabase functions: by default any role can run a database function, including `anon`; revoke from public and `anon` to restrict | Quoted | https://supabase.com/docs/guides/database/functions | VERIFIED |
| Supabase SECURITY DEFINER functions bypass RLS; set `search_path` when using definer; prefer invoker | Quoted | https://supabase.com/docs/guides/database/functions | VERIFIED |
| DPDP Rules 2025 notified 13 Nov 2025; core data fiduciary obligations after 18 months (~13 May 2027) | Secondary sources; dates differ by one day in one source | https://www.barandbench.com/law-firms/view-point/meity-notifies-final-digital-personal-data-protection-rules-2025 ; https://yourstory.com/2025/11/digital-personal-data-protection-dpdp-rules-2025-rollout-over-18-months | UNVERIFIED (Gazette not checked) |
| DPDP Act s.3(c)(i) personal/domestic exemption; s.8(7) erasure; rule numbers 3, 5–16, 22, 23 | Reported by secondary sources | (none verified) | UNVERIFIED |
| Supabase Free plan limits (50,000 MAU, 500 MB DB, 1 GB storage, 5 GB egress, 2M realtime messages, 200 concurrent), pause after one week idle, no automatic backups | Taken from spec 12; not re-checked | https://supabase.com/pricing | UNVERIFIED (this session) |
| Supabase Realtime Postgres Changes re-evaluates RLS per subscriber on delivery | Not confirmed | https://supabase.com/docs/guides/realtime/limits | UNVERIFIED |
| Expo SecureStore value size limit (about 2 KB per item) | From general knowledge | (not fetched) | UNVERIFIED |
| Expo SQLite SQLCipher support | Not confirmed in this session | (not fetched) | UNVERIFIED |
| Supabase Auth disable-email-signup toggle and email-OTP setting names | Not confirmed | (not fetched) | UNVERIFIED |

## 5. Open owner decisions

- **OD-1 iOS timing (cost: none).** Options: (a) Android-only v1, add Sign in with Apple before iOS; (b) add Sign in with Apple now. Default: (a).
- **OD-2 Member edit/reversal window.** Options: (a) member may reverse own expense until any settlement references it, then only admin/owner; (b) member may reverse own expense within N hours; (c) never by member. Default: (a).
- **OD-3 Retention after account deletion.** Options: (a) keep pseudonymised financial rows for N years; (b) delete personal fields and keep amounts only. Default: keep pseudonymised rows for 8 years, pending legal check.
- **OD-4 Attachment quotas.** Defaults: 5 per transaction, 5 MB per image, 100 MB per group, alert at 800 MB project-wide. Owner may lower or raise within the 1 GB Free allowance.
- **OD-5 Personal debt acceptance.** Options: (a) visible immediately to both parties; (b) counterparty must accept before it counts. Default: (a), matching the decision that debts are visible to both.
- **OD-6 Admin-vs-admin rules.** Options: (a) admins cannot remove or demote other admins (default); (b) admins can remove other admins; owner only for demotion.
- **OD-7 Backups under Free plan.** Options: (a) scheduled user-side export plus manual DB dump (free, manual effort); (b) paid Supabase plan with backups (recurring cost). Default: (a) until real money data is used.
- **OD-8 Invitation multiplicity.** Options: (a) link invites single-use, QR up to 5 uses (default); (b) all invites single-use.
- **OD-9 Former-member read access.** Options: (a) former members keep read-only access to records they were on (default); (b) lose all access on leave or removal, with ledger remaining in the group.
- **OD-10 Local financial cache encryption.** Options: (a) SQLCipher-backed SQLite (more build complexity, cost none); (b) unencrypted cache with device-lock reliance. Default: (a) if a library path is confirmed; otherwise (b) with a documented risk.
- **OD-11 Data region.** Options: (a) closest Indian region if Supabase offers it (UNVERIFIED); (b) default region. Default: (a).
- **OD-12 DPDP applicability.** Owner/legal to confirm whether the personal/domestic exemption applies (default: assume it does not apply) and approve the notice and grievance contact.

## 6. Tests that prove the resolutions

- T-01 (B-02): As `authenticated`, direct INSERT into `expense_splits` and UPDATE of `expenses.amount_minor` both fail with permission denied.
- T-02 (B-01): `create_expense` with a participant that has no `people` row, or a non-account name, is rejected.
- T-03 (B-12): Payers summing to total minus 1 minor unit fails at commit (deferred trigger). Percentage input not totalling 10,000 basis points fails.
- T-04 (B-04): UPDATE and DELETE on a finalized `expenses` row raise; `superseded_by` can be set once only.
- T-05 (B-05): `reverse_expense` with empty reason fails; after a settlement references the expense, a non-admin member's reversal fails.
- T-06 (B-06): Signed URL issued before removal is refused by a fresh `issue_attachment_url` after removal; the issued URL expiry is 60 seconds (assert `exp - iat`).
- T-07 (B-07): Two concurrent `redeem_invitation` calls on a `max_uses=1` token produce one success. Expired, revoked and exhausted tokens return identical errors. Eleventh redeem in an hour is rate-limited.
- T-08 (B-07): Email lookup returns the same response for existing and non-existing emails (timing within tolerance).
- T-09 (B-08): Native sign-in with mismatched nonce is rejected by Supabase; raw nonce not equal to hashed value fails.
- T-10 (B-09): After `request_account_deletion`, ledger rows still sum correctly for other members; `profiles` row absent; `people.display_name` equals 'Former member'.
- T-11 (B-13): `DELETE FROM groups` fails for every role; `archive_group` blocks subsequent `create_expense` with a clear error.
- T-12 (B-14): Anonymous RPC call to any financial RPC is denied; a definer function run as `anon` cannot read another group's rows.
- T-13 (B-15): Two concurrent `transfer_ownership` calls leave exactly one active owner.
- T-14 (B-16, B-25): Admin cannot remove or demote another admin; invitation cannot create an admin.
- T-15 (B-17): Two concurrent repayments whose sum exceeds the outstanding balance: exactly one succeeds.
- T-16 (B-18): Two concurrent reversals of one settlement: one succeeds.
- T-17 (B-19): Repeated `generate_occurrence` for the same `(template_id, due_date)` yields one row.
- T-18 (B-20): After removal, a subscribed client receives no amount-bearing payload and its next fetch is denied.
- T-19 (B-21): `leave_group` with non-zero net balance is refused; with zero balance succeeds and keeps ledger rows.
- T-20 (B-22): Upload with MIME `image/jpeg` but PNG magic bytes, or size > 5,242,880, is rejected; sixth attachment on one expense is rejected.
- T-21 (B-23): Session adapter writes and reads a token larger than the SecureStore limit without loss (device test).
- T-22 (B-24): Export JSON contains `schema_version`; import with an unknown version is refused before any write.
- T-23 (B-27): Static check: no migration or policy references `user_metadata` or `raw_user_meta_data`.
- T-24 (B-03): Email OTP sign-in attempt is refused in the release configuration.
- T-25 (general): RLS test matrix (section 3.5) run for `anon`, a non-member, a former member and an active member on every table; each cell asserted.
- T-26 (B-11): Sign-up screen shows notice and records consent timestamp; grievance contact present in build.

## 7. Checked and sound

- Money as integer minor units, no floating point, and largest-remainder rounding with stable tie-break (spec 5.1, 5.4). Sound; keep.
- Balances derivable from authoritative transactions and never the only truth (spec 5.6, 8). Sound.
- Settlements never marked verified; screenshots not treated as proof (spec 4.6, 4.5, 11.13). Sound and consistent with the threat model.
- No guest or anonymous access and no service-role key in the client (spec 4.1, 6.4). Sound.
- Realtime is notification-only; the ledger is the fetched row set (spec 6.3). Sound.
- Historical records retained when a member leaves (spec 3.4, 4.2). Sound; the mechanism is now the `people` and `group_members` rows in section 3.2.
- Private bucket, no public receipt URLs (spec 4.5). Sound.
- Idempotency keys required on remote writes (spec 4.3). Sound once section 3.6 defines them.
- Supabase Free plan caveats (pause, no backups, no SLA) are stated honestly in spec 12. Sound as warnings; B-24 turns them into actions.
