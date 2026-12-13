---
name: sending-mail
description: Load before writing, replying to or forwarding email with MCPEmails (draft, email_compose), and to check that a reply threaded.
---

# Sending mail with MCPEmails

Sending later: skill://scheduling-mail/SKILL.md. Held, pending-approval or confirmation results: skill://held-sends/SKILL.md.

## Draft first, send on the user's yes

1. Save a draft: `draft` `action: "create"` for a new message, `action: "reply"` with the `message_id` for a reply. The body is plain text, not Markdown.
2. Show the user the recipients, subject and full body. When the result says the draft card is shown, the card is that view: do not paste the text again or say the card is missing. Otherwise show the result's `body_text` (or `draft_read`).
3. Send only after the user says yes in the chat: `draft` `action: "send"` with the `draft_id`.
4. To change a draft, `action: "update"` with only the changed fields; on IMAP each update returns a new `draft_id`, so use the newest.

`email_compose` sends at once, so use it only for a message the user approved as is. Send and reply results carry `attachments_sent`, the number of files on the outgoing message.

## Reply, forward or new message

- Answering a message: reply (`draft` or `email_compose` `action: "reply"` with the `message_id`). Recipients come from the original's Reply-To or From, and the reply stays in the thread. Add `reply_all: true` only when the user wants everyone.
- Passing a message on: `email_compose` `action: "forward"` with `message_id` (or `message_ids`) and `to` sends `Fwd: <subject>`: your optional `body` note, a `---------- Forwarded message ----------` block, then the original's body byte for byte, attachments included. `as_attachment: true` attaches the whole original as an .eml instead; Outlook inboxes send Outlook's own forward. A forward cannot be drafted: show the user the recipients, subject, note and attachment list, and call it only after their yes. `attachments_forwarded` counts the original's files that went along.
- Only something unrelated to an existing message is a new message (`action: "create"` or `email_compose` `action: "send"`).

If a reply or forward is refused, tell the user what the result said; never rebuild it as a new message with `send`, which drops the thread and can reach the wrong people. If the message is not found, search again and use the current id.

## Checking that a reply threaded

Compare Message-IDs, not ids. `email_read` `action: "read"` gives a message's Message-ID as `rfc_message_id`; a threaded reply's `in_reply_to` equals the original's `rfc_message_id`, which is also the last entry of `references`. All three are bare, without angle brackets.

On IMAP a send, reply, forward or draft send result's `message_id` is the sent Message-ID in angle brackets (`<id@host>`), which `email_read` does not take, and `rfc_message_id` is the same value without brackets, the one to compare. Find the sent copy by searching `include_folders: ["sent"]`. On Gmail and Outlook `message_id` is the sent copy's own id, which `email_read` takes, and `thread_id` is the real thread; on IMAP `thread_id` is not a thread key.
