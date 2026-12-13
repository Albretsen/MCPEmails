---
name: held-sends
description: Load whenever an MCPEmails send, reply, forward or draft send comes back held, pending approval, asking for confirmation, or refused with a send limit (pending_approval, hold_reason, chat_confirmation_required, reply_collision).
---

# Held and pending sends with MCPEmails

- `status: "pending_approval"`: nothing was sent; a person must approve. If a review card is showing, the user approves there; otherwise give them the `review_url`. Do not send it again.
- A hold with `hold_reason` (the same message went to many recipients in an hour): do not resend or reword it; tell the user what the result says.
- `chat_confirmation_required`: show the user the full message and ask. Only after their yes, repeat the same call with the `confirmation` code from the result.
- `reply_collision` (shared mailbox): someone else already replied. Tell the user who and when; repeat with `send_anyway: true` only if they say so.
- `daily_send_limit`, `sends_paused_provider_refusals`, `sends_frozen`: nothing was sent and retrying will not help now. Say so plainly.

To check a held send later, call `email_read` `action: "send_status"` with the result's `send_id`: `held` while it waits, `scheduled` once approved, `sent` after it goes out, `rejected` if the approval was declined, cancelled or expired (nothing was sent).
