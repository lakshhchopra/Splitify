# L8 - Product behaviour and user flows

Review of `documents/Splitify_Product_Engineering_Specification.md` version 1.2.
Lens: what exactly happens when the user does X, for every X, in every state.
Date of review and of every external check: 2026-12-31.

Conventions used in this report:

- Amounts are written the way the app must display them (Indian grouping, for example `₹1,00,000.00`). "Paise" always means integer minor units.
- "Participant" means a person inside one group's ledger, whether or not they have an account. "Member" means a participant who has an account. "Placeholder" means a participant who has no account. These terms are defined in section 3.1.
- MUST / MUST NOT / SHOULD / MAY are normative.
- Decisions that belong to the product owner are labelled D1 ... D19 and collected in section 5. Every finding says whether it depends on one. Where a decision is open, the resolution is written for the recommended default so that the final specification is complete either way.
- Cross-lens notes name the other specialist (L1 ... L9) who owns the mechanics.

---

## 1. Executive summary

Specification v1.2 is strong on principles but leaves undefined the behaviours that decide whether the shared ledger can be trusted. Six gaps would have caused real damage:

1. Name-only people: "add people manually by name" and `local_persons` contradict "do not create a member from a display name", and nothing says what happens when that person later joins (F01).
2. Personal debts have no defined counterparty, visibility or consent model, and the four phrasings have no accounting meaning (F02).
3. Settlements: "status must be explicit" but no states exist, and any member can record a payment that the receiver cannot undo (F03).
4. Leaving, removal, archiving and deleting a group with non-zero balances are undefined, so debts can be stranded or erased (F04, F17).
5. "Restore" into a cloud-authoritative shared ledger is unsafe as written (F05).
6. With no push notifications, nothing defines how anyone learns of invitations, payments, edits or removal (F06).

Also undefined: edit / delete / refund semantics, form behaviour when totals change, money parsing and formatting, invite links when the app is not installed, recurring-bill posting, account deletion and offline states. Section 3 supplies the flow inventory, state models and field tables; section 5 lists 19 owner decisions with defaults.

---

## 2. Findings

Fifty findings: 5 critical, 14 high, 25 medium, 6 low. They are ordered by severity, then by how early in the build they bite.

### L8-F01 - Name-only people: three sections contradict each other and no claim path exists

- **Severity:** critical
- **Kind:** contradiction
- **Spec reference:** 2.1 "Add people manually by name."; 8 `local_persons`; 4.2 "Do not create an active group member using only a display name; a person must accept an invitation and authenticate to access the group."; 4.2 "Preserve historical participant-name snapshots for records created before a person joins or for external counterparties where appropriate"; 4.2 member fields "Authenticated profile/user ID" and status `invited`; 12 "name-only participant snapshots do not grant access".
- **Problem:** The spec simultaneously promises name-only people as a core feature, models a `local_persons` entity, and forbids members created from a name. "Records created before a person joins" implies a person can be in an expense before they have an account, but the member entity requires an authenticated profile id and has no state for "named, no account". The entity name `local_persons` suggests device-local rows, which cannot exist in a cloud-authoritative shared ledger (other members would never see them). Nothing defines who may link a name to an account later, what the joiner sees, or what happens to the history recorded under the name.
- **Failure scenario:** Asha creates "Goa Trip" for six friends. Two never install the app. If the implementer reads 4.2 strictly, Asha cannot put them in a split: the ₹18,000 villa is split four ways (₹4,500 each) instead of six ways (₹3,000 each), so four people are each over-charged ₹1,500 and the app is useless for the trip. If the implementer reads 2.1 and section 8 literally, the two names become device-local rows on Asha's phone; the other three members' phones compute different balances from the same group. Three weeks later Rahul installs the app and joins by link: a second identity "Rahul K" is created with a zero balance, while "Rahul" (the name) still owes ₹3,000 that nobody can now collect inside the app. If instead joiners may pick which name they are, a stranger holding a forwarded link claims the name that is owed ₹5,000.
- **Recommended resolution:**
  1. The specification MUST define three distinct things: (a) an **account member** - a participant with an authenticated profile; (b) a **placeholder participant** - a named person inside exactly one group, with no account and no access; (c) a **private contact** - a name in one user's private list, used only as the counterparty of personal debts (F02).
  2. `local_persons` MUST be removed. Nothing about a person may be device-local only. (b) is a `group_members` row with `profile_id IS NULL`; (c) is a row in a user-owned `contacts` table. Both live in PostgreSQL and sync like everything else. (Cross-lens: L2 owns the columns and constraints.)
  3. Every ledger line (expense payer, expense split, settlement payer and payee, recurring-template participant) MUST reference the group-scoped participant id (`group_members.id`) and MUST NOT reference `profiles.id` directly. This is what makes history survive joining, leaving, re-joining and account deletion.
  4. Placeholders: only Owner or Admin may create, rename or remove one. Name is 1-40 characters and MUST NOT equal (case-insensitively, after trimming) the display name of another active participant of the same group. A placeholder has no role, cannot sign in, and is shown everywhere with the label "Not on the app". A placeholder MAY be a payer, a split participant, a settlement payer or payee, and a recurring-template participant. Placeholders count toward the 50-participant group limit (section 3.6).
  5. The membership status enum MUST NOT contain `invited`. A pending invitation lives only in `group_invitations`. If a person must appear in expenses before they join, the Owner/Admin adds them as a placeholder and issues an invitation that targets that placeholder.
  6. Linking a placeholder to an account ("claim") MUST be possible only by: (a) accepting a **targeted invitation** that an Owner/Admin created for that placeholder, after the acceptor is shown the takeover preview (item 9) and explicitly confirms "Yes, this is me"; or (b) an Owner/Admin **link request** naming one active account member, which that member confirms from their "Needs attention" list. A joiner MUST NOT be able to choose a placeholder for themselves from a generic link or QR code.
  7. Claiming MUST NOT rewrite ledger rows. The placeholder row gets `merged_into_member_id` = the account's own participant row. Every balance function resolves a participant to `coalesce(merged_into_member_id, id)`. Depth is exactly one: the target MUST be an account participant of the same group that is not itself merged. A merged placeholder MUST NOT be offered in any picker; new records use the account participant.
  8. Unlink: Owner/Admin only, reason required, audit event written, the affected member receives an inbox notice. Unlinking clears the pointer; records created after the link stay with the account member, records created before it return to the placeholder.
  9. Takeover preview (shown to the acceptor or confirming member) MUST show: the placeholder name, the number of expenses and settlements that name appears in, and its current net balance in the group, for example "You will take over 'Rahul': 12 expenses, 1 payment, balance: you owe ₹2,350.00".
  10. Removing a placeholder: if it appears in no ledger line the row is deleted; otherwise its status becomes `removed` and it is treated exactly like a former member (F04).
  11. Given up: two placeholders cannot be merged with each other in v1 (an Admin corrects the affected expenses instead).
  12. Testable: create a placeholder with three expenses and a net of -₹2,350.00; issue a targeted invitation; accept; the member's net equals -₹2,350.00 plus their own activity; no row in `expense_splits` changed; unlink restores the previous two balances exactly.
- **Owner decision:** Yes - D1 (allow placeholders in groups, recommended; or account-only groups).

### L8-F02 - Personal debts: counterparty, visibility, consent and the four phrasings are undefined

- **Severity:** critical
- **Kind:** ambiguity
- **Spec reference:** 2.1 "Person-to-person lending and borrowing independent of groups."; 4.4 "I lent money. I borrowed money. I paid on someone's behalf. Someone paid on my behalf."; 4.4 "A loan is not an expense. Do not count a loan principal as consumption/spending in expense analytics."; 5.3; 3.3 "Group (required for group expenses; optional for personal debts)"; 3.5.
- **Problem:** The spec never says who the other person is (an account or a name), whether that person sees the record, or whether they must accept it. All four phrasings are first-person, which suggests a private notebook, but 5.3 speaks of "a receivable for the lender and a payable for the borrower" as if both sides held the record, and 3.3 offers a group for a personal debt although 4.4 says debts are independent of groups. "Lent" versus "paid on someone's behalf" has no stated difference; neither does "borrowed" versus "someone paid on my behalf", although the second of each pair is consumption and the first is not.
- **Failure scenario:** Asha records "I lent Vikram ₹50,000". (a) If the implementer makes debts shared and effective immediately, Vikram's Home shows "You owe ₹50,000" for a loan he disputes; anyone can push a false debt onto anyone whose email they know, and with no push notifications the victim finds out only by opening the app. (b) If the implementer makes debts private but a later screen assumes they are shared, the People view shows Vikram nothing while Asha believes he has been told. (c) "Someone paid on my behalf: movie tickets ₹1,200" is counted as spending by one engineer and excluded as "a loan" by another; the monthly summary is wrong by ₹1,200 either way for someone. (d) A debt saved with a group attached appears in that group's relationship totals and is counted twice.
- **Recommended resolution:**
  1. In v1 a personal debt MUST be a **private, single-owner record**: only the user who recorded it can read it. The counterparty is one of that user's private contacts. Nothing is shown or sent to the counterparty, even when the contact is linked to an account.
  2. The debt form and the debt detail screen MUST display "Only you can see this".
  3. A personal debt MUST NOT have a group. The words "optional for personal debts" in 3.3 MUST be deleted; the expense form always requires a group (F21).
  4. A contact has a display name (1-40 characters) and MAY be linked by its owner to the profile of a person the owner shares, or has shared, a group with. The link is private, needs no consent, and exists only so that the People view can show one row per human (F12, flow N).
  5. The four phrasings MUST map to two stored fields, `direction` and `kind`:

     | Phrase in the app | `direction` | `kind` | Effect on the owner's spending analytics |
     |---|---|---|---|
     | I lent money | `they_owe_me` | `loan` | none |
     | I borrowed money | `i_owe_them` | `loan` | none |
     | I paid on someone's behalf | `they_owe_me` | `on_behalf` | none (it is their consumption) |
     | Someone paid on my behalf | `i_owe_them` | `on_behalf` | counts as the owner's spending, full amount, in the chosen category, on the debt date |

  6. Category is shown only for `on_behalf` records (default "Other"). Tags, description and note apply to all four.
  7. Outstanding principal of a debt = principal minus the sum of its non-voided repayments, and MUST never be negative (F50).
  8. Explicit v1 non-goals to add to 2.3: interest, due dates and reminders on personal debts, attachments on personal debts, shared (two-sided) personal debts, automatic offsetting of opposite debts.
  9. Row Level Security for `contacts`, `personal_debts` and `debt_repayments` is owner-only (cross-lens: L2, L4).
  10. Testable: user B, who is the linked profile of A's contact, cannot read A's debt by any API path; "someone paid on my behalf ₹1,200, Entertainment" adds ₹1,200 to A's Entertainment total for that month; "I lent ₹50,000" changes no spending total.
- **Owner decision:** Yes - D2 (private notebook, recommended; or shared debts with acceptance).

### L8-F03 - Settlements: no status model, and a receiver cannot undo a payment recorded against them

- **Severity:** critical
- **Kind:** missing requirement
- **Spec reference:** 4.6 "Payment status must be explicit."; 4.6 "Never mark a payment as externally verified unless a trusted payment provider confirms it."; 4.2 matrix "Add expense/settlement/note/attachment: Member Yes" and "Edit or reverse own transaction"; 4.2 "edit or reverse only their own records".
- **Problem:** A status is demanded but no states, transitions or balance effects are given. The matrix lets any member record a payment between any two people. "Own record" is undefined, and under the natural reading (the author) a receiver who did not author a payment cannot reverse it. Nothing says whether the receiver must confirm, what partial or excess payments do, or how a payment is corrected.
- **Failure scenario:** In "Flat 302" Rahul owes Priya ₹4,000. Rahul, or a third member Dev by mistake, records "Rahul paid Priya ₹4,000, cash". The balance becomes zero at once. Priya receives no notification because v1 has none. Priya is a Member and not the author, so the matrix forbids her from reversing it; only an Admin can, and if Rahul is the Owner nobody can. If, to avoid this, the implementer makes receiver confirmation mandatory, every payment to a placeholder or to a person who rarely opens the app stays pending for ever and balances never clear.
- **Recommended resolution:**
  1. A settlement belongs to exactly one group and one currency (F49). It has a payer participant and a payee participant, which MUST differ, an amount greater than zero, a payment date not later than today, a method (`cash`, `upi`, `bank_transfer`, `other`), an optional note and up to three attachments.
  2. Status values and transitions MUST be exactly: `recorded` -> `confirmed`; `recorded` -> `reversed`; `confirmed` -> `reversed`. `reversed` is terminal. There is no `verified` status in v1.
  3. Balance effect: `recorded` and `confirmed` count; `reversed` does not. A payment takes effect when it is recorded; confirmation is an acknowledgement, not a gate.
  4. If the author is the payee, the settlement is created directly as `confirmed`.
  5. Who may record: an Owner or Admin may record a payment between any two participants. A Member may record a payment only when the Member is the payer or the payee. (This is narrower than the v1.2 matrix; see D3.)
  6. Who may confirm: only the payee, and only if the payee is an account member. For a placeholder or former-member payee the screen shows "Receiver is not on the app" and no confirm action.
  7. Who may reverse: the author, the payer, the payee, an Admin or the Owner. A reason is required, chosen from "Recorded by mistake", "Wrong amount", "Wrong person", "Payment not received", "Duplicate", "Other", plus optional text up to 200 characters. "Not received", offered to the payee, is this reversal with the reason preset.
  8. The amount, payer, payee and date of a settlement MUST NOT be edited. "Correct this payment" is a single guided flow that reverses the record and opens a new pre-filled form. Note, method and attachments may be changed by the author.
  9. Every settlement MUST display "Recorded by <name> - not verified by Splitify". A confirmed one adds "Receiver confirmed on <date>". An attachment never changes status.
  10. A payment recorded by someone other than the payee creates a "Needs attention" item for the payee with Confirm and Not received actions; a payment recorded by a third party also creates an inbox notice for the payer (F06).
  11. Partial payments are simply payments smaller than the suggestion. If the amount exceeds what the payer owes in the group, or the payer owes nothing, the form MUST show a blocking confirmation such as "Rahul owes ₹300.00 in this group. Recording ₹500.00 means Priya will owe Rahul ₹200.00." with Continue, Change amount and, when the direction looks inverted, Swap payer and receiver. It is not a hard block, because advance payments are real events.
  12. Testable: a Member who is neither party gets a permission error from the server; the payee can reverse a payment authored by someone else; reversing restores every participant's previous net exactly; a second reversal of the same settlement is an idempotent no-op.
- **Owner decision:** Yes - D3 (trust model and who may record).

### L8-F04 - Non-zero balances at leave, removal, archive and delete: debts can be stranded or erased

- **Severity:** critical
- **Kind:** missing requirement
- **Spec reference:** 3.4 "Preserve historical transactions when a member leaves or is archived."; 4.2 "A user who is removed immediately loses access to future group reads and writes, while their historical financial contributions remain in the ledger."; 2.1 "Create, edit and archive groups"; 3.4 "archive/delete controls"; 4.2 Owner "delete/archive the group".
- **Problem:** The spec keeps the history of a departed member but never says what happens to their balance, whether leaving or removal is allowed while money is owed, whether the remaining members can still settle with them, what "archive" freezes, whether archived balances still count in totals, or what deleting a group does to other people's records.
- **Failure scenario:** (a) Dev owes ₹6,200 in "Flat 302" and is removed. If the balance screen lists only active members, ₹6,200 of other people's receivables disappears and the group's nets no longer sum to zero. (b) If instead removal is blocked until the balance is zero, an Owner cannot remove a hostile member who refuses to pay. (c) The Owner owes ₹10,000, deletes the group, and five other people lose their entire history and receivables without being told. (d) The group is archived while Asha is owed ₹900: if archived groups are left out of Home, her "owed to you" silently drops by ₹900; if an archived group is fully read-only she can never record the repayment.
- **Recommended resolution:**
  1. Invariant: for every group and currency, the sum of the nets of ALL participants (active, left, removed, placeholder; merged placeholders resolved per F01) MUST be zero. Former participants MUST stay in balance computation and MUST be listed under "Former members" on the Balances tab while their net is not zero.
  2. Leave: allowed with a non-zero balance after a warning that states the amount ("You owe ₹6,200.00 in this group. If you leave you will no longer see it. The others can still record your payments."). Leaving requires connectivity and no unsent changes for that group. Before leaving, the app MUST offer "Export this group (CSV)". The Owner cannot leave (F17).
  3. Remove: allowed regardless of balance. The confirmation MUST show the target's balance and require a reason (3-200 characters). The removed person receives an inbox notice "You were removed from <group>" without the reason text.
  4. After leaving or removal, the person MUST NOT be added to a new expense or to an edit that adds participants, whatever the expense date. A settlement MAY name a former participant as payer or payee so that the residual can be cleared, and settlement suggestions include former participants, labelled "left" or "removed".
  5. Archive: Owner or Admin, allowed with non-zero balances after a warning listing them. In an archived group the only permitted writes are: record, confirm or reverse a settlement; leave; remove a member; transfer ownership; unarchive; export. Every other write MUST be rejected by the server with a `group_archived` error. Balances of archived groups MUST still count in Home and People totals.
  6. Delete: Owner only. The server MUST reject deletion unless every participant's net is zero in every currency, or no other active account member exists. The Owner must type the group name. Deletion is soft for 30 days: members see the group under "Recently deleted", read-only, with export; the Owner may restore it; all active members receive an inbox notice naming the Owner and the purge date. After 30 days the group, its records and its stored images are purged.
  7. Testable: remove a member with net -₹6,200.00, then verify nets still sum to zero, the member is listed as former, a settlement from them can be recorded, and an expense naming them is rejected; deleting a group with a non-zero net is rejected with a specific error; an archived group still contributes to the Home total.
- **Owner decision:** Yes - D4 (allow with warning, recommended; or block until settled; and the group-deletion policy).

### L8-F05 - "Restore" has no safe meaning in a cloud-authoritative, shared ledger

- **Severity:** critical
- **Kind:** logical flaw
- **Spec reference:** 2.1 "Local backup/export and restore."; 4.9 "Import/restore with validation and a preview."; 4.9 "Never overwrite existing data without confirmation."; 6.3 "Supabase PostgreSQL is the authoritative source of truth for shared groups and financial records."; 11 "Backup restore validates schema version."
- **Problem:** Restore was specified for a device-local product. In v1.2 the data is shared, live and permissioned. "Never overwrite without confirmation" implies that overwriting shared data is acceptable with one person's confirmation. No rule says what a restore may touch.
- **Failure scenario:** Dev exports a backup on 1 December while he is an Admin. He is removed on 5 December. On 6 December he restores. If restore writes rows by id into the cloud it re-creates his membership and Admin role, resurrects four expenses deleted since, reverts an expense edited from ₹1,200 to ₹1,500, and duplicates two payments that were re-recorded. Even an honest restore by an active member rewinds every other member's ledger to the export date. If instead restore only rewrites the local cache, it does nothing, because the cache is replaced by the next sync.
- **Recommended resolution:**
  1. Restore MUST NOT write into any existing group and MUST NOT update or delete any existing row, with or without confirmation. The sentence "Never overwrite existing data without confirmation" MUST be replaced by "Import never overwrites or deletes existing data."
  2. v1 offers two imports, both of which only create new rows owned by the importer: (a) **Import a group as a new group** - the importer becomes Owner; every other person in the file becomes a placeholder; records keep their amounts, dates, split inputs and deleted / reversed status; original author names and timestamps are kept as text in `original_*` fields; every imported record is flagged "Imported"; invitations, roles, join requests and unread state are not imported; images are imported only if the backup file contains the image bytes. (b) **Import my private data** - contacts, personal debts and repayments, created as new rows.
  3. The same backup MUST NOT be imported twice by the same user: enforce uniqueness on (importer, source export id, source group id) and show "You already imported this backup on <date>".
  4. Validation before any write: supported `format_version` (a newer major version is rejected with "Update the app to import this backup"); checksum; size limit; every record passes the same domain validators as a live write (payers sum to total, splits sum to total, known currency, valid dates). Import is all-or-nothing per group.
  5. Preview before confirmation: group name, number of people, expenses, payments, date range, the net balance of each person as computed from the file, and what will not be imported.
  6. "Re-download my data" (clear the local cache and sync again) is a separate Profile action and MUST NOT be called restore.
  7. The export file MUST be able to include image bytes on request, otherwise it is not a backup of attachments (F36).
  8. Testable: importing a file never changes the row count or content of any pre-existing table row; a removed member's import creates only a new group in which they are the sole account member; a tampered file with unbalanced splits is rejected with no partial data.
- **Owner decision:** Yes - D5 (import-as-new, recommended; or export only in v1).

<!-- L8-APPEND-POINT -->
