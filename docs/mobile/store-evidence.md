# Release acceptance reference

Use these checks as evidence for the [five release outcomes](store-release.md). Keep the work in Linear. Individual checks do not need separate tickets.

### What we know

| Evidence | What remains unproven |
| --- | --- |
| Google login reached a real workspace on iPhone Simulator. Two synthetic requests appeared on open Attention, one opened from its banner. Cancellation kept the request pending. Both rejections persisted with simulated Face ID. The test rows were removed. | Independent physical authentication, approve and send, background push and new-user activation on the release builds |
| Staging API approval delivered exactly once between isolated test mailboxes. Earlier staging checks covered encrypted attachments and conflicting decisions. | End-to-end assistant to real provider delivery through each native client |
| Earlier staging APNs and FCM tests reached virtual devices. The owner also reported device testing. | Distribution credentials, lock-screen privacy, offline behavior and both physical release builds |
| Local TypeScript and 151 mobile tests passed. Enlarged Attention title fits on the iPhone simulator. | Integrated CI, store artifacts, full accessibility and device matrix |

### 1 · Start now in parallel

- **Owner and release manager** — Confirm Apple Developer and Play Console account type, entity, verification, roles, agreements, territories, EU trader status where applicable, support contact and ownership of signing keys. Check existing app records before reserving permanent IDs. Confirm brand name availability. Do not publish a listing yet.
- **Android lead** — Check Play production access first. For a personal developer account created after 13 November 2023, plan at least 12 continuously opted-in testers for 14 days before applying for production access. Recruit now and start the clock with a usable closed-track build. [Google testing criteria](https://support.google.com/googleplay/android-developer/answer/14151465)
- **Product** — Decide whether v1 is a free companion without purchase flows. Recommended for launch. Review the existing Account and billing web link, onboarding, upgrade prompts, plan limits and all reachable web destinations. Separate account management and deletion from purchase prompts. If selling digital upgrades, settle applicable billing and storefront rules before submission. [Apple §3.1.3(f)](https://developer.apple.com/app-store/review/guidelines/) and [Play payments](https://support.google.com/googleplay/android-developer/answer/9858738)
- **Engineering** — Integrate reviewed changes from the mobile worktree and compatible backend into a release branch. The audited staging tree lacks apps/mobile. Include local Dynamic Type and Face ID fixes. Resolve dependency patches, lockfiles, native plugins and CI. Reproduce both builds from clean checkouts without a developer laptop, Metro or a paired account.

### 2 · Finish the user journey and sending rules

- **Migration thread** — Preserve dashboard and inline as Review before sending, with Show review card in chat off and on respectively. Keep chat as Confirm in chat when eligible and off as Send automatically. Preserve legacy booleans, unknown values, defaults, recipient holds, workspace restrictions, read-only roles and existing pending requests. Do not rewrite rows on read. Test old and new clients against the same API and verify rollback without changing behavior.
- **Mobile** — Adopt the same three choices. Keep per-device notifications separate from per-mailbox policy. Ask permission only on opt-in. Explain why no request appears for automatic sending. Never change an existing rule through installation, login, onboarding or migration. Hide unavailable actions and explain enforced rules. Decide new-account defaults separately.
- **Web and assistant** — Keep phone claims off until the relevant listing is available in the user's region. Test independent iOS and Android flags, missing configuration and rollback. Preserve a working web review path throughout.
- **Auth and onboarding** — Test first registration where signup is allowed, verification emails, password reset, provider cancellation, account linking, Apple private relay, Google, GitHub, password, session rotation, cold launch, revocation and logout. Confirm new workspace provisioning, plan limits and default workspace. Test existing users skipping setup. Remove sample data after onboarding.
- **Integrations** — Complete mailbox consent and reconnect for each advertised provider. Verify assistant setup with real mobile clients and accurate fallbacks. Confirm the correct account and workspace on browser return. Renew the staging MCP connector scope for the assistant test. Verify an assistant creates a request with no duplicate send on retry.
- **Product and QA** — Reconcile [vision](../VISION-mobile.md) with both builds. Check sender changes, conversation context, attachment types, scheduling, failed-send recovery and blocked-work alerts. Decide whether unsupported paths need implementation or an explicit web fallback. Android currently confirms decisions in the app. Advertise direct lock-screen actions only where verified.

### 3 · Remove staging dependencies safely

- **Client** — Replace development-only IDs, callback scheme and hardcoded hosts in app.json, app.config.js, auth, transport, reconnect, setup, external links and notification extension. Pin production Auth project, public key and API separately. Reject mixed environments. Prove release builds exclude test buttons, automatic sign-in, pairing, local endpoints, development menus, sample credentials and secrets. Inspect built artifacts and network traffic.
- **Backend** — The current mobile admit function returns 404 outside staging. Implement explicit production admission with verified session, role, active workspace and mailbox checks. Deny fixtures and operator endpoints. Test revoked and cross-tenant access, read-only members and conflicting writes. Verify OAuth callbacks, provider credentials, email templates, rate limits and production consent approvals. Keep privileged keys server-side.
- **Operations** — Compare database schemas, backup and rehearse restore. Apply reviewed production changes for encrypted attachments, approval revisions, schedules, device registration, push queue, permissions and cleanup. Exclude all panel, synthetic data and staging dispatch logic. Verify authenticated GET/PATCH routes, unbuffered foreground events, reconnect and polling fallback. Rehearse safe worker rollout, retries, expiry, duplicate suppression and reconciliation with web decisions. Follow [environment matrix](operations.md).
- **Push** — Replace sandbox APNs host and topic, staging Firebase sender and restricted Android package in the backend. Isolate credentials, devices and queues by environment. Validate registration, token renewal, invalid-token cleanup, logout, account switch and opt-out. Default to generic content. Keep notification failure independent of actual approval and delivery.
- **Security reviewer** — Check protected storage, extension grant lifetime, revocation, backup exclusions, app switcher, screen lock, deep links, OAuth state, draft and attachment caching, deletion and log redaction. Revalidate the exact draft, authorization and revision on every decision. No stale or duplicate alert may send an email. Disable direct actions if protected review cannot be verified.

### 4 · Build the two store candidates

| Owner | Required evidence |
| --- | --- |
| iOS | Register production app and extension IDs, distribution profiles, Sign in with Apple, production APNs and dedicated Keychain groups. Wire the extension after prebuild, inspect signed host and extension entitlements and embedded frameworks. Validate Apple SDK minimum, privacy manifests and required-reason APIs, export compliance and versions. Archive and validate, upload to TestFlight after authorization, verify distribution push on physical iPhone. [Apple submission requirements](https://developer.apple.com/support/upcoming-requirements/) |
| Android | Register permanent application ID, Play App Signing and secured upload key. Configure separate Firebase app, release OAuth fingerprints including Play signing, callback handling and notification channel. Inspect merged manifest and permissions. Verify target API, native ABI and 16 KB compatibility. Produce signed AAB with increasing versionCode, retain mapping files and symbols, install through Play testing and inspect pre-launch report. [Target API](https://support.google.com/googleplay/android-developer/answer/11926878) and [native page sizes](https://developer.android.com/guide/practices/page-sizes) |

Recheck SDK and target deadlines on upload day. TestFlight and Play tracks distribute builds to other people. Obtain release authorization before uploads or invitations.

### 5 · Privacy and store review

- **Account deletion** — The web repository has a delete-account endpoint. Add a discoverable in-app deletion path and public web request route. Test reauthentication, shared workspace ownership, pending sends, retained records, account tokens, linked provider revocation including Apple, session cleanup and confirmation. Clarify subscription consequences. Verify the public URL without the app installed. [Apple deletion guidance](https://developer.apple.com/support/offering-account-deletion-in-your-app/) and [Google deletion policy](https://support.google.com/googleplay/android-developer/answer/13327111)
- **Privacy** — Trace email content, recipients, attachments, contacts, account identifiers, push tokens, diagnostics and third-party SDKs through device, server and processors. Verify actual retention, encryption, sharing and deletion. Align in-app disclosures, public privacy policy, terms, App Privacy and Play Data safety. Audit Gmail and Microsoft scopes and any provider verification or assessment obligations. Test a denied camera, notifications and biometric access, and contacts that are shared in part, in full or not at all. Remove unused permissions.
- **Listings** — Prepare accurate name, subtitle or short description, full copy, category, keywords, icon, Play feature graphic, screenshots for supported device classes, localization, support and privacy URLs. Complete ratings, audience, ads, content rights, app access, availability, price and applicable declarations. Exclude private mail, staging labels and unsupported actions.
- **Review access** — Supply each store with a reliable restricted demo account or approved demo experience, populated pending and completed scenarios, exact review steps and support contact. No real mail, personal credentials, inaccessible MFA or local server dependency. Verify review access on the submitted artifact from a clean device. Keep the review backend available. [Apple review guidelines](https://developer.apple.com/app-store/review/guidelines/) and [Play app content](https://support.google.com/googleplay/android-developer/answer/9859455)

### 6 · Physical acceptance matrix

Run every row on a distribution-signed iPhone and a Play-installed Android device. Include oldest supported OS, current OS, small screens and supported tablets across the wider test matrix. Record physical results separately from simulations.

| Scenario | Pass condition |
| --- | --- |
| Fresh install and update | Real login, provisioning, browser return, onboarding skip/resume, relaunch, upgrade and logout work without fixtures |
| Attention open | Trigger from a computer for the same account. Record arrival time, banner, correct request and automatic removal after web decision. No navigation or manual refresh |
| Device locked, backgrounded or terminated | Check APNs and FCM with private and detailed settings, permission denied, expired authorization, stale alert, two devices and account switch. Review opens only the intended draft |
| Decision | Cancel authentication, retry, reject, approve, edit, race a web decision and replay the notification. Verify no wrong-account action and exactly one authorized outcome |
| Delivery | Exercise To/Cc/Bcc, photos from the library and the camera, file upload and preview, time zones, schedule, reschedule, cancel, failure and retry. Match Activity with actual controlled recipient receipt and check duplicates |
| Resilience | Offline mid-decision, weak connection, token expiry, worker outage, reconnect, large mailbox, low storage and long foreground session. Recover without guessing success or resending |
| Accessibility and quality | VoiceOver, TalkBack, largest text, Reduce Motion, light/dark, contrast, keyboard, hit targets, lock/unlock and sound preferences. Measure startup, hangs, memory, battery and crash rates |

### 7 · Launch and rollback

1. **Release lead** — Close critical findings, assign support and incident owners, set latency and reliability thresholds from beta data. Verify crash symbolication and privacy-safe dashboards for login, queue age, missed approvals, push errors, stale decisions, delivery failures, duplicates, crashes and Android ANRs.
2. **Operations** — Rehearse rollback. Keep previous clients compatible. Independently disable mobile promotion, direct actions and push. Preserve web approval and pending requests. Treat unauthorized decisions, privacy exposure or duplicate sends as immediate stop conditions. Reconcile in-flight sends before retries.
3. **Owner** — Approve the named backend revision, migration, signed builds, release window and territories. Use internal and closed betas first. Submit for review with controlled publication where available. Verify public installs and store links per platform before enabling corresponding mobile messaging.
4. **On call** — Monitor launch, review incidents and user feedback at 24 hours, 72 hours and one week. Pause expansion or remove availability if needed. Installed clients remain active, so retain server controls and prepare a forward fix.

No release date is assumed. The earliest public launch depends on account eligibility, verified provisioning, device evidence and store review.
