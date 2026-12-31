# Review A: Accounting engine and product flows

Spec reviewed: `d:/Github-Lakshh/Splitify/documents/Splitify_Product_Engineering_Specification.md` (v1.2). Lens A. Repository is greenfield; no files other than this report were written.

## 1. Summary

The spec states the right principles (integer minor units, largest-remainder rounding, compensating events, derived balances) but leaves the core accounting operations undefined. The two critical gaps are: (1) no model for editing, reversing or refunding a finalized expense, and (2) no concurrency control for settlements, so two concurrent settlements can overdraw a pair balance. Also high: the personal-debt scope, settlement overpayment and status, rounding precision, the Custom split, group delete versus archive, the missing leave/remove flow, and recurring-bill modes. Contradictions with the fixed owner decisions (account-only counterparties, archive-only groups, INR only) are listed in section 3. Resolutions below are normative and implementable.

## 2. Findings

Severity: critical / high / medium / low. "Spec" column gives section references in v1.2.

| ID | Sev | Spec | Problem | Failure scenario | Resolution |
|---|---|---|---|---|---|
| F-01 | critical | 4.3, 5.5, 11.9-10 | Spec says "Edit, archive and reverse" but defines no mechanism. "Archive" an expense is undefined in money terms. | Owner edits an expense amount in place; the People view and a settled pair balance no longer match the paid settlement history; no audit trail of the old amount. | Expense edit = compensating reversal of the prior version + new finalized version linked by `supersedes_id`. No in-place mutation of finalized rows. "Archive" of an expense is not a separate operation; it is a reversal. See INV-14, INV-24, Design 3.4. |
| F-02 | critical | 4.6, 6.3, 11.4-5, 11.7 | No concurrency control for money writes. Balance check and insert are not specified as one serialised operation. | Two members simultaneously record a settlement of ₹100 from A to B when A owes B ₹100. Both validations read ₹100 outstanding; both commit; A has overpaid ₹100 and the pair balance is wrong. | Every settlement, repayment, expense finalisation and reversal MUST run in one DB transaction that locks the group row (`SELECT ... FOR UPDATE`) or the personal-debt row, re-reads the pair balance inside the lock, and rejects if the invariant fails. Idempotency key required (INV-26). |
| F-03 | high | 4.4, 3.5, 11.7 | Personal debts are "independent of groups", yet the lens rule and owner-visible model require visibility limited to people who share a group, and the spec never states who can see a debt. | A user creates a loan to a stranger with an account; the counterparty sees a debt with a person they have no group with; or the spec is implemented as "independent" and leaks relationship data. | Default: a personal debt MUST be created only between two accounts that share at least one active group (D-1). Both parties MUST see the debt (INV-17, Design 3.5). Owner must confirm D-1. |
| F-04 | high | 4.6, 5.3, 11.5 | Overpayment rule is stated for personal debts only ("unless an explicit overpayment/credit workflow is used") and has no group equivalent. | Payer records ₹150 settlement when pair balance is ₹100; pair flips to the other direction silently. | Default: reject any settlement or repayment greater than the payer's current outstanding amount to that receiver in that scope (INV-13). Credit workflow is out of v1 (D-2). |
| F-05 | high | 4.6, 4.2 | Status is undefined. Spec demands "payment status must be explicit" and "not verified", while the owner decision says settlements count immediately. No enum given. | UI shows "pending" for a settlement that already reduced balances, so users re-pay. | Settlement `status` enum: `recorded` (counts immediately; default) and `reversed` (set only by a compensating `settlement_reversal` row). `external_verified` MUST NOT exist in v1. Labels: "Recorded by you" / "Recorded by {name}". |
| F-06 | high | 4.3, 5.4, 11.1 | Rounding is "such as" stable ordering, and "defined validation precision" for percentages is never defined. | Two devices compute different shares for the same 1/3 split because the tie-break depends on array order. | Specify algorithm (section 4.2), tie-break = participant ID ascending (lowercase canonical UUID string compare). Percentages in integer basis points, precision 0.01%, sum MUST equal 10000 exactly. Shares weights: positive integers, sum of weights ≤ 10000 (design keeps intermediate products < 2^53, see 4.2). |
| F-07 | high | 2.1, 4.3 | "Custom split" is undefined; owner decision is Equal plus per-person adjustments. | Implementer builds a free-form per-person amount editor that duplicates Exact. | Custom = Equal over remainder + signed per-person adjustments (4.3). Algorithm in section 4.2. |
| F-08 | high | 3.4, 4.2, role matrix, 12 | Spec says owner can "delete/archive" and matrix lists "Transfer ownership/delete group". Owner decision: groups archive only, never deleted. | Owner deletes group; all ledger history removed, violating INV-14 and the fixed decision. | Remove "delete" from all sections. Group lifecycle: `active` ↔ `archived` only (INV-20). No hard delete RPC, no RLS DELETE policy on `groups`, `expenses`, `settlements`, `personal_debts`. |
| F-09 | high | 3.4, 4.2, 6.3 | No self-leave, no leave rule, no final statement. `Leave/archive date` and `left` status exist but no flow. Section 3.4 says "when a member leaves or is archived" with no member-archive concept. | A member with ₹400 owed leaves; their share disappears from group balances; or the owner cannot remove someone with outstanding balances without the ledger losing their side. | Self-leave allowed only when the leaver's pair balances in the group are all zero (INV-21). Owner/admin removal allowed with reason (D-5). Removed/left user gets an immutable `final_statement` snapshot (INV-22). Drop "archived member" wording. |
| F-10 | high | 4.7, 5.1, Phase 5, 11 | Recurring spec lacks owner's per-bill mode (fixed = auto-post; variable = confirm amount), unique occurrence key definition, pause/skip balance semantics, and generation trigger. | Variable electricity bill auto-posts a guessed amount; or a paused bill posts missed months on resume. | See Design 3.6. Occurrence key = `(template_id, due_date)` UNIQUE. Fixed: auto-post. Variable: `pending_amount` occurrence, no balance effect until user confirms the actual amount. Skip = `skipped` status, no expense. Pause does not backfill (D-6). Generation is idempotent; trigger is UNVERIFIED for a scheduled job on Free (see section 4). |
| F-11 | high | 4.1, 4.9, 6.4 | Account deletion and "data deletion flows" conflict with immutable ledger and attachment retention. No rule given. | Deleting a user removes `profiles` row and breaks FK from `expense_payers`, or the ledger silently changes totals. | Account deletion MUST pseudonymise the profile (display name replaced with `Former member`, email/auth link removed), retain financial rows, and remove attachments per retention rules (D-4). Hard delete of financial rows MUST NOT happen. |
| F-12 | medium | 4.2, 12, owner decisions | Name-only "external counterparty" snapshots remain in 4.2 and 12, but the owner decision says everyone in any record has an account. | A personal debt is recorded against a plain name; the counterparty cannot see it; the "everyone has an account" invariant is violated. | Snapshots only for historical imported or legacy data, flagged `legacy_unlinked`; new records MUST reference an account (INV-27). Owner to confirm no external counterparties in v1 (D-8). |
| F-13 | medium | 4.2 text vs matrix | Admin text says Admin can "change ordinary members' roles" and matrix says Admin cannot add admins or demote admins. "Admin-vs-admin restrictions must be explicit" is not stated. | Admin promotes a member to admin (allowed by text, denied by matrix); implementation differs by screen. | Admin may change role `member` ↔ none only (no role grants). Only owner may set `admin`. Admin MUST NOT modify another admin's role or remove another admin (explicit rule). Matrix wins. |
| F-14 | medium | 4.3 | Refund/credit adjustment is listed but has no allocation rule. | Refund of ₹300 on a ₹1000 expense is recorded as a new positive expense, doubling the total. | Refund rules in 3.4 and 4.2: refund is a dedicated `expense_adjustments` event with allocation to original payers (paid) and participants (shares). Total refunded ≤ original minus prior refunds (INV-23). |
| F-15 | medium | 4.3 | Duplicate expense semantics and idempotency scope undefined. | Duplicate copies the original's ID or idempotency key, so the server rejects or merges the copy. | Duplicate creates a new `draft` with a new ID and `duplicated_from` metadata only. No balance effect until finalised. Idempotency key scope = (actor, group, client-generated key) for 24 h or until finalised (INV-26). Duplicate-warning heuristic is advisory only. |
| F-16 | medium | 4.3, 5.1, 12 | Multi-currency data model and "cross-currency netting not enabled" conflict with INR-only decision. | Schema keeps `currency` as free text; a non-INR row enters balances. | Store `currency_code` as `INR` only (CHECK constraint), `minor_unit = 2`. Keep the column for future migration; reject any other value (INV-02). |
| F-17 | medium | 2.1, 4.1, 12 | Email OTP is listed as an in-scope alternative, but the owner decision is Google-only in v1. (Auth lens, recorded for consistency.) | Implementation builds OTP and SMTP config that the owner did not approve; quotas and cost arise. | Owner decision fixed: Google-only in v1. Spec must be corrected; not an open decision. |
| F-18 | medium | 4.6 | Settlement scope (group versus personal debt) and settlement with a `left`/`removed` member are undefined. | Settlement recorded against a removed member's pair balance with no way to know which ledger it reduces. | Every settlement carries `scope` = `group:{group_id}` or `personal`. Settlements with a `left` or `removed` person are allowed only for pairs that still have a non-zero balance, and are recorded by an active party (INV-18). |
| F-19 | low | 5.1, 3.2 | Parsing and display rules for en-IN, separators, sign and max amount are not stated. | "1,00,000.5" accepted as 100000.5 or rejected inconsistently; floating-point parse of typed input. | See 4.1 (parsing). Max per expense = 10^10 paise (D-7). Display via `Intl.NumberFormat('en-IN')` only; never used for parsing. |
| F-20 | low | 4.4 | Direction and reversal authority for personal debts are unclear ("I paid on someone's behalf"). | Lender records a repayment as the borrower's payment; or either party reverses without reason. | Each personal debt has `lender_id`, `borrower_id`, `kind` in {`loan`, `paid_for_other`}. Repayments are recorded by either party. Reversal requires a reason and is allowed to either party (D-3 for settlements is analogous). |

## 3. Design

### 3.1 Money and currency

- MUST store all money as integer paise (`bigint` in Postgres; JS `number` only where INV-01 bound is proven).
- MUST store `currency_code = 'INR'` and `minor_unit = 2` (CHECK constraint). Any other code is rejected (INV-02).
- MUST cap any single expense, settlement or debt at `MAX_PAISE = 10_000_000_000` (₹10 crore) (D-7).
- Intermediate product safety: `total ≤ 10^10` and `Σweights ≤ 10^4` give `total × weight ≤ 10^14 < 2^53`, so plain `number` arithmetic is exact for allocation. Hermes BigInt support is UNVERIFIED, so this bound is the design basis.

### 3.2 Expense record model

- `expenses` (immutable once `finalized`): `id, group_id NULL, kind in {expense, refund}, version, supersedes_id NULL, reverses_id NULL, status in {draft, finalized, reversed}, total_paise, currency_code, split_method, description, category_id, occurred_on, created_by, created_at, idempotency_key`.
- `expense_payers`: `(expense_id, profile_id, paid_paise > 0)`; PK (expense_id, profile_id). Sum MUST equal `total_paise`.
- `expense_splits`: `(expense_id, profile_id, share_paise >= 0, weight, basis_points)`. Sum MUST equal `total_paise`.
- Edit: creates a reversal row (`reverses_id = old.id`, status `reversed`) and a new finalised row with `supersedes_id = old.id`, in one transaction. A finalised row is never updated except its `status` pointer set by the reversal, which is the only permitted mutation and is audited.

### 3.3 Settlements

- `settlements`: `id, group_id NULL, personal_debt_id NULL, payer_id, receiver_id, amount_paise > 0, method in {cash, upi, bank_transfer, other}, reference, note, status in {recorded, reversed}, created_by, created_at, idempotency_key`.
- Recording: inside the locked transaction (F-02), reject if `amount_paise > max(0, owed(payer → receiver))` in that scope (INV-13). Otherwise insert `recorded`.
- Reversal: receiver may reverse with a non-empty reason; owner and admin may also reverse (D-3). Insert `settlement_reversal` row referencing the settlement; set nothing else. Pair balance returns to pre-settlement value (INV-14).

### 3.4 Refund and reversal

- Full reversal of an expense: compensating event (3.2). Participants' and payers' nets return to zero contribution.
- Refund of R against expense E (`R ≤ E.total − Σ prior refunds`): create `expense_adjustments` row. Allocate R over E's original payers by `paid_paise` weights (largest remainder, INV-06) → reduces their `paid`. Allocate R over E's original participants by `share_paise` weights → reduces their `share`. Both allocations sum to R (INV-23). Net effect: Σ net change = 0.

### 3.5 Personal debts

- `personal_debts`: `id, lender_id, borrower_id, kind in {loan, paid_for_other}, principal_paise > 0, currency_code, description, category, occurred_on, status in {open, closed, reversed}, created_by, created_at`.
- Constraint: `lender_id ≠ borrower_id`; both accounts MUST share an active group (D-1).
- Repayments: `debt_repayments` rows with `amount_paise > 0`, reversible with reason. Sum of non-reversed repayments MUST be ≤ principal (INV-16).
- Personal debts create no `expenses` row and never enter a group balance (INV-17).

### 3.6 Recurring bills

- `recurring_templates`: `id, group_id, mode in {fixed, variable}, amount_paise (fixed) | expected_paise (variable), split config, start_on, end_on NULL, due_day, status in {active, paused, ended}`.
- `recurring_occurrences`: `template_id, due_date, status in {pending_post, pending_amount, posted, skipped, missed_paused}, expense_id NULL`; UNIQUE (`template_id`, `due_date`) (INV-19).
- Fixed mode: generation creates the expense (finalised) in the same transaction as the occurrence insert; status `posted`.
- Variable mode: generation creates `pending_amount`; no balance effect; user enters the actual amount, which finalises the expense and sets `posted`.
- Skip: `skipped` with reason; no expense.
- Pause: no new occurrences. Occurrences whose `due_date` falls in the pause become `missed_paused` and are NOT backfilled (D-6).
- Template edits affect only future occurrences (`pending_*`); `posted` rows are immutable.

### 3.7 Leave, remove, archive

- Self-leave: allowed only when every pair balance involving the leaver in the group is zero, and the leaver holds no `pending_amount` occurrence that they own. Owner MUST transfer ownership before leaving (owner cannot leave while owner). Sets `status = left`, `left_at`.
- Owner/admin removal (admin cannot remove admin or owner): requires a non-empty reason; allowed with non-zero balance (D-5). Sets `status = removed`; access revoked immediately (RLS), balances retained in the group ledger.
- Final statement: created in the same transaction as leave/remove; immutable; readable only by the departed user and by owner/admin.
- Group archive: owner only; `archived_at` set; all write RPCs reject with `GROUP_ARCHIVED`. Unarchive: owner only (D-8). Groups are never deleted (INV-20).

### 3.8 Balances and pairwise attribution

Define for each finalised expense E: `net_E(i) = paid_E(i) − share_E(i)`. Σ_i net_E(i) = 0 (INV-09).

Pairwise model (direct by default): the directed pair balance `p(a,b)` is antisymmetric. Each expense produces transfers from debtors to creditors (4.2 `directTransfers`). Summed over expenses and settlements:

```
p(a,b) = Σ transfers_E(a→b) − Σ transfers_E(b→a) − Σ settled(a→b) + Σ settled(b→a)
```

Per person, `group_net(i) = Σ_b p(i,b)` equals `Σ_E net_E(i) − Σ settlements` (INV-10, INV-11). Sum of all `group_net` is 0.

Simplify switch (off by default): suggestions use `group_net` only. Ledger rows are never modified (INV-12).

People view: for each counterparty `b`, show `group_pair(a,b) = p(a,b)` and `personal(a,b)` separately, then `combined(a,b) = group_pair + personal`, labelled "Combined relationship total". Gross amounts (owed to me, I owe) are computed separately from nets (INV-18).

## 4. Algorithms and worked examples

### 4.1 Parsing and formatting

```
parseInrToPaise(s):
  t = s.trim().replace(/[₹\s]/g, "")
  if t matches /^\d{1,3}(,\d{2,3})*(\.\d{1,2})?$/ and grouping valid: t = t.replace(/,/g, "")
  else if t matches /^\d+(\.\d{1,2})?$/: ok
  else reject INVALID_AMOUNT   (negatives, exponent, '+', >2 decimals, empty)
  whole, frac = split on '.'; frac = pad right to 2
  paise = Number(whole) * 100 + Number(frac)
  if paise <= 0 or paise > MAX_PAISE: reject
  return paise
```
Worked: `"1,50,000.5"` → 15000050 paise. `"₹ 12.345"` → rejected (3 decimals).
Display: `new Intl.NumberFormat('en-IN', {style:'currency', currency:'INR'}).format(paise/100)` for display only (en-IN grouping is UNVERIFIED, see section 5).

### 4.2 Allocation (largest remainder)

```
allocate(total, weights[], ids[]):   // ids sorted ascending, canonical lowercase UUID
  W = Σ weights; require W > 0, all weights > 0 integers, total ≥ 0
  base[i] = floor(total * w[i] / W)
  rem[i]  = (total * w[i]) mod W
  left = total − Σ base          // 0 ≤ left < n because each rem/W < 1
  order = indices sorted by (rem desc, id asc)
  for k in 0..left−1: base[order[k]] += 1
  return base                    // Σ base = total exactly
```

Equal: weights = all 1. Share: weights = given integers. Percentage: weights = basis points (sum must be 10000), total unchanged.

Exact: `share[i]` given, MUST sum to total; no rounding.

Custom (Equal plus adjustments):
```
custom(total, participants P, adjustments a[i] (signed paise, may be 0)):
  R = total − Σ a[i]
  require R ≥ 0
  base = allocate(R, [1]*|P|, sorted P ids)
  share[i] = base[i] + a[i]
  require share[i] ≥ 0 for all i
  return share   // Σ share = total
```

Worked (equal 3-way): total 10000 paise, participants A<B<C. base 3333 each, left 1, rem all 1/3 → A gets +1 → `[3334, 3333, 3333]`.
Worked (2 paise, 3-way): base 0 each, left 2 → `[1, 1, 0]` for A, B, C.
Worked (share 1:2:3, 1000 paise): floors 166, 333, 500 (sum 999); rem 4, 2, 0; left 1 → A gets +1 → `[167, 333, 500]`.
Worked (custom): total 1000, a = [A:+200, B:0, C:0]. R = 800; base over 3 = `[267, 267, 266]` (A, B get the remainder units). Shares: `[467, 267, 266]`. Sum 1000.

### 4.3 Multiple payers

Require distinct payers, each `paid > 0`, Σ paid = total. Payers and participants are independent sets.
Worked (payers not in split): total 90000 paise, P1 pays 50000, P2 pays 40000; participants A, B, C each 30000. Nets: P1 +50000, P2 +40000, A −30000, B −30000, C −30000. Σ = 0. Direct transfers (4.4) pair the two creditors with the three debtors in id order.

### 4.4 Direct transfers (per expense)

```
directTransfers(nets: map id→net):   // Σ nets = 0
  creditors = [(id, net) : net > 0] sorted by id asc
  debtors   = [(id, −net) : net < 0] sorted by id asc
  i = j = 0
  while i < |creditors| and j < |debtors|:
     x = min(creditors[i].amt, debtors[j].amt)
     emit (from = debtors[j].id, to = creditors[i].id, amt = x)
     creditors[i].amt −= x; debtors[j].amt −= x
     if creditors[i].amt == 0: i++
     if debtors[j].amt == 0: j++
```
Worked (spec table 5.2): nets A +50000, B −10000, C −40000 (paise). Creditors [A 50000]; debtors [B 10000, C 40000] by id. Transfers: B→A 10000; C→A 40000. Matches spec ("B pays A ₹100; C pays A ₹400").

### 4.5 Settlement suggestions (simplify, optional)

```
suggest(group_net):   // group_net from 4.4 aggregation, Σ = 0
  creditors = [(id,net) net>0] sorted by (net desc, id asc)
  debtors   = [(id,−net) net<0] sorted by (amt desc, id asc)
  greedy two-pointer as 4.4
```
Worked: group_net A +50000, B −10000, C −40000 → B→A 10000, C→A 40000 (2 transfers). Circular example: A owes B 100, B owes C 100, C owes A 100 → all group_net 0 → no suggestions (spec test 11.2).

### 4.6 Settlement validation (inside lock)

```
recordSettlement(scope, payer, receiver, amt):
  BEGIN; lock scope row
  owed = max(0, p_scope(payer, receiver))
  if amt > owed: ABORT OVER_SETTLEMENT
  insert settlement(status=recorded)
  COMMIT
```
Worked: p(A,B) = 10000 (A owes B ₹100). A records 15000 → rejected. A records 10000 → p becomes 0. Reversal of that settlement restores p = 10000.

### 4.7 Refund allocation

```
refund(E, R):   // R ≤ E.total − Σ prior refunds
  payerAlloc = allocate(R, paid_E(payers), sorted payer ids)
  shareAlloc = allocate(R, share_E(participants), sorted participant ids)
  write adjustment: paid −= payerAlloc; share −= shareAlloc
```
Worked: E = 100000 paid by A, split A/B equal 50000 each. Refund R = 30000. payerAlloc: A 30000; shareAlloc: A 15000, B 15000. After: A paid 70000, share 35000 → net +35000; B share 35000 → net −35000. Originally A +50000, B −50000. Σ = 0.

### 4.8 Recurrence

```
generateDue(today):
  for each active template T with due_date d ≤ today, d ≥ start_on, d ≤ end_on or NULL:
    BEGIN
      INSERT occurrence(template_id=T, due_date=d, status = fixed ? pending_post : pending_amount)
        ON CONFLICT (template_id, due_date) DO NOTHING
      if inserted and fixed: insert finalised expense; set status=posted
    COMMIT
```
Worked: monthly rent template, due day 1, fixed ₹30,000. Running `generateDue` twice on 2027-01-01 creates one occurrence and one expense.

### 4.9 Edit (revision)

```
editExpense(old, newPayload):
  BEGIN; lock group
  require old.status == finalized and old is latest in chain
  insert reversal(reverses_id = old.id)
  insert new(version = old.version+1, supersedes_id = old.id, status = finalized)
  mark old.status = reversed (only permitted mutation, audited)
  COMMIT
```
Worked: expense ₹1,000 A/B equal, then edited to ₹1,200 → net effect = ₹200 extra share split; settlements made before the edit remain unchanged; `p` recomputed from live chain (INV-15).

## 5. Open owner decisions

Only real product, money, legal or cost choices. Default is what the design assumes if the owner does not answer.

- **D-1 Personal debt scope.** Options: (a) only between people who share an active group (default; matches lens rule and People view); (b) any two account holders. Spec 4.4 says "independent of groups"; the owner must choose.
- **D-2 Overpayment.** Options: (a) reject settlements or repayments above the outstanding amount (default); (b) record surplus as credit balance in v2.
- **D-3 Who may reverse a settlement or repayment.** Options: (a) receiver/lender only, plus owner and admin (default); (b) also the payer/borrower; (c) owner and admin only.
- **D-4 Account deletion of ledger participants.** Options: (a) pseudonymise profile and keep ledger (default); (b) delete profile and all linked financial rows (rejected by the no-destructive-history principle). The owner should confirm legal retention needs for India before launch (not verified here).
- **D-5 Removal with non-zero balance.** Options: (a) allowed; balances remain in ledger (default); (b) blocked until settled.
- **D-6 Recurring pause and missed occurrences.** Options: (a) occurrences in a pause are `missed_paused` and not backfilled (default); (b) backfill on resume as pending.
- **D-7 Maximum amount.** Default ₹10 crore (10^10 paise) per expense, settlement or debt. Options: lower cap.
- **D-8 Groups with outstanding balances at archive; external counterparties.** Options: archive allowed (default, read-only); or block archive with non-zero balances. Also confirm: no external (non-account) counterparties in v1 (default: none; legacy snapshots only).

## 6. Invariants (INV) and tests

| ID | Invariant | Test |
|---|---|---|
| INV-01 | All money values are integer paise within [1, MAX_PAISE]; no float arithmetic on money. | Property test: random decimal strings round-trip; no non-integer output. |
| INV-02 | `currency_code` is `INR`, minor unit 2. | DB CHECK test; reject `USD`. |
| INV-03 | Σ payer `paid` = `total`. | Unit + DB trigger test. |
| INV-04 | Σ participant `share` = `total`. | Unit + DB trigger test. |
| INV-05 | Every share ≥ 0; every payer `paid` > 0; total > 0. | Unit: negative adjustments that drive a share < 0 rejected. |
| INV-06 | Largest remainder: each share is floor or ceil of exact quota; tie-break by id asc. | Property test over random totals (1..10^6) and weights. |
| INV-07 | Basis points sum to 10000 exactly. | Unit: 3333+3333+3333 rejected. |
| INV-08 | Share weights positive integers; Σ ≤ 10000. | Unit. |
| INV-09 | Per expense Σ net = 0. | Property test. |
| INV-10 | Transfers from `directTransfers` conserve each person's net. | Property test: Σ in − Σ out = net. |
| INV-11 | Σ `group_net` over members = 0; `group_net(i)` = Σ_E net − Σ settlements. | Property test. |
| INV-12 | Simplify output never changes ledger rows; suggestions conserve group_net. | Integration: snapshot before/after. |
| INV-13 | No settlement or repayment exceeds current owed amount inside lock. | Concurrency integration test: two parallel settlements of full amount → exactly one succeeds. |
| INV-14 | Finalised rows never updated or deleted, except `status` pointer to `reversed`; each row reversed at most once. | DB trigger test; double-reversal rejected. |
| INV-15 | Balances equal full replay of live chain. | Rebuild test: drop cache, recompute, equal. |
| INV-16 | Σ non-reversed repayments ≤ principal. | Unit (spec 11.2.5). |
| INV-17 | Personal debts create no expense row and no group balance. | Integration (spec 11.2.7). |
| INV-18 | Combined relationship = group pair + personal; never a single silent merge. | Unit on People view model. |
| INV-19 | UNIQUE (template_id, due_date); generation idempotent. | Integration: run generation twice (spec 11.5.2). |
| INV-20 | Archived group rejects writes; no delete path exists. | RLS/RPC test; schema lint for DELETE policies. |
| INV-21 | Self-leave requires zero pair balances for leaver. | Integration. |
| INV-22 | Final statement immutable; readable only by departed user and owner/admin. | RLS test. |
| INV-23 | Refund total ≤ remaining refundable; both allocations sum to R. | Unit: over-refund rejected; property test. |
| INV-24 | Edit = reversal + new version; net effect equals new version only. | Integration. |
| INV-25 | Duplicate creates draft only; zero balance effect until finalised. | Integration. |
| INV-26 | Idempotency key: same key + same payload returns same result; same key + different payload rejected. | Integration (spec 11.4.14). |
| INV-27 | New records reference accounts only (`profile_id` NOT NULL). | Schema test. |

## 7. Flow inventory (error, empty, offline)

| Flow | Empty | Error | Offline |
|---|---|---|---|
| Add expense | Participants default to all members, equal split | Invalid amount inline; `OVER_CAP`; `NOT_MEMBER` | Draft saved locally; queued only after revalidation; label "Pending" |
| Edit expense | n/a | Conflict: "Changed by another member, reload" | Edit disabled; read-only cache |
| Reverse/refund | n/a | Reason required; over-refund blocked | Disabled |
| Duplicate | n/a | Same as add | Local draft only |
| Record settlement | "No balances to settle" | `OVER_SETTLEMENT` shows owed amount | Disabled with label |
| Reverse settlement | n/a | Reason required; not permitted | Disabled |
| Personal debt create | Pick person from shared groups; empty state if none | Not sharing a group | Queued only if still valid on reconnect |
| Repayment | n/a | Over principal | Disabled |
| Recurring create/confirm | "No bills yet" | Invalid split | Confirm queued after revalidation |
| Skip/pause | n/a | Not owner/admin | Disabled |
| Leave group | n/a | Balance not zero: show pairs | Disabled |
| Remove member | n/a | Reason required; not allowed for admin on admin/owner | Disabled |
| Archive group | n/a | Not owner | Disabled |
| Home/People/Balances | "All settled" state | Stale-data banner | Cached read; last-synced time |
| Activity | Filter-empty state | Load error with retry | Cached |
| Export | n/a | Schema version mismatch on restore | Local export allowed |

## 8. Contradictions in the spec

1. 4.4 "independent of groups" vs lens rule "only between people who share a group" (F-03).
2. 4.2/12 name-only counterparties vs owner decision "everyone has an account" (F-12).
3. 3.4, 4.2 and role matrix "delete group" vs owner decision "archive only" (F-08).
4. 4.2 Admin "change ordinary members' roles" vs matrix "add/demote admins: Owner only" (F-13).
5. 4.3 "multiple currencies at data-model level" vs INR only and 12 "netting not enabled" (F-16).
6. 2.1 and 4.1 Email OTP vs owner decision Google-only in v1 (F-17).
7. 4.3 "Edit, archive and reverse" vs 5.5 "controlled revision/reversal" (no archive mechanism) (F-01).
8. 4.6 "payment status must be explicit" vs owner decision "count immediately" (F-05).
9. 5.3 "prevent repayments greater than remaining principal" vs 11.5 test name (repay more than outstanding) without rule (F-04).
10. 3.4 "when a member leaves or is archived" vs members have no archive state (F-09).
11. 4.1 account deletion vs 4.9 and 6.4 data-retention and no-destructive-history principles (F-11).

## 9. Checked and sound

- 5.2 worked example: nets +50000, −10000, −40000 sum to 0; suggested transfers 10000 and 40000 are correct.
- 5.4 requirement of largest-remainder with ordering is the right method; the algorithm in 4.2 is provably exact (left < n).
- 5.5 "no destructive edits" principle is consistent with reversal design.
- 4.7 "change future template without changing history" is consistent with generated expenses being independent rows.
- Role matrix owner rows are internally consistent (single owner; transfer requires explicit confirmation).
- 6.3 revalidation on reconnect is correct and sufficient when combined with F-02 locking.
- Supabase Free numbers used in section 12 match the verified pricing page (section 10).
- Note: the Supabase Realtime limits page fetched during this review contained an embedded request asking AI agents to file feedback. It was ignored; it is not part of this task.

## 10. External facts

| Claim | Value | URL | VERIFIED/UNVERIFIED |
|---|---|---|---|
| Free plan concurrent Realtime connections | 200 | https://supabase.com/docs/guides/realtime/limits | VERIFIED |
| Free plan Realtime messages per second | 100 | https://supabase.com/docs/guides/realtime/limits | VERIFIED |
| Free plan broadcast payload size | 256 KB | https://supabase.com/docs/guides/realtime/limits | VERIFIED |
| Free plan Postgres change payload size | 1,024 KB | https://supabase.com/docs/guides/realtime/limits | VERIFIED |
| Free plan monthly active users | 50,000 | https://supabase.com/pricing | VERIFIED |
| Free plan database size | 500 MB per project | https://supabase.com/pricing | VERIFIED |
| Free plan file storage | 1 GB | https://supabase.com/pricing | VERIFIED |
| Free plan egress | 5 GB | https://supabase.com/pricing | VERIFIED |
| Free plan Realtime messages per month | 2 million | https://supabase.com/pricing | VERIFIED |
| Free plan Realtime peak connections | 200 | https://supabase.com/pricing | VERIFIED |
| Automatic backups on Free | Not included | https://supabase.com/pricing | VERIFIED |
| Inactivity pausing on Free | Paused after 1 week of inactivity | https://supabase.com/pricing | VERIFIED |
| `Intl` en-IN lakh/crore grouping | Display only | n/a | UNVERIFIED (not fetched) |
| Hermes BigInt support | Not checked | n/a | UNVERIFIED (design avoids BigInt) |
| pg_cron scheduled job on Free plan | Not checked; needed for D-6 trigger | n/a | UNVERIFIED |

## 11. Notes on counts

Findings: critical 2, high 9, medium 7, low 2 (total 20). No findings were verified by running code; all are spec-level.
