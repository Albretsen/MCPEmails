# Delivery and recovery checks

Run on demand alongside the [iPhone tests](../README.md). These checks exercise the deployed mobile API, MCP, scheduler and real seed mailboxes. They do not drive a screen. Use Node 24, repository dependencies and the owner's existing private staging configuration at `~/.config/mcpemails-staging/staging.env`. Leave `DELIVERY_TIER` unset and reserve the personal seed for the duration. From the repository root run each command in order, stopping on failure.

```sh
cd apps/mobile/device-tests/delivery
node validation.mjs --staging-reject
node replay.mjs --deliver-to-seeds
node recovery.mjs --deliver-to-seeds
```

Expect a few minutes for the dispatcher and mailbox sync. The last two commands send real messages between the owner's two staging inboxes. Encrypted pending approvals are inserted directly to avoid changing sending rules. Tests authenticate as the personal seed and use the mobile endpoints for decisions and schedule changes. Each run signs out its own session. Successful delivery runs move matching Inbox and Sent copies to recoverable Trash and leave audit history intact. Synthetic failure rows are retired and the isolated mailbox is removed. The scripts leave production, existing device sessions, shared sending policies and real mailbox credentials alone.

If interrupted, keep the printed run tag private. Check Attention and Scheduled for that exact tag, reject any pending test approval and cancel any queued test send. Check Sent before repeating a delivery. Match both seed addresses and the exact subject before moving a copy to Trash. Inspect any remaining synthetic mailbox and uncertain fixture separately. Never bulk-delete by prefix. A new run generates a fresh tag.

## Staging observations, 18 December 2026

| Path | Result |
| --- | --- |
| Edit and reject | Empty To, invalid Cc/Bcc, malformed file and past time rejected. Unicode text and filename, attachment bytes, Cc, Bcc, time changes and file removal persisted. Missing file returned 404, stale revisions returned 409. Rejection queued nothing. |
| Competing decisions | One winner for concurrent approvals and one winner for opposing approve/reject. A later approve after rejection failed. |
| Delivery | The revised recipient received the changed body and exact file bytes. No original copy reached the superseded address. Reply linked to the original message ID. Replaying the same key produced one reply in total. |
| Scheduling | A time five seconds ahead failed. Valid reschedule persisted. Stale cancellation failed. A separate cancellation persisted with no arrival after its due time. The rescheduled message arrived once. |
| Failed send | The live worker failed a due job from a synthetic disconnected inbox. Mobile surfaced the connection problem and blocked retry until simulated restoration. A separate injected known failure retried once and reached the recipient. A stale retry and an uncertain-delivery retry both returned 409. |

## User goals to replay on the phone

1. **Correct an assistant's draft.** Open a fresh test approval in Attention, change the destination from the sender to the second seed, revise the text, attach a small file and approve. Verify the second inbox has the revised text and matching bytes. Reply from that inbox. Verify the reply is threaded and no original was sent to the superseded address.
2. **Move one delivery and stop another.** Approve two future test sends. Open Recent activity → Scheduled. Reschedule the first and cancel the second. Reopen the app, compare times and verify the recipient has only the first message after both times pass.
3. **Recover without sending twice.** Inspect a disconnected test mailbox in Attention and its failed job in Recent activity → Failed. Verify retry is unavailable until reconnection. For a known unsent job, recover the mailbox and retry once. For uncertain delivery, check Sent and confirm retry remains unavailable.

Use separate fixtures for manual checks. The scripts consume their own pending approvals. Provider authentication and a real outage during SMTP acceptance remain outside this evidence. The uncertain outcome is injected, and reactivation is simulated on a disposable mailbox. Duplicate and absence checks cover the observation window.
