---
name: sending-mail
description: Load before writing, replying to, forwarding or scheduling email with MCPEmails (draft, email_compose, schedule), and whenever a send comes back held, pending approval, or asking for confirmation.
---

# Sending mail with MCPEmails

## Draft first, send on the user's yes

1. Save the message as a draft: `draft` with `action: "create"` for a new message, `action: "reply"` with the `message_id` for a reply. The body is plain text, not Markdown.
2. Show the user what will go out: recipients, subject and the full body. If the draft card is shown in the chat (the result says so), the card is that view. Do not paste the text again, and do not say the card is missing or failed to render. Otherwise show them yourself: the result's `body_text` (or `draft_read`) has the full body.
3. Send only after the user says yes in the chat: `draft` with `action: "send"` and the `draft_id`.
4. To change a draft, use `action: "update"` with only the fields that change. On IMAP inboxes every update returns a new `draft_id`; use the newest one.

`email_compose` sends at once. Use it only when the user has already approved that exact message.

## Reply, forward or new message

- Answering a message: reply (`draft` `action: "reply"` or `email_compose` `action: "reply"` with the `message_id`). Recipients come from the original's Reply-To or From, and the reply stays in the thread. Add `reply_all: true` only when the user wants everyone.
- Passing a message on: `email_compose` `action: "forward"` with `message_id` (or `message_ids`) and `to`. The recipient gets `Fwd: <subject>`: your optional `body` note, a `---------- Forwarded message ----------` block, then the original's body byte for byte, attachments included. `as_attachment: true` attaches the whole original as an .eml instead. Outlook inboxes send Outlook's own forward. A forward cannot be drafted: show the user the recipients, subject, your note and the attachment list, and call `email_compose` only after their yes. The result's `attachments_forwarded` counts the original's files that went along.
- Only something unrelated to an existing message is a new message (`action: "create"` or `email_compose` `action: "send"`).

If a reply or forward is refused, do not rebuild it as a new message with `send`: that drops the thread and can reach the wrong people. Tell the user what the result said. If the message is not found, search for it again and use the current id.

## Checking that a reply threaded

Compare Message-IDs, not ids. `email_read` `action: "read"` gives a message's Message-ID as `rfc_message_id`; a threaded reply's `in_reply_to` equals the original's `rfc_message_id`, which is also the last entry of `references`. All three are written without angle brackets. On IMAP, a send result's `message_id` is the sent Message-ID itself (its `rfc_message_id` without brackets), not an id `email_read` takes; to read the sent copy, search with `include_folders: ["sent"]`. On IMAP `thread_id` is not a thread key; on Gmail and Outlook it is the real thread.

## Held, pending and confirmation results

- `status: "pending_approval"`: nothing was sent; a person must approve. If a review card is showing, the user approves there; otherwise give them the `review_url`. Do not send it again.
- A hold with `hold_reason` (the same message went to many recipients in an hour): do not resend or reword it; tell the user what the result says.
- `chat_confirmation_required`: show the user the full message and ask. Only after their yes, repeat the same call with the `confirmation` code from the result.
- `reply_collision` (shared mailbox): someone else already replied. Tell the user who and when; repeat with `send_anyway: true` only if they say so.
- `daily_send_limit`, `sends_paused_provider_refusals`, `sends_frozen`: nothing was sent and retrying will not help now. Say so plainly.

## Scheduled sends

- `schedule` with `action: "create"`, `body` and `send_at` (ISO 8601 with a timezone offset, in the future). Delivery is within about a minute of that time.
- A scheduled reply keeps its thread: pass the `message_id` of the message being answered (`to` and `subject` then default from it), or `in_reply_to` for a message outside the inbox. Threaded scheduled replies work on Gmail and IMAP inboxes, not on Outlook; plain scheduled sends work everywhere.
- Show the user the message and the send time before creating it. `schedule_list` shows what is queued; `action: "cancel"` with its `id` works while it is still pending.
