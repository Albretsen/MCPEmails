# Mobile UX replay guide

Use this as a manual checklist. Run each row separately. A successful browser handoff proves only that the intended page opened. A sample decision never proves delivery.

The [on-demand physical iPhone check](../../apps/mobile/device-tests/README.md) automates a read-only subset of the current screen’s path. Run only on request. It has no schedule.

## Starting points

- **Guest** — Follow [native setup](native.md) in an isolated development build. Use real staging mode, signed out. Use an unlocked device. For fresh registration, start on Welcome. Never clear someone else's session.
- **Example** — Open `mcpemails-dev://preview/welcome` on Android or `com.mcpemails.staging://preview/welcome` on iOS. Choose Try an example.
- **Queue** — Open the same scheme with `preview/attention/populated` in place of `preview/welcome`. Reopen that link to reset each case. Preview links require a development build. Keep the sample and live sessions separate.
- **Paired** — Use [the no-delivery staging account](settings.md) with a dedicated session. Confirm the staging marker and no-delivery flag. If either fails, record Blocked and stop that case. Do not reset shared fixtures.
- **Hosted** — Use only an owner-controlled staging test account and its test inboxes. Use synthetic subjects, recipients and documents. Never send real email, grant new permissions, change subscriptions or reset a real password. Restore initial settings and remove only newly created test drafts.

Record build SHA, platform, viewport, text size, session type, starting state, tap sequence, expected and actual outcome, and cleanup. Mark each row Pass, Fail, Partial or Blocked. Include redacted evidence outside the repository. Run at standard size and repeat dense screens at accessibility XL on a compact phone.

## Core paths

| ID and goal | Steps | Expected result |
| --- | --- | --- |
| A1 Recover access | Guest → I already have an account → Use password → submit blank → Forgot password? → device Back | Email validation, then the correct environment’s reset form without prefilled secrets. Return to sign-in. Stop before requesting mail. |
| A2 Resume registration | Guest → Create account → Sign up with email in browser → Back without completing → Resume signup in browser | Signup reopens. Back to sign in still offers providers. Open Google and GitHub separately and cancel each. |
| A3 Verify a receipt | Example → Find an invoice → Adobe Invoice.pdf → Done. Immediately open again twice. Repeat on a cold launch. | One page shows paid status and total. If opening fails, retry or dismiss without any claim that you can remove the sample. |
| A4 Verify recipients | Queue → Friday’s design review → scroll From through Bcc → Conversation → Review notes → Done → Edit → type invalid Bcc → Save | No hidden characters or clipped chips. At XL, labels stack above addresses. Invalid Bcc blocks save. Cancel and discard. |
| A5 Repair access | Queue → Settings → Mailboxes → Studio → Reconnect mailbox → Simulate resolution → Back to Attention → Recent activity | Studio shows Connected, the reconnect action and pending problem disappear, and history records resolution. Repeat from Attention and check Settings. |
| A6 Silence alerts | Queue → Settings → Notifications → Alex → toggle message details and quiet hours → immediately Back → reopen. Change Until, leave, return. | No Save button. Both changes and time persist within preview. Matching start and end are rejected. Web settings never imply device push changed. |
| A7 Save reliably | Paired → repeat A6 rapidly, then reopen from Mailboxes → Web notifications. Repeat with network disconnected during save and once while backgrounding. Reconnect and relaunch. | Last confirmed value survives relaunch. Unconfirmed changes are visible as pending or a warning. Refresh before retry. No changes leak to a second mailbox. Restore original values. |
| A8 Protect a scheduled send | Queue → Print estimate → Edit → Now → Cancel → Keep editing → Cancel → Discard → Approve schedule → simulate verification | Original time remains. Confirmation says Scheduled. No immediate-send wording. |
| A9 Reject from an alert | Queue → Preview → walkthrough, or open the queue link ending in walkthrough instead of populated. Wait for arrival, expand → Reject → simulate verification → Recent activity | One rejection, no remaining request. Repeat with Review and cancel verification. The draft remains pending. |
| A10 Recover from failure | Open queue with offline, then error in place of populated → Try again each time. Open Send failed and resolve the sample. | Retry restores items. Failed send explains that nothing was sent. Resolution moves the sample to history. |

## Support-driven scenarios

These synthetic cases reflect recurring support themes. Start with B1–B4 when testing inbox setup and authorization. Web click clusters indicate where to investigate, not why a user struggled.

| ID and goal | Steps | What to verify |
| --- | --- | --- |
| B1 Missing app password | Hosted → Connect an inbox → Yahoo or custom IMAP → assume the provider has no app-password menu. Try help and Back. | Provider-specific next step, safe exit and no request to paste credentials in chat. Check that changing provider clears unrelated instructions. |
| B2 Repeated connection failure | Hosted → custom IMAP → use a controlled failing TLS fixture, retry, then correct the host. Separately simulate an SMTP-only failure. | Distinguish incoming mail from sending failures, preserve safe fields, never suggest disabling TLS, and avoid a duplicate mailbox. |
| B3 Repeated consent | Hosted → connect an assistant → cancel authorization → return and retry. With an already authorized assistant, ask twice for a read-only inbox summary. Compare with Settings → Approvals. | Identify which prompt belongs to the assistant, account authorization or outgoing mail. Changing a sending rule must not be suggested to fix read consent. |
| B4 Approval missing on phone | Paired → keep Attention visible → add one synthetic request using the arrival instructions in settings.md. Check the same account and mailbox on both surfaces. Resolve on the second device while reviewing on the first. | Arrival appears without manual refresh. A stale request cannot commit twice. Check history and distinguish pending, handled and wrong-account states. |
| B5 Connected but cannot read | Hosted → inspect mailbox status → check connection → search a known synthetic subject in the same inbox through the assistant. Compare with a second inbox. | Distinguish connection health from a successful read. An error must not be presented as zero messages. Record mailbox brand and connection method separately. |
| B6 Draft versus reply | Hosted → locate a seeded message → create a standalone draft, then a linked plain-text reply draft. Inspect draft list and original thread. Delete only the two created drafts. | Both drafts are recoverable, reply points at the right thread, neither is sent. Report if read works but a write or threading fails. |
| B7 Wrong account or limits | Hosted → select a preconfigured test account with a known allowance → inspect workspace and usage → open the assistant’s account identity → return to the app | Verify identity and active workspace before attributing a limit to the plan. No purchases. |
| B8 Privacy and permission | Paired → compare browser details with phone notification settings → deny phone permission → reopen settings. Repeat with app lock enabled on an eligible device. | Denial has a recovery route. Locked views and notification previews do not leak details. Verify real push separately from the walkthrough. |

## Release matrix

Use every lane for a full review. Log the outcome of each variant separately. Record the actual app build, backend revision, device, test account class and any missing access. Leave a failed attempt in the evidence when a rerun succeeds.

| Journey | Replay and required outcome |
| --- | --- |
| New user | Start clean → examples → decline or exit signup → register on a disposable staging alias → verify if required → return to native sign-in → connect an inbox → connect an assistant → cold launch. Check progress, duplicate signup and cancellation at each handoff. |
| Returning user | Try wrong password → forgot password → open delivered link → mismatch → correct → reuse link → verify old password fails and new works. Repeat with a different browser, expired link and offline recovery. Test Apple and Google independently, including cancellation and returning to the correct account. |
| Mailbox owner | Run B1–B7. Cover wrong IMAP host, SMTP failure, revoked access, reconnect and duplicate connection. Reopen each provider guide, cancel and return. Verify reads from the selected mailbox after reconnect. |
| Assistant user | Deny consent → retry with minimum scope → complete PKCE → repeat a read → revoke → retry. Check both hosted setup guides. Test each sending rule on isolated test state and restore it. |
| Approver | Run A1–A10 and B4. Compare unchanged, edited, scheduled and rejected decisions. Include attachment preview and removal, peer edits and duplicate decisions. Check the original thread and recipient mailbox separately. |
| Away from desk | Run the [physical suite](../../apps/mobile/device-tests/README.md). Repeat when notifications are off, when a peer handled the request, after switching account and on locked hardware. Check notification content, long press, protected review, biometric cancellation, retry and privacy in app switcher. |
| Interrupted user | Flip preferences quickly → Back → cold launch. Repeat offline, on reconnect and during a competing change. Verify no silent loss or stale overwrite. Repeat with failed rule writes. |
| Scheduler | Try invalid time, reschedule, cancel, peer change and delivery at the new time. Force disconnected mailbox at dispatch. Verify retry unavailable until repaired. Distinguish failed, retrying, uncertain and already sent. Check destination after the due time and count copies. |
| Leaving user | Switch account, sign out, reopen, attempt stale deep link. Check prior data is hidden. For a disposable user only, try deletion cancellation and completion, then verify access is gone. |
| Accessibility | Repeat dense screens in dark and light mode, compact width, large text, reduced motion, screen reader and keyboard visible. Check focus order, truncation, tappable controls and error recovery. |

Use the device-tests subdirectories for onboarding, physical alerts, isolated failures and delivery. Run delivery only with explicit permission for actual messages between the two owned seed addresses. Keep all write fixtures separate from store reviewer accounts. Record server evidence and screen evidence separately. A successful service call cannot certify its native controls.
