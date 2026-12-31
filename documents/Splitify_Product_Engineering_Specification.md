# Splitify — Product Requirements & Engineering Specification
**Version:** 1.2  
**Status:** Finalised product baseline — Splitify; account-required, collaborative groups, group RBAC and payment attachments  
**Product type:** Account-based, cloud-synchronised mobile expense-sharing application  
**Platforms:** Android and iOS  
**Primary market assumption:** India-first (INR), with multi-currency-ready data structures

---

## 1. Product vision

Build a premium, extremely simple mobile application for tracking shared expenses, monthly bills, person-to-person debts, repayments and settlements.

The application must make complex financial calculations invisible to the user. Adding an expense should take seconds; the system should accurately calculate who owes whom, preserve the history and make settlement easy.

The product is intended for local testing and practical small-group use. It is not a subscription SaaS product. Avoid paid infrastructure and unnecessary operational complexity.

### Product principles

1. **Simple on the surface, rigorous underneath.**
2. **Account required:** every user must authenticate before accessing app functionality.
3. **Collaborative by design:** group data is shared and synchronised across authorised members.
4. **Financial correctness over convenience shortcuts.**
5. **One consistent accounting engine** used by every screen and data source.
6. **No destructive financial history edits:** use auditable reversals and adjustments.
7. **Premium native-feeling UX:** fast, restrained, accessible and uncluttered.
8. **Free/open-source-first infrastructure, with explicit quota and reliability limits.**

## 2. Product scope

### 2.1 Core features — initial release

- Mandatory account authentication before app access.
- Google sign-in as the primary authentication option.
- Email OTP as an alternative authentication option.
- Authenticated user profile and account lifecycle, including profile settings.
- Create, edit and archive groups.
- Add people manually by name.
- Group-level Owner, Admin and Member roles with backend-enforced permissions.
- Member invitations, join approval, removal and role changes.
- Live multi-device group synchronisation.
- Add expenses and assign one or more payers.
- Equal, exact amount, percentage, share-based and custom splits.
- Split among any selected subset of group members.
- Person-to-person lending and borrowing independent of groups.
- Partial and full repayments.
- Settlement suggestions and settlement recording.
- Expense categories and custom tags.
- Recurring expense templates and monthly bill tracking.
- Activity timeline.
- Monthly and group summaries.
- Local backup/export and restore.
- Light and dark themes.

### 2.2 Subsequent release features

- Basic receipt OCR and automatic data extraction.
- Item-level bill splitting.
- UPI deep links and payment reference capture.
- Push/local reminders.
- CSV/PDF exports.
- Budgets and richer analytics.
- Conflict-resolution UX for cloud synchronization.

### 2.3 Explicit non-goals for initial release

- Payment processing or holding user funds.
- Automatically confirming UPI/bank payments.
- Bank account aggregation.
- Mandatory phone number authentication.
- Paid subscription or membership features.
- Social feed or chat platform.
- AI-powered financial advice.
- Microservices or multiple backend services.
- Full collaborative offline conflict resolution in the first release.
- Custom user-defined role types in the first release; use predefined roles with granular permission checks.

---

## 3. User experience and navigation

Use five primary destinations:

1. **Home** — net position, amount owed to the user, amount the user owes, pending actions and recent activity.
2. **Groups** — group list, group balances, monthly spending and group details.
3. **Add** — central action sheet for expense, personal debt, settlement and recurring bill.
4. **Activity** — consolidated transaction timeline with filters.
5. **Profile** — identity, settings, backup, appearance and account options.

### 3.1 Home screen

Show only the information needed to answer:

- How much am I owed?
- How much do I owe?
- What needs attention?

Show a net position only with a clear explanation of how it is calculated. Avoid excessive dashboard cards and charts.

### 3.2 Add flow

The add action opens a compact bottom sheet with:

- Add expense
- Add personal debt
- Record settlement
- Create recurring bill

Expense entry should progressively disclose advanced options. Default to an equal split when the user selects participants and has not chosen another method.

### 3.3 Expense form

Fields:

- Amount
- Description
- Category
- Date
- Group (required for group expenses; optional for personal debts)
- Paid by (one or more payers)
- Split participants
- Split method
- Notes and optional comments (initial release).
- Optional image attachments for receipts, bills and payment proof (initial release, quota-aware).
- Tags (optional)
- Recurrence template (optional)

Payers and beneficiaries/participants are independent. The payer does not have to participate in the split, and participants do not have to be payers.

### 3.4 Group detail

Tabs or clearly separated sections:

- Overview
- Expenses
- Balances
- Members
- Bills
- Settings (group name, currency, member roles, invitations, permissions and archive/delete controls)

Show group-level totals, each person's net position and settlement suggestions. Preserve historical transactions when a member leaves or is archived.

### 3.5 People view

Provide a unified relationship view for each person:

- Total they owe the current user.
- Total the current user owes them.
- Shared groups.
- Personal loans.
- Shared expenses.
- Settlement history.

Clearly distinguish gross amounts from net amounts.

### 3.6 Design system

Visual direction: Apple-inspired premium minimalism, not a direct copy of Apple UI.

- Neutral backgrounds and surfaces.
- Restrained accent colour.
- Clear typography hierarchy.
- Consistent spacing and corner radii.
- Subtle glass effects only where useful (e.g. overlays/navigation), not on every card.
- Native-feeling transitions and gestures.
- Light and dark themes.
- Accessible contrast, dynamic text sizing and touch targets.
- Skeleton, empty, loading, offline, error and success states for all important flows.
- Avoid decorative animation that slows down financial tasks.

Create reusable tokens for colour, typography, spacing, radius, elevation and motion. Do not hardcode styling values throughout screens.

---

## 4. Functional requirements

### 4.1 Mandatory authentication

There is no guest mode and no anonymous access to app functionality. The authentication gate must appear before the user can access Home, Groups, Add, Activity or Profile.

**Google sign-in (primary)**
- Use Supabase Auth with Google OAuth.
- Use an Expo-compatible OAuth/deep-link flow.
- Persist sessions securely using platform-secure storage.
- Do not put service-role keys or OAuth client secrets in the app.

**Email OTP (alternative)**
- Offer passwordless email OTP through Supabase Auth.
- Verify current provider email-delivery restrictions. Configure a suitable SMTP provider for reliable production delivery.
- Do not assume SMTP delivery is unlimited or free; document provider quotas and pricing.

**Account lifecycle**
- Support sign out, session expiry, account deletion request and data export.
- A user must have a valid authenticated session for all protected screens and API operations.
- If the session expires, preserve unsent local drafts safely and return the user to authentication.
- Never expose group data while signed out.
- Do not provide guest, anonymous-auth or local-only account creation flows.

### 4.2 Groups, members and role-based access control

- Users can find/invite existing accounts by email or supported user lookup. Do not create an active group member using only a display name; a person must accept an invitation and authenticate to access the group.
- Preserve historical participant-name snapshots for records created before a person joins or for external counterparties where appropriate; these snapshots never grant app access.

Group fields:
- ID
- Name
- Description
- Icon/image reference
- Default currency
- Category
- Created timestamp
- Archived timestamp
- Optional monthly cycle settings

Every person who actively joins and accesses a shared group must have an authenticated account. A group may retain historical participant snapshots for past transactions, but a non-account person cannot sign in or access the group.

Member fields:
- Group ID
- Authenticated profile/user ID
- Display name snapshot where required
- Role (`owner`, `admin`, `member`)
- Join date, invited-by user and accepted-at timestamp
- Leave/archive date
- Membership status (`invited`, `active`, `left`, `removed`)

**Role model (v1):**
- **Owner:** one active owner per group; full permissions; can change group settings, appoint/remove admins, remove members, transfer ownership and delete/archive the group. Ownership transfer must require explicit confirmation.
- **Admin:** can edit group details, invite/approve members, remove ordinary members, change ordinary members' roles, manage group settings and moderate group expenses/attachments. Admins cannot remove or demote the owner, transfer ownership or delete the group. Admin-vs-admin restrictions must be explicit and safe.
- **Member:** can view group information, add expenses, settlements, notes and attachments, and edit or reverse only their own records subject to audit rules. Members cannot manage membership or group settings.

**Permission matrix (v1):**

| Action | Owner | Admin | Member |
|---|---|---|---|
| View group and financial history | Yes | Yes | Yes |
| Add expense/settlement/note/attachment | Yes | Yes | Yes |
| Edit or reverse own transaction | Yes | Yes | Yes, subject to audit rules |
| Edit/moderate another member's transaction | Yes | Yes | No |
| Edit group settings | Yes | Yes | No |
| Invite/approve members | Yes | Yes | No |
| Remove ordinary members | Yes | Yes | No |
| Add/remove or demote admins | Yes | No | No |
| Transfer ownership/delete group | Yes | No | No |

**Permission enforcement:**
- Implement a central permission matrix and policy functions; do not scatter role-name checks through screens.
- Enforce every permission in PostgreSQL Row Level Security and trusted server-side functions, not only in the client UI.
- Validate actor, group membership, target member and role hierarchy on every privileged operation.
- Prevent privilege escalation, self-promotion, removal of the final owner and unauthorised role changes.
- Record role changes, invitations, removals and setting changes in `audit_events`.
- Show a clear confirmation and reason field for sensitive actions such as removing a member or transferring ownership.

**Invitations:** support in-app invitation by user lookup/email and secure invite links/QR in the initial collaborative release. Use high-entropy, single-use or bounded-use, revocable and expiring tokens; rate-limit attempts. An invitation grants access only to its specific group after acceptance. A user who is removed immediately loses access to future group reads and writes, while their historical financial contributions remain in the ledger.

### 4.3 Expense management

Support:
- Single payer.
- Multiple payers.
- Equal split.
- Exact amount split.
- Percentage split.
- Share/weight split.
- Custom split.
- Excluded participants.
- Payer not included in the split.
- Multiple currencies at the data-model level.
- Category and multiple tags.
- Notes, comments and optional image attachments.
- Edit, archive and reverse.
- Duplicate expense.
- Refund/credit adjustment.
- Expense history.

Validation:
- Total payer contributions must equal the expense total.
- Split allocations must equal the expense total after deterministic rounding.
- Percentage allocations must total exactly 100% within the defined validation precision.
- Share weights must be positive and valid.
- No negative expense or split values unless represented by a dedicated refund/adjustment type.
- Prevent duplicate submissions with idempotency keys where remote writes exist.

### 4.4 Personal debts

Personal debts work independently of groups.

Supported actions:
- I lent money.
- I borrowed money.
- I paid on someone's behalf.
- Someone paid on my behalf.
- Record partial repayment.
- Record full repayment.
- Reverse an incorrectly recorded repayment.
- Add description, date, category/tag and optional note.

A loan is not an expense. Do not count a loan principal as consumption/spending in expense analytics. Track the receivable/payable separately.

### 4.5 Notes, comments and image attachments

- Allow a short note/description on each expense and settlement (e.g. “electricity bill for December” or “paid via UPI”).
- Allow optional comments on a transaction, with author and timestamp.
- Allow image attachments on expenses and settlements: receipt photos, bill screenshots and payment screenshots.
- Store image bytes in a private Supabase Storage bucket; store only metadata and object path in PostgreSQL.
- Use strict bucket policies tied to active group membership and the relevant transaction. Never make receipts/payment screenshots public.
- Generate short-lived signed URLs only after authorization. Re-check access when downloading.
- Compress and resize images on-device before upload; support JPEG, PNG and WebP. Strip EXIF location metadata where feasible.
- Set an app-level target limit (e.g. 5 MB per compressed image) below the provider maximum; allow a small bounded number of attachments per transaction. Validate MIME type and actual file content server-side.
- Uploads must be retryable and idempotent. Show pending, uploaded and failed states; do not show a false success.
- Deleting an attachment must remove or tombstone its metadata and securely remove the object according to retention rules. Preserve audit history for transaction changes.
- Do not treat an uploaded payment screenshot as verified proof of payment. It is user-supplied evidence only.

### 4.6 Settlements

- Suggest transfers that reduce outstanding balances.
- Support full and partial settlement.
- Record payment method (cash, UPI, bank transfer, other).
- Capture optional reference/note.
- Payment status must be explicit.
- A user-entered payment record is not proof of a bank/UPI transaction.
- Never mark a payment as externally verified unless a trusted payment provider confirms it.
- Reverse a settlement with an auditable compensating event.

Debt simplification may be used to suggest fewer transfers, but must not modify original expense or debt records.

### 4.7 Recurring expenses and monthly bills

A recurring expense is a template that generates separate expense instances.

Support:
- Daily, weekly, monthly, yearly and custom recurrence.
- Start date and optional end date.
- Due date.
- Amount and split configuration.
- Pause, resume and skip occurrence.
- Change future template without changing historical instances.
- Prevent duplicate generation using a unique occurrence key.
- Monthly overview and outstanding amounts.

A new month must not reset or erase outstanding historical balances.

### 4.8 Categories, tags and analytics

Default categories may include:
- Rent
- Utilities
- Groceries
- Food
- Transport
- Entertainment
- Healthcare
- Travel
- Shopping
- Subscriptions
- Household
- Other

Allow user-defined tags and categories. An expense may have multiple tags.

Analytics:
- Monthly expense trend.
- Category breakdown.
- Group spending.
- Person-wise contributions and shares.
- Outstanding debts.
- Money lent versus borrowed.
- Recurring expenses.
- Comparison with previous periods.

Keep analytics separate from the main expense-entry flow.

### 4.9 Export and backup

Initial release:
- Export a complete account-accessible backup in a versioned, documented format, including authorised group data and attachment references.
- Import/restore with validation and a preview.
- Export CSV for expenses and settlements.
- Never overwrite existing data without confirmation.
- Include schema version and export timestamp.
- Avoid exporting authentication secrets or access tokens.

Later:
- PDF monthly statements.
- Scheduled cloud backup/retention enhancements.
- Receipt export.

---

## 5. Accounting rules — critical

The accounting engine is the highest-risk component. It must be a pure, deterministic module with comprehensive tests and no UI dependencies.

### 5.1 Money representation

- Never use floating-point values for money.
- Store amounts as integer minor units (e.g. paise for INR).
- Store ISO currency codes.
- Define currency exponent/precision through a currency metadata table or library.
- Never add different currencies without an explicit conversion operation.
- Store original amount and currency even when a converted reporting value is available.
- Store exchange rate, rate timestamp/source and rounding policy for conversions.

### 5.2 Expense accounting

For each expense:
- Record the total amount.
- Record payer contributions.
- Record each participant's allocated share.
- Payer contributions must sum to total amount.
- Participant shares must sum to total amount.
- Calculate each person's net contribution as paid amount minus allocated share.
- A positive net means the person is owed money; a negative net means the person owes money.

Example:

| Person | Paid | Share | Net |
|---|---:|---:|---:|
| A | ₹1,500 | ₹1,000 | +₹500 |
| B | ₹900 | ₹1,000 | -₹100 |
| C | ₹600 | ₹1,000 | -₹400 |

Suggested settlements: B pays A ₹100; C pays A ₹400.

### 5.3 Personal debt accounting

Represent principal and repayments distinctly. A loan creates a receivable for the lender and a payable for the borrower. Repayments reduce the outstanding principal. Prevent repayments greater than the remaining principal unless an explicit overpayment/credit workflow is used.

### 5.4 Rounding

- Use deterministic largest-remainder allocation for splits that cannot divide evenly.
- Define a stable tie-break rule, such as stable participant ID ordering.
- Ensure allocated minor units exactly equal the original total.
- Test very small amounts and uneven participant counts.

### 5.5 History and reversals

Do not silently mutate or delete finalized financial events.

- Drafts may be edited freely.
- Finalized expenses may be edited through a controlled revision/reversal workflow.
- Settlements must be reversed with compensating records.
- Keep audit metadata: actor, timestamp, operation, reason and affected entity.
- Derived balances must be rebuildable from authoritative transaction records.

### 5.6 Balance calculation

Implement separate functions for:
- Expense split calculation.
- Per-expense participant net.
- Group balance.
- Person-to-person debt balance.
- Overall person relationship balance.
- Settlement suggestion generation.
- Monthly summaries.

Avoid double-counting group expenses and personal debts. Show group-derived and personal-debt balances separately where needed, then calculate a clearly labelled combined relationship total.

---

## 6. Technical architecture

### 6.1 Recommended stack

**Mobile**
- React Native
- Expo
- TypeScript
- Expo Router

**Local persistence**
- SQLite via Expo SQLite
- Drizzle ORM
- Versioned database migrations

**Remote services (required for shared app operation)**
- Supabase Auth for mandatory user accounts
- Supabase PostgreSQL as the authoritative shared data store
- Supabase Storage for private receipt/payment image files
- Supabase Realtime for live group updates
- Server-side functions for privileged operations, invitation acceptance and sensitive workflows

**UI**
- NativeWind or a similarly lightweight styling approach
- Custom design token and component system
- React Native Reanimated
- React Native Gesture Handler
- Lucide icons

**State/data**
- Zustand for local UI/application state
- TanStack Query for remote server state when cloud features are enabled
- React Hook Form
- Zod

**Testing**
- Jest
- React Native Testing Library
- Maestro for end-to-end mobile tests
- Database integration tests for migrations and transaction behaviour

**Build**
- Expo Application Services where suitable; verify current free-tier/build limits.
- Local Android builds remain an option.
- GitHub for source control and CI where free-tier limits are sufficient.

### 6.2 Architecture style

Use a modular monolith. Do not introduce microservices.

Suggested layers:
1. Presentation: screens, components and navigation.
2. Application: use cases and orchestration.
3. Domain: accounting rules, entities and validation.
4. Data: repositories, SQLite, Supabase adapters and synchronization.
5. Platform: notifications, secure storage, deep links and file access.

The domain/accounting layer must not import React Native, Expo, Supabase or SQLite.

### 6.3 Cloud-authoritative collaboration with offline tolerance

- Supabase PostgreSQL is the authoritative source of truth for shared groups and financial records.
- SQLite is a local cache and offline read store, not an independent guest-mode database.
- Require authentication before any feature access.
- All writes go through repository/use-case interfaces and are validated by database constraints, RLS and trusted server-side policies.
- Use database transactions for multi-record financial operations.
- Use an outbox/queue for retryable offline actions, with idempotency keys and conflict detection. Do not silently overwrite a newer server record.
- Realtime events notify clients of committed changes; clients then fetch authoritative rows. Realtime messages are not themselves the financial ledger.
- Show connection and sync state clearly. If offline, allow cached viewing and queue only operations whose conflict and permission semantics are safe. Clearly label pending changes until server confirmation.
- On reconnect, revalidate membership and permissions before submitting queued actions. A removed member must not be able to push stale queued changes.
- Do not claim full collaborative offline editing in v1; use server-committed writes with bounded offline tolerance.

### 6.4 Security

- No service-role key in the client.
- Apply Supabase Row Level Security to every exposed table and storage bucket.
- Enforce group RBAC server-side, not only through UI hiding.
- Scope every group query and attachment download to an active membership and valid role.
- Test cross-group isolation, removed-member access, role escalation and attachment URL leakage.
- Store session credentials using platform-secure storage.
- Validate all input at boundaries.
- Use high-entropy invitation tokens.
- Rate-limit sensitive endpoints.
- Restrict receipt file access.
- Avoid logging sensitive personal or financial data.
- Provide data export and account/data deletion flows.
- Document backup and restore behaviour.

---

## 7. Suggested repository structure

```text
splitify/
├── app/
│   ├── (auth)/
│   ├── (tabs)/
│   ├── groups/
│   ├── people/
│   ├── expenses/
│   ├── debts/
│   ├── settlements/
│   └── settings/
├── src/
│   ├── components/
│   │   ├── ui/
│   │   └── domain/
│   ├── features/
│   │   ├── auth/
│   │   ├── groups/
│   │   ├── invitations/
│   │   ├── attachments/
│   │   ├── people/
│   │   ├── expenses/
│   │   ├── debts/
│   │   ├── settlements/
│   │   ├── recurring/
│   │   ├── analytics/
│   │   └── backup/
│   ├── domain/
│   │   ├── accounting/
│   │   ├── entities/
│   │   ├── policies/
│   │   └── validation/
│   ├── data/
│   │   ├── local/
│   │   ├── remote/
│   │   ├── repositories/
│   │   └── sync/
│   ├── hooks/
│   ├── stores/
│   ├── theme/
│   ├── lib/
│   └── types/
├── drizzle/
│   └── migrations/
├── supabase/
│   ├── migrations/
│   └── functions/
├── tests/
│   ├── unit/
│   ├── integration/
│   └── e2e/
├── docs/
├── assets/
├── .env.example
├── app.config.ts
├── package.json
└── README.md
```

Adjust the structure if the chosen Expo/Drizzle versions require a different convention, but preserve the separation of domain, application and data layers.

---

## 8. Data model — logical entities

The exact SQL schema must be designed and reviewed before implementation. At minimum, model:

- `profiles`
- `local_persons`
- `groups`
- `group_members`
- `group_invitations`
- `expenses`
- `expense_payers`
- `expense_splits`
- `personal_debts`
- `debt_repayments`
- `settlements`
- `recurring_templates`
- `recurring_occurrences`
- `categories`
- `tags`
- `expense_tags`
- `attachments` (private storage object path, uploader, group/transaction scope, MIME type, size, checksum, timestamps and status)
- `audit_events`
- `sync_outbox` (when cloud sync is enabled)

Use stable IDs (UUIDs or another collision-resistant ID strategy) across local and remote data. Define foreign keys, indexes, unique constraints, delete behaviour and migration rules. Do not store a mutable balance as the only source of financial truth. Balances must be derivable from authoritative transactions.

---

## 9. Delivery roadmap

### Phase 0 — Specification and technical spike
- Confirm project name and package identifiers.
- Verify current Expo, React Native, SQLite and Drizzle compatibility.
- Create architecture decision records.
- Define the domain model and accounting invariants.
- Prototype the accounting engine independently.
- Confirm local cache, cloud-authoritative persistence and offline queue approach.
- Review the group RBAC matrix, invitation flow and attachment privacy model.

**Exit criteria:** Approved schema proposal, architecture decisions and passing accounting spike tests.

### Phase 1 — App foundation and mandatory authentication
- Create Expo TypeScript project.
- Configure linting, formatting and type checking.
- Add navigation and theme system.
- Build reusable UI primitives.
- Configure SQLite and migrations.
- Implement mandatory authentication gate, Google OAuth and email OTP scaffolding.
- Implement authenticated profile and local cached settings.
- Add app error/loading/empty states.

**Exit criteria:** App starts, unauthenticated users cannot access protected features, authenticated sessions persist securely, and baseline CI checks pass.

### Phase 2 — Collaborative groups and RBAC
- Create/edit/archive cloud groups.
- Implement Owner/Admin/Member role matrix.
- Implement invitations, acceptance and member management.
- Implement secure removal, role changes and ownership transfer.
- Implement RLS policies and server-side permission checks.
- Implement Realtime group updates and local cache refresh.
- Build group settings and member-management screens.
- Test historical member retention and immediate access revocation.

**Exit criteria:** Multiple authenticated members can collaborate; every privileged action is authorised by backend policies; changes appear on other devices after server commit.

### Phase 3 — Accounting engine and expenses
- Implement money and currency primitives.
- Implement all split methods.
- Implement multiple payers.
- Implement rounding algorithm.
- Implement expense create/edit/reversal.
- Implement group balances.
- Add exhaustive unit/property tests.

**Exit criteria:** Accounting invariants pass across normal and edge-case scenarios.

### Phase 4 — Personal debts and settlements
- Implement loans and repayments.
- Implement partial repayments.
- Implement settlement suggestions.
- Implement settlement record/reversal.
- Build relationship view.
- Test debt and expense separation.

**Exit criteria:** Group expenses and personal debts reconcile independently and together without double-counting.

### Phase 5 — Recurring bills and monthly views
- Recurring templates.
- Occurrence generation.
- Duplicate-generation prevention.
- Due dates and monthly views.
- Monthly summaries.

**Exit criteria:** Recurring generation is idempotent and historical months remain unchanged.

### Phase 6 — Attachments, sync hardening and backup
- Private Supabase Storage bucket and RLS policies.
- Image compression, upload retry, signed download URLs and deletion lifecycle.
- Versioned export/import.
- Remote repositories and sync outbox.
- Conflict detection, retry handling and membership revalidation.
- Security tests for group and attachment isolation.

**Exit criteria:** Notes and images work securely; offline queue and reconnect do not corrupt or duplicate financial records.

### Phase 7 — Polish and production hardening
- Accessibility review.
- Performance testing.
- Device testing.
- Security review.
- Backup/restore testing.
- Crash/error monitoring decision.
- App icon, splash screen and release configuration.
- Build and release documentation.

**Exit criteria:** Release checklist passes on supported Android and iOS devices.

### Phase 8 — Later enhancements
- Receipt scanning/OCR.
- Item-level splits.
- UPI deep links.
- Notifications.
- PDF statements.
- Budgets and advanced analytics.

---

## 10. Coding standards and agent instructions

The coding agent must follow these rules:

1. Read the PRD and relevant architecture documents before implementing a feature.
2. Do not implement the entire application in one giant pass.
3. Work phase-by-phase and task-by-task.
4. Before coding a phase, list assumptions, dependencies, files to be changed and acceptance criteria.
5. Ask the product owner only when a decision materially affects architecture, security, financial correctness or user experience. Otherwise use documented defaults and record the decision.
6. Never invent an API, package feature or provider capability. Verify current official documentation and installed package versions.
7. Keep TypeScript strict; avoid `any` unless justified and documented.
8. Keep business logic out of screens and UI components.
9. Use repositories for data access.
10. Validate inputs at UI and domain/API boundaries.
11. Use database transactions for multi-record financial operations.
12. Never use floating-point arithmetic for money.
13. Never silently delete or rewrite finalized financial events.
14. Add tests with every accounting or data-layer change.
15. Add loading, empty, error, offline and success states to user-facing flows.
16. Keep components small and reusable, but avoid premature abstraction.
17. Avoid unnecessary dependencies and paid services.
18. Keep secrets out of source control and mobile bundles.
19. Update documentation and task tracker with each completed phase.
20. Run formatting, lint, typecheck and relevant tests before declaring a task complete.
21. Do not claim a feature is complete unless it has been implemented and verified.
22. Do not leave placeholder buttons or fake success states.
23. Commit logical completed units with descriptive Git messages when repository access is available.

### Definition of done

A task is complete only when:
- Acceptance criteria are met.
- Type checking passes.
- Linting and formatting pass.
- Relevant automated tests pass.
- Failure and empty states are handled.
- Security and authorization implications are reviewed.
- Documentation is updated where needed.
- No unrelated regression is introduced.

---

## 11. Critical acceptance test scenarios

The following scenarios must become automated tests.

### Expense splits
1. Equal split across three people with an indivisible amount.
2. Exact split.
3. Percentage split.
4. Share-based split.
5. Custom split.
6. Payer excluded from participants.
7. Multiple payers.
8. Multiple participants with different shares.
9. Refund and expense reversal.
10. Expense edited after a partial settlement.

### Personal debts
1. User lends money to another person.
2. User borrows money from another person.
3. Partial repayment.
4. Full repayment.
5. Attempt to repay more than outstanding.
6. Reverse repayment.
7. Debt does not appear as consumption expense.

### Settlement
1. Two debtors owe one creditor.
2. Circular debts can be simplified in suggestions.
3. Partial settlement.
4. Duplicate submission is rejected or safely idempotent.
5. Reversal restores the correct outstanding balance.

### Recurrence
1. Generate monthly occurrence once.
2. Retry generation without duplicates.
3. Change future template amount without modifying past expenses.
4. Skip one occurrence.
5. Pause and resume recurrence.

### Authentication, RBAC, attachments and sync
1. Signed-out user cannot access any protected screen or API.
2. Google and email OTP authentication establish valid sessions.
3. Owner can transfer ownership; ordinary members cannot.
4. Admin can manage ordinary members but cannot remove/demote the owner.
5. Member cannot invite, remove members or edit group settings.
6. Removed member loses access to group records and private attachments immediately.
7. Two authenticated users adding expenses concurrently do not lose or duplicate committed records.
8. Realtime update appears on another connected device after commit.
9. A stale offline queued write is rejected if membership or permission was revoked.
10. Expense/settlement notes persist with correct author and timestamp.
11. Private image upload/download works only for authorised active group members.
12. Failed upload is retryable and never displays false success.
13. Payment screenshot is not treated as externally verified payment.
14. Cloud retry does not create duplicate expenses or attachments.
15. Backup restore validates schema version.

---

## 12. Open implementation assumptions and infrastructure limits

Use these defaults unless the product owner changes them:

- Product name: `Splitify`.
- Repository/package slug: `splitify` (check package and app-store namespace availability before publishing).
- Suggested tagline: “Split bills. Not friendships.” (marketing copy; optional).
- INR is the initial default currency.
- Multi-currency support is modelled from the start, but cross-currency netting is not enabled until conversion rules are explicitly implemented.
- Login is mandatory. No guest or anonymous access.
- Google OAuth is primary; email OTP is the alternative. No phone authentication.
- Supabase is required for authentication, authoritative shared data, storage and realtime collaboration.
- Initial roles: Owner, Admin and Member; permissions are granular and centrally defined.
- Group invitations and live multi-device updates are part of the collaborative initial release.
- Group members must authenticate and accept an invitation before receiving access; name-only participant snapshots do not grant access.
- Notes and image attachments are supported on expenses and settlements in the initial release.
- No paid AI/OCR APIs in the initial release.
- Manual settlement records and uploaded screenshots are not verified payment confirmations.
- Historical financial records remain available after a member is archived or leaves.

### Supabase Free plan — feasibility and caveats (verify before launch)

The current Supabase pricing information lists a $0 Free plan with 50,000 monthly active users, 500 MB database size, 1 GB file storage, 5 GB egress, 2 million Realtime messages per month and 200 peak concurrent Realtime connections. Social OAuth, PostgreSQL Changes and storage access policies are included. The maximum file upload size is listed as 50 MB, but the app should enforce a much smaller compressed-image limit (target 5 MB). See https://supabase.com/pricing and https://supabase.com/docs/guides/realtime/limits.

Important limitations: free projects may be paused after one week of inactivity; automatic backups are not included; there is no production uptime SLA on the Free plan. Therefore, Free is suitable for development, prototypes and early low-traffic testing, but it is not a reliability guarantee for a production financial app. Establish independent backups and monitor quotas. Before public launch or use where data availability matters, budget for a paid plan or choose an alternative with suitable backup/reliability guarantees.

**Storage recommendation:** Supabase Storage is sufficient for a controlled early version with compressed receipts/payment images and strict quotas. Do not upload full-resolution camera originals by default. Add per-user/per-group attachment quotas, file-size validation, image compression, retention controls and usage monitoring. Keep attachment metadata in PostgreSQL and file bytes in a private bucket. Avoid image transformations on the Free plan because they are not included.

**Realtime recommendation:** Use Realtime for group change notifications, then fetch committed records from PostgreSQL. The published Free-plan limits are adequate for small-group testing but must be monitored; do not assume unlimited live collaboration.

---

## 13. First coding-agent assignment

Do not immediately build every screen.

Start with **Phase 0 and Phase 1 planning and foundation only**.

The first response from the coding agent should:
1. Inspect the existing repository, if any.
2. Identify existing code and preserve working functionality.
3. Verify current official documentation and package compatibility.
4. Propose the concrete architecture and dependency versions.
5. Present the initial database schema, RBAC permission matrix, RLS policies and accounting invariants for review.
6. Identify any blocking decisions.
7. Create/update the task tracker.
8. Implement only the approved foundation tasks.

After Phase 1, report:
- Files created/modified.
- Commands executed.
- Tests and results.
- Known limitations.
- Next recommended tasks.

**Do not claim production readiness until all required phases, security checks, accounting tests and release acceptance criteria have passed.**
