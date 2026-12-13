---
name: scheduling-mail
description: Load before scheduling an email to send later with MCPEmails (schedule, schedule_list), and to list, cancel or check a scheduled send.
---

# Scheduling mail with MCPEmails

## Create

- `schedule` with `action: "create"`, `body` and `send_at` (ISO 8601 with a timezone offset, in the future). Delivery is within about a minute of that time.
- A scheduled reply keeps its thread: pass the `message_id` of the message being answered (`to` and `subject` then default from it), or `in_reply_to` for a message outside the inbox. Threaded scheduled replies work on Gmail and IMAP inboxes, not on Outlook; plain scheduled sends work everywhere.
- Show the user the message and the send time before creating it. Keep the result's `id` (the scheduled send) and `send_id`.

## List and cancel

- `schedule_list` shows what is queued (status `pending`, or `sending` while it goes out).
- `schedule` `action: "cancel"` with the `id` works only while the status is still `pending`. A cancelled send leaves `schedule_list`.

## Prove it did not go out

`email_read` `action: "send_status"` with the `send_id` from the create result. A cancelled send answers `status: "cancelled"` and `sent: false`. Other answers: `scheduled` (still queued), `in_progress`, `sent` (with `sent_at`), `failed`.
