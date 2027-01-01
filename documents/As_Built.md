# Splitify: as built

**Version 0.2.0 · 1 January 2027**

The [final specification](Splitify_Final_Engineering_Specification.md) was written before the code. This page lists where the code differs from it, and why. Where they conflict, this page is right.

| Topic | Specification | As built | Why |
| --- | --- | --- | --- |
| Writes | Several RPCs and Edge Functions | One function, `public.execute_command(op_id, type, payload)` | One place for identity, retries and audit |
| Receipts | An Edge Function checks the content of the image | No server check of the content. The app saves every photo again as JPEG, which removes hidden data. Storage checks type and size | No Edge Functions are used |
| Invitations | Links with 256-bit tokens | Codes of 12 characters (60 random bits), stored as hashes, limited to 20 attempts per person per hour | Links need a web domain |
| Email invitations | | The app shows them to the person with that verified Google address. No email is sent | No email service is used |
| People | Separate `people` and `profiles` tables | One `people` table | A second table added nothing |
| Local data | Tables per kind, with Drizzle | One `records` table that holds server rows, plus the outbox | Less code to migrate |
| Offline writes | | New expenses, payments, debts, debt payments, comments and bill amounts wait on the phone. Everything else needs a connection | These never depend on a version |
| Expenses with a refund | | Cannot be edited or deleted until the refund is undone | Otherwise the refund could exceed the expense |
| Monthly bills | | Each bill names who pays it | Needed to create the expense |
| Bill creation | | The first phone that syncs on or after the due date asks the server to create the bill | No scheduler is needed |
| Screenshots | Blocked on sensitive pages | Allowed | Not built |
| Backups | Encrypted backup every night | Not built | Needs a key that only the owner may hold |

## Not verified yet

- Google sign-in on a real phone, and the encrypted database on real hardware.
- A screen reader, and very large text, on a real phone.
- Restoring the database from a backup.
- The privacy notice has not been reviewed by a lawyer.
