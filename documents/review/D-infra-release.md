# Lens D review: infrastructure, free-tier feasibility, release, operations

Spec reviewed: `d:/Github-Lakshh/Splitify/documents/Splitify_Product_Engineering_Specification.md` (v1.2)

## 1. Summary

The spec's free-plan stack (Supabase Free, GitHub, EAS Free, Google Play one-time fee) is feasible for a private circle of roughly 50 users, but only with changes. Three gaps block a safe build: (a) no backup design for a Free project that has no automatic backups and no downloadable backups, (b) no keep-alive or pause runbook, since Free projects are paused after 7 days of low activity, and (c) Email OTP is still in scope, which contradicts the Google-only decision and would hit Supabase's built-in 2-emails-per-hour auth limit. Image size targets (5 MB) are far too large for the 1 GB storage and 5 GB egress quotas. Invite links need a no-domain App Links design. Account deletion needs an in-app path and a web URL for Play.

## 2. Findings

| ID | Severity | Spec ref | Problem | Failure scenario | Resolution |
|---|---|---|---|---|---|
| D-01 | critical | 6.4, 12 (backups) | Spec says "establish independent backups" but gives no design. Supabase Free has no automatic backups and "Database backups are not available for download for Free Plan projects" (dashboard). Supabase recommends CLI exports plus off-site copies. | Project deleted, corrupted by a bad migration, or suspended: the whole ledger and attachment metadata is lost. Financial history cannot be rebuilt. | Add the backup design in section 3.4: scheduled encrypted logical dump, off-site storage, restore drill before first real use. Block production use until one restore has passed. |
| D-02 | high | 12 (pause), 6.3 | Spec says projects "may be paused" but has no keep-alive or outage handling. Supabase: "We may pause applications on the Free Plan that exhibit low activity in a 7-day period." | A week without app traffic pauses the project. Members open the app to "Could not reach server" during a settlement. | Scheduled keep-alive workflow plus runbook item (section 3.6). Treat pause as an incident, not a bug. |
| D-03 | high | 2.1, 4.1, 12 (email OTP) | Email OTP remains a core feature and a v1 assumption. Owner decided Google-only sign-in in v1. Built-in Supabase auth email is 2 per hour, same on every plan. | Only 2 OTP emails per hour project-wide. The third sign-in attempt fails. The spec's "alternative" is unusable without a custom SMTP provider. | Remove Email OTP from v1 per the owner decision. Keep the Supabase SMTP setting unused. Record the change in the spec. |
| D-04 | high | 4.2 (invitations), 6.4 | Secure invite links need App Links or a fallback. Android App Links need `https` hosts with `/.well-known/assetlinks.json` served from that host. With no paid domain, the only free HTTPS host is a user site at `<owner>.github.io`, which must be a repository named `<owner>.github.io` (one Pages site per account). Spec is silent. | Invite link opens the browser instead of the app. Users copy tokens manually, or a non-member forwards a link that is then accepted by the wrong account. | Host a static landing page and `assetlinks.json` at `https://<owner>.github.io/`. Use autoVerify App Links for `/invite/*` paths. Also support a `splitify://invite/<token>` scheme fallback and a manual code entry field. Token validation stays server-side (section 3.3). |
| D-05 | high | 5.4 / 12 (storage) / 4.5 | Per-image target of 5 MB against Free quotas of 1 GB storage and 5 GB egress. At 5 MB per image, 1 GB holds about 200 images, and 5 GB egress covers about 1,000 full views per month. | An image-heavy month exhausts storage in weeks. Uploads start failing with quota errors that the spec does not handle. | Set the app target to 1 MB per compressed image (typical 300–500 KB), thumbnails for lists, and per-group storage cap of 200 MB (section 3.5). Keep the provider limit at 5 MB upload only as a hard ceiling. |
| D-06 | high | 6.4 / 9 Phase 7 (deletion) | Google Play requires, for apps that allow account creation, an in-app path to delete the account and data, and a functional web link for deletion requests, also entered in the Data safety form. Spec only says "account deletion request". | Play review rejects or blocks the release. | Add an in-app delete-account screen (Profile). Publish a deletion page at `<owner>.github.io/delete-account`. Enter its URL in Play Console Data safety. |
| D-07 | medium | 6.1 (build), 9 Phase 7 | Release path not chosen. Google Play personal accounts created after 13 Nov 2023 must run a closed test with at least 12 testers, each opted in continuously for 14 consecutive days, before production access. Open testing does not count. $25 one-time registration fee. | Owner expects to publish to production in week 1. Real timeline is 14+ days after finding 12 testers, and the owner must recruit 12 Google accounts. | Use a closed (or internal) testing track for the private circle. Do not plan on production access unless the owner accepts the 12-tester gate. Budget the $25 fee. |
| D-08 | medium | 6.1 (EAS), 6.1 (local builds) | Build route is unresolved. EAS Free: 15 Android and 15 iOS builds per month, 45-minute build timeout, 5 concurrency. Local Windows builds are possible but the spec does not say so. | A release-candidate loop burns the monthly builds early. Developer waits in EAS queue. | Default: local Gradle release build on Windows for Android; EAS Free as backup. Record that iOS is out of scope for the private circle (Android first). |
| D-09 | medium | 6.1 (GitHub), 9 Phase 0 | GitHub Actions minutes depend on repository visibility. Public repo: standard runners are free. Private repo on GitHub Free: included compute is a $12 monthly amount (Linux $0.006/min, Windows $0.010/min). Visibility is not decided. | Private repo CI on Windows runners uses the monthly amount quickly. Public repo exposes financial logic and config (no secrets, but review surface). | Use Linux runners only. Keep the repo private unless the owner accepts public source. Never commit `.env`, service-role key or backup files. |
| D-10 | medium | 4.2 / 6.4 (Google sign-in) | Google OAuth through Supabase needs a Google Cloud OAuth client. Unverified: OAuth consent in "Testing" status limits sign-in to listed test users and expires refresh tokens after 7 days. | Circle members get "access blocked" or are logged out weekly. | Verify in Google Cloud docs before Phase 1. Default: keep consent in Testing, add the circle's emails as test users, and accept the re-login cost. |
| D-11 | medium | 4.2 (tokens) / 12 | Invitation links need a rate limit and single use. Spec requires it, but Free plan has no WAF and rate limiting must be done in an Edge Function or Postgres function with a counter table. | A leaked or guessed token is tried repeatedly. | Keep tokens at 256-bit random, store only a hash, bounded uses, expiry 7 days, and rate limit per IP and per user in a SQL table. |
| D-12 | medium | 12 (storage), 4.5 | Storage upload limit: Free allows a maximum of 50 MB; the global file size limit must be set in Storage settings. Spec relies on app-level 5 MB only. | Malicious or buggy client uploads a 40 MB file that the app never checked. | Set the global file size limit to 5 MB in the Supabase dashboard and in each bucket policy, and validate MIME and magic bytes server-side. |
| D-13 | medium | 12 (free plan) | Project count: Free allows 2 active projects. Dev, staging and production cannot all be active. Paused projects do not count. | Developer cannot create a staging project; migration tests run against production. | Use one dev project and one production project. Run migration tests on a local Supabase stack or a branch, not a third hosted project. |
| D-14 | medium | 12 (realtime) | Realtime Free: 200 peak connections, 100 messages per second, 100 channel joins per second, broadcast payload 256 KB, Postgres Changes payload 1 MB. Monthly message count is 2 million on the pricing page, not on the limits page. | Connection count rises with devices, not users. Two devices per user across 50 users is 100 connections, but a larger circle hits 200 quickly. | Subscribe to one channel per device, unsubscribe on background, and monitor the usage page monthly. Keep Realtime payloads to IDs only (spec 6.3 already says this). |
| D-15 | low | 12 (region) | Mumbai region is `ap-south-1` (verified). Whether Free projects can choose region is not stated on the page. | Project created in a far region, adding latency for India users. | Create the project in `ap-south-1`. Record the region in the runbook. |

Notes on sources where spec is sound: Supabase Free figures in section 12 match the pricing page (verified). Image transforms are not on Free (verified). Auth SMTP is best-effort only (verified).

## 3. Design

### 3.1 Cost table

Exchange rate assumption: 1 USD = INR 85 (UNVERIFIED, owner to confirm).

| Item | Monthly USD | Monthly INR | One-time USD | One-time INR | Note |
|---|---:|---:|---:|---:|---|
| Supabase Free (1 dev + 1 prod project) | 0 | 0 | | | Verified limits; 7-day pause |
| Supabase Pro (fallback when quota or uptime needed) | 25 | 2,125 | | | UNVERIFIED price; not required in v1 |
| Google Play developer registration | | | 25 | 2,125 | Verified; one-time |
| Domain | 0 | 0 | 0 | 0 | Use `<owner>.github.io` |
| GitHub (private repo, Linux CI within included amount) | 0 | 0 | | | Verified; $12 included compute |
| EAS Build Free (15 Android builds per month) | 0 | 0 | | | Verified |
| Email OTP via SMTP | 0 | 0 | | | Removed in v1 (D-03) |
| Backup off-site storage (Google Drive or private repo) | 0 | 0 | | | UNVERIFIED free quota; encrypted dumps only |
| **Total running cost** | **0** | **0** | **25** | **2,125** | |

### 3.2 Free-tier capacity estimate

Assumptions: 50 users, 15 groups, 4 members per group, 20 expenses per user per month (1,000 per month), 40% of expenses have one image at about 400 KB after compression, each image viewed 3 times, each member has 2 devices.

| Quota | Free limit | Estimated use | First hit? |
|---|---|---|---|
| Storage | 1 GB | 160 MB per month added; about 6 months to fill | Yes (earliest in practice; about 6 months at 400 KB, 2 months at 1 MB) |
| Egress | 5 GB per month | about 480 MB per month for images, 100 MB for API | No, unless images grow to 5 MB |
| Database | 500 MB | about 3 KB per expense incl. indexes and audit, about 3 MB per month | No |
| Realtime messages | 2 million per month | about 10,000 per month | No |
| Realtime connections | 200 peak | about 100 | No, close at 100 users |
| MAU | 50,000 | about 50 | No |
| Auth email | 2 per hour (built-in) | depends on OTP | Yes if OTP stays; removed by D-03 |

Storage is the first quota hit. At 5 MB per image it fills in weeks. Apply the 1 MB target and the 200 MB per-group cap.

### 3.3 Invite links and App Links without a domain

- Host `https://<owner>.github.io/` as a GitHub Pages user site (repository named `<owner>.github.io`). Serve `/.well-known/assetlinks.json` with the app's signing certificate SHA-256 and package name.
- Use `android:autoVerify="true"` for `https://<owner>.github.io/invite/*` only. Android verifies the host at install time; changes can take up to 7 days to reach devices on Android 15+ (verified).
- The landing page contains no tokens processing. It only redirects to `splitify://invite/<token>` for installed apps and shows a "Get the app" instruction otherwise.
- Token acceptance is a server-side function that checks hash, expiry, use count and the authenticated user's email match when an email invite is used.

### 3.4 Backup design (Free project)

- Nightly GitHub Actions job (Linux runner) runs `pg_dump` against the Supabase Postgres connection string with a read-only database role, schema and data, custom format.
- Encrypt with `age` (or `gpg`) before upload. Passphrase lives only in the owner's password manager. Never commit the dump.
- Off-site copy to a private destination chosen by the owner (default: private GitHub repository artifact, retention 14 days, plus a monthly copy to personal cloud storage). Destination limits are UNVERIFIED.
- Attachments: copy the Storage bucket with the Supabase Storage API nightly, or weekly for large volumes, and store encrypted.
- Restore drill: once before first real use and once per quarter. Restore into a throwaway local Supabase stack, run the reconciliation query (sum of payer contributions equals sum of splits per expense), and record the result.

### 3.5 Storage and egress policy

- Client compresses to max 1 MB (JPEG, PNG or WebP), strips EXIF location, resizes long edge to 2048 px.
- Server rejects files above 5 MB (global limit) and any file whose magic bytes do not match MIME.
- Per-group storage cap 200 MB and per-user cap 50 MB; reject uploads above cap with a clear error, never a false success.
- Signed URLs expire in 5 minutes; list views load thumbnails only.

### 3.6 Keep-alive and pause runbook

- Scheduled GitHub Actions job every 3 days calls a lightweight SQL function (`select 1`-style health RPC) through the anon key. Verify that scheduled pings count as activity (UNVERIFIED); if not, add an app-level heartbeat on app open.
- GitHub can disable scheduled workflows in inactive repositories (UNVERIFIED); owner should push a commit monthly.
- If paused: unpause in the dashboard, confirm health RPC, post status in the circle chat. Do not restore from backup unless data is missing.

### 3.7 Release checklist

1. Migrations applied to dev, then prod, with a backup taken immediately before.
2. Restore drill passed in the last 90 days.
3. Account deletion works in-app and the web URL resolves.
4. Data safety form matches actual data collected (names, emails, financial records, photos).
5. Keystore backed up encrypted offline; SHA-256 recorded in `assetlinks.json`.
6. Closed testing track live with circle testers; no production release until owner accepts the 12-tester gate.
7. Smoke test on one Android device: sign-in, add expense, upload image, invite link.

### 3.8 Operations runbook outline

- **Incident (data wrong):** freeze writes (rotate anon key or disable a feature flag), take a backup, identify affected records by audit_events, correct via compensating entries only (spec 5.5), notify circle.
- **Corruption or accidental deletion:** restore latest encrypted dump into a scratch project, verify, then export affected rows and replay compensating writes. Never overwrite production from a dump.
- **Quota exceeded:** storage at 80% of 1 GB triggers stop of new uploads and owner review; egress or Realtime at 80% triggers app notice. Plan upgrade to Supabase Pro if sustained.
- **Pause:** section 3.6.
- **Key rotation:** rotate anon key on suspected exposure; rotate service-role key immediately if it ever reaches the client; OAuth client secret rotation in Google Cloud and Supabase Auth settings; update EAS and local env. Record in the runbook.
- **Upload abuse:** disable uploads via storage policy, purge affected objects, review audit events.

## 4. External facts

| Claim | Value | URL | VERIFIED/UNVERIFIED |
|---|---|---|---|
| Free plan database size | 500 MB per project | https://supabase.com/pricing | VERIFIED |
| Free plan file storage | 1 GB | https://supabase.com/pricing | VERIFIED |
| Free plan egress | 5 GB | https://supabase.com/pricing | VERIFIED |
| Free plan MAU | 50,000 | https://supabase.com/pricing | VERIFIED |
| Free Realtime messages | 2 million per month | https://supabase.com/docs/guides/platform/billing-on-supabase | VERIFIED |
| Free Realtime peak connections | 200 | https://supabase.com/docs/guides/realtime/limits | VERIFIED |
| Free Realtime messages per second | 100 | https://supabase.com/docs/guides/realtime/limits | VERIFIED |
| Free broadcast payload | 256 KB; Postgres Changes 1,024 KB | https://supabase.com/docs/guides/realtime/limits | VERIFIED |
| Free projects paused after inactivity | After 7 days of low activity | https://supabase.com/docs/guides/platform/going-into-prod | VERIFIED |
| Free automatic backups | Not included; Free database backups not downloadable | https://supabase.com/docs/guides/platform/backups | VERIFIED |
| Free projects should export via CLI and keep off-site copies | Recommended | https://supabase.com/docs/guides/platform/backups | VERIFIED |
| Point-in-time recovery | Paid add-on only | https://supabase.com/docs/guides/platform/backups | VERIFIED |
| Free project count | 2 active projects | https://supabase.com/pricing | VERIFIED |
| Image transformations | Not on Free | https://supabase.com/docs/guides/platform/billing-on-supabase | VERIFIED |
| Free upload file size maximum | 50 MB; global limit set in Storage settings | https://supabase.com/docs/guides/storage/uploads/file-limits | VERIFIED |
| Built-in auth email limit | 2 per hour, same on every plan; 30 per hour with custom SMTP enabled | https://supabase.com/docs/guides/auth/auth-smtp | VERIFIED |
| Mumbai region identifier | `ap-south-1` | https://supabase.com/docs/guides/platform/regions | VERIFIED |
| Pro plan price | About $25 per month | https://supabase.com/pricing | UNVERIFIED (not confirmed on fetched page) |
| Pro backups | Daily backups for Pro and above | https://supabase.com/docs/guides/platform/backups | VERIFIED |
| EAS Free builds | 15 Android and 15 iOS builds per month; 45-minute timeout; 5 concurrency | https://expo.dev/pricing | VERIFIED |
| EAS Free Update | 1,000 MAU; 100 GiB bandwidth; 20 GiB storage | https://expo.dev/pricing | VERIFIED |
| GitHub Actions public repos | Standard runners free | https://docs.github.com/en/billing/concepts/product-billing/github-actions | VERIFIED |
| GitHub Actions private repos (Free) | Included compute $12 per month; Linux $0.006/min, Windows $0.010/min | https://docs.github.com/en/billing/concepts/product-billing/github-actions | VERIFIED |
| GitHub user Pages site | Repository `<owner>.github.io`, one per account, served at root | https://docs.github.com/en/pages/getting-started-with-github-pages/about-github-pages | VERIFIED |
| App Links host verification | `https://<host>/.well-known/assetlinks.json`; `android:autoVerify="true"` | https://developer.android.com/training/app-links/verify-android-applinks | VERIFIED |
| App Links propagation | Up to 7 days on Android 15+ | https://developer.android.com/training/app-links/verify-android-applinks | VERIFIED |
| Google Play registration fee | US$25, one-time | https://support.google.com/googleplay/android-developer/answer/6112435 | VERIFIED |
| Personal account closed test | At least 12 testers opted in continuously for 14 consecutive days before production access | https://support.google.com/googleplay/android-developer/answer/14151465 | VERIFIED |
| Open testing does not count toward closed-test gate | Open testing only after production access | https://support.google.com/googleplay/android-developer/answer/14151465 | VERIFIED |
| Account deletion requirement | Web link for deletion, entered in Data safety form, plus in-app path | https://support.google.com/googleplay/android-developer/answer/13327111 | VERIFIED |
| Developer verification (sideloading) | Enforcement starts 30 Sept 2026 in Brazil, Indonesia, Singapore, Thailand; global in 2027 | https://android-developers.googleblog.com/2026/03/android-developer-verification-rolling-out-to-all-developers.html | VERIFIED (via search summary and fetched page) |
| Limited distribution hobbyist account | Up to 20 devices; launch globally August 2026 | https://android-developers.googleblog.com/2026/03/android-developer-verification-rolling-out-to-all-developers.html | VERIFIED for announced dates; launch status today UNVERIFIED |
| Resend free plan | 3,000 emails per month; 100 per day | https://resend.com/pricing | VERIFIED (custom domain needed for arbitrary recipients: UNVERIFIED) |
| Google OAuth Testing status limits | 100 test users; 7-day refresh token expiry | Google Cloud OAuth docs (not fetched) | UNVERIFIED |
| Scheduled workflow disable after inactivity | GitHub disables scheduled workflows in repos with no activity for 60 days | GitHub Actions docs (not fetched) | UNVERIFIED |
| Exchange rate | 1 USD = INR 85 | none | UNVERIFIED (assumption) |

## 5. Open owner decisions

1. **Email OTP in v1.** Default: remove (Google-only, as decided). Option: keep with a custom SMTP provider (free tier caps and possible domain requirement).
2. **Repository visibility.** Default: private, Linux CI only. Option: public (free CI minutes, source visible).
3. **Backup destination and key custody.** Default: encrypted dumps to a private GitHub artifact plus monthly personal cloud copy; passphrase in password manager. Option: other storage.
4. **Image size target.** Default: 1 MB compressed, 200 MB per group cap. Option: 5 MB (fills storage about 5 times faster).
5. **Play distribution path.** Default: closed testing track for the circle; owner recruits 12 Google accounts only if production is needed. Option: pay $25 and run the 14-day gate, or sideload an APK (subject to developer verification from 2027).
6. **Supabase tier trigger.** Default: stay on Free until storage above 800 MB or a sustained outage; then Pro (price UNVERIFIED). Option: Pro now for guaranteed no pause.
7. **Google OAuth consent status.** Default: Testing with circle emails. Option: publish (requires verification steps; not assessed here).
8. **Exchange rate for INR figures.** Default: 85 INR per USD. Option: owner's own rate.

## 6. Tests that prove the resolutions

- Restore drill: encrypted nightly dump restores into a scratch project; reconciliation query matches production totals (payer contributions equal split totals per expense).
- Backup job failure alert: deliberately break credentials; job fails and notifies the owner.
- Keep-alive: workflow runs every 3 days; a 7-day idle test confirms project not paused (or documents that it is still paused, triggering fallback).
- Email OTP removed: sign-in screen shows only Google; no OTP route reachable.
- App Links: `adb shell pm get-app-links <package>` shows `<owner>.github.io` verified after install; invite URL opens app.
- Invite token: expired, reused, wrong-account and rate-limited attempts are rejected server-side.
- Storage: upload of 6 MB file rejected by server; 1 MB client-compressed image accepted; group cap enforced.
- Account deletion: in-app deletion removes profile and member rows; web URL resolves.
- Quota monitor: usage page check script warns at 80% storage and egress.
- Restore runbook: a full restore on a clean machine, timed, recorded.

## 7. Checked and sound

- Supabase Free figures in spec section 12 (500 MB, 1 GB, 5 GB egress, 50,000 MAU, 2 million Realtime messages, 200 connections) match the current pricing and limits pages.
- Spec correctly states no uptime SLA on Free and that automatic backups are not included.
- Spec's rule to keep payment screenshots private and to use signed URLs fits the free Storage model.
- Spec's rule to avoid image transformations is correct; they are not on Free.
- Spec's choice of Supabase Realtime for notifications with fetch-after-commit fits the Realtime limits.
- Mumbai region is available as `ap-south-1`.
- Spec's "no paid domain" decision is workable with `<owner>.github.io` for App Links and the deletion URL.
- EAS Free build count (15 per platform per month) is enough for a single developer's Android release cycle.
