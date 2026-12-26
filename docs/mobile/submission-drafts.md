# MCPE-58 · Store submissions

Working drafts for the Mobile project. Staging only. No submission, production provisioning, distribution or launch approval. Keep credentials and private evidence outside Git. See [release gates](store-evidence.md) and [operations](operations.md).

## Eligibility and owner handoff

Check the actual accounts in App Store Connect and Play Console before assuming a launch date. Existing staging identifiers prove neither eligibility nor production access.

- [Apple enrollment](https://developer.apple.com/programs/enroll/) requires an account with two-factor authentication. Check current membership and team access. For an organization, verify the legal entity, D-U-N-S number, organization website and work email, plus an Account Holder with binding authority.
- [Google enrollment](https://support.google.com/googleplay/android-developer/answer/13628312) depends on account type. Check verified contacts, payments profile and identity. Organizations generally require a D-U-N-S number. Check the dashboard for outstanding verification and production access.
- [Play testing](https://support.google.com/googleplay/android-developer/answer/14151465) for personal accounts created after 13 November 2023 requires at least 12 testers continuously opted into a closed test for 14 days before applying for production access. Internal testing does not count. Retain engagement evidence, feedback and resulting changes for the application. The end of the test does not guarantee approval.
- MCPE-60 covers only required identity, authorized agreements, access or protected prompts, enrollment of actual people when required, and final approval of specific builds, production changes and publication. Keep build work, verification, artifacts, configuration and remediation on the AI issues.

## Listing fields

| Field | Draft |
| --- | --- |
| Name, both stores | MCPEmails: AI Email Connector |
| App Store subtitle | Review drafts on your phone |
| Play short description | Connect your inbox to your AI assistant. Review email drafts on your phone. |
| App Store keywords | assistant,mailbox,approval,reply,attachments,search,summary,triage,notifications |
| Category | Productivity |
| Availability | Hold for manual release. Confirm territories and pricing before selection. |
| Privacy policy | https://mcpemails.com/privacy |
| Support | https://mcpemails.com/help |
| Play account deletion | https://mcpemails.com/delete-account |

Verify each URL on the public host without login before submission. The new deletion page must be deployed first. Confirm the support page includes a reachable support channel. Use the store-specific publisher contact in private console fields. Complete age, content, encryption, advertising, rights and territory questions from the final binary and publisher facts.

**Description for both stores**

Connect your inbox to the AI assistant you already use. Ask your assistant to find an invoice, summarize your inbox or draft a reply. When your mailbox requires approval, review the request on your phone.

Try a sample before creating an account. Choose a task and see what happens in your assistant and what happens in MCPEmails. The samples use fictional mail.

Check recipients and attachments, edit a draft, or reject a request. Follow decisions and delivery status in Activity. Choose whether you want approval notifications on this device.

You’ll need an MCPEmails account, a connected mailbox and a compatible assistant. Keep working in your usual assistant and email app. MCPEmails puts the review step on your phone.

**Capture plan**

Use fresh signed builds on each supported device class. Lead with the in-app sample that shows the assistant request and the phone handoff. Follow with the draft decision and the choice of sample tasks. Keep sample labels visible. Then capture Attention, Activity after a decision and Notifications with fictional data. Keep assets separate by platform, build, locale and screen size. Confirm current dimensions in each store’s upload UI. Exclude test labels, developer menus, personal data, fabricated status, unsupported actions and live credentials. Never disguise a simulator fixture as release evidence.

**Discovery test**

The connector name addresses people who want to use email in an existing AI app. Keep “MCPEmails” as the branded baseline. “MCPEmails: AI Email Approval” is the narrower candidate for people specifically looking to control outgoing mail. Neither title has demonstrated higher conversion. Compare organic search impressions, visits and first downloads by platform and locale, holding screenshots constant during metadata changes. Separately test the first screenshot. Compare the direction of changes against the [optional setup report](setup-metrics.md) without linking people across systems.

## Review notes and restricted access

Provision two independent, ordinary reviewer accounts through the approved account flow, one per store. Use isolated workspaces with no customer data, operator privileges, payment access or production provider secrets. Enforce a controlled mail sink at the infrastructure boundary for every recipient, including edits, retries and schedules. Prove the sink cannot deliver externally. Avoid special client flags, shared staging operators or local servers. Keep reviewer access available without personal MFA or expiring magic links. Validate password login from a fresh install. Enter credentials only in the private review fields. Maintain separate disposable accounts for deletion tests, replenish pending items and rotate access after review.

**App Review notes and Play App access instructions, pending verification**

1. Sign in using the email address and password provided in the private review fields. No personal mailbox is needed. You can decline notifications. The app asks for the camera only when you choose Take photo, and never for all contacts.
2. Open Attention. Select the meeting follow-up request, inspect the recipients and choose Reject. Open Activity to see that decision.
3. Open the second request, review the attached sample agenda and edit the subject. Review the final draft and approve it. The review workspace routes outbound mail to an isolated test destination.
4. Open Settings to inspect notification preferences. Delete account opens the confirmation page in a browser. Sign in there with the same account and check the address before confirming. Deletion closes the account.

Do not submit these instructions until both queues are seeded, access and replenishment are tested and the controlled sink is verified. Re-test after granting and declining device permissions.

## Privacy answers to reconcile against the signed artifacts

The following is the first pass for [App Privacy](https://developer.apple.com/app-store/app-privacy-details/) and [Data safety](https://support.google.com/googleplay/android-developer/answer/10787469). Treat off-device account activity as linked to identity. No mobile advertising or cross-app tracking purpose was identified in this source review. Verify all native SDKs, manifests, web handoffs and actual requests before checking the corresponding boxes.

| Source and data | Draft category and purpose |
| --- | --- |
| Auth and settings include account email, display name when supplied, user and workspace IDs | Contact info, personal info and identifiers for authentication, account management, security and app functionality |
| Approval edits and delivery include sender, chosen recipients, subject, body, scheduled time and selected files | Emails or messages, photos the person added, files and other user content for review and delivery. The app draws a photo anew before it is sent, without its location, time or camera. A picture chosen under Files is sent as it is, with everything it holds. Assess video and audio types for supported attachments. Edited messages may persist off device. |
| Optional [setup statistics](setup-metrics.md), if enabled in a build | Apple Product Interaction and Play App interactions for analytics. Check consent, withdrawal, infrastructure logs and retention before release. |
| Decision and activity history | Product interaction and app activity for status, audit and recovery |
| Device registration in apps/web/src/lib/mobile/push.ts | Optional installation ID, platform, APNs or FCM token, account and session association. Device identifiers for notifications. Server stores a fingerprint and encrypted token, and for a phone that shows subjects the key they are sealed with, encrypted too. |
| apps/web/src/lib/mobile/providers.ts | Push services receive a review reference including user, workspace, request, creation time and revision. If the person turned on subjects, also the subject, first recipient and assistant, [sealed](notifications.md#the-subject-in-a-notification-030) so that only the phone can open them. Verify the extension’s separate content fetch and visible preview under lock. |
| apps/mobile/src/approval/contacts.tsx | The app never asks for access to all contacts. The phone's own list gives it the one address that is tapped, and on iOS 18 one tap can share one person. Names and addresses of people who are shared, now or in an earlier version, are read for suggestions during an edit, on the phone and in memory only. They clear on background. Only an address the person chose as a recipient is sent to the service. The list of contacts stays on the device and is not collected. Android still declares `READ_CONTACTS`, for people who allowed it before. Manual entry remains available. |
| apps/mobile/src/approval/photos.ts | The system's photo picker gives the app the chosen photos only, without a permission. The camera asks the first time it is used, takes photos and never video or sound, and saves nothing to the photo library. Android declares `CAMERA` with the camera as optional hardware. There is no microphone, media or storage permission in a release. |
| Device authentication | OS-provided success or failure for local access. No biometric template requested by the app. Verify native dependencies. |

Check processor agreements and actual data flows for Supabase, mailbox and sign-in providers, APNs, FCM, hosting, support and web analytics. Separately assess service-provider, user-directed transfer, ephemeral processing, diagnostics, crash logs, IP handling, purchase history and security exceptions. Confirm transport encryption and stored-data lifetimes, including attachment caches and push token removal. Block submission on discrepancies between policy, SDK inventory, network captures and console answers.

## Deletion and commerce verification

The staging Settings link opens the dedicated browser page directly. It passes no account, session or workspace in the URL. The page also works without the app. It displays the current browser identity and requires exact email confirmation before the existing authenticated DELETE handler can run. Check that the browser identity matches the intended account. Exercise wrong email, cancellation, account switch, revoked session and billing cancellation failure first. With a disposable account under an authorized isolated test, confirm loss of access, cancellation of owned workloads, revocation, logout, device cleanup, retention and eventual purge. Verify invited workspaces survive. Compare against [the retention schedule](https://mcpemails.com/security#deletion), including the 29–30 day purge, backup window, retained invoice records and support metadata.

The native Apple flow exchanges an identity token. It does not retain Apple refresh credentials. For this case the handoff directs users to [remove Apple access](https://support.apple.com/102571) after closure. Check for available grants server-side, revoke eligible tokens, and verify credential-revocation events before release under [Apple TN3194](https://developer.apple.com/documentation/technotes/tn3194-handling-account-deletions-and-revoking-tokens-for-sign-in-with-apple). See [Apple deletion guidance](https://developer.apple.com/support/offering-account-deletion-in-your-app/) and [Play deletion guidance](https://support.google.com/googleplay/android-developer/answer/13327111).

Draft model for review is a free companion with no purchase prompts. Direct Account and billing and Usage shortcuts were removed. Browser routes for security, mailbox connection, API keys, members and signup still need traversal on free, limited and paid accounts. Verify dashboard navigation and cap errors do not steer users to external payment, including after login redirects. Restrict unsafe destinations before submission. Confirm storefront-specific rules under [Apple review guidelines](https://developer.apple.com/app-store/review/guidelines/) and [Play payments](https://support.google.com/googleplay/android-developer/answer/9858738).
