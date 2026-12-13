---
name: attachments
description: Load before reading, downloading or attaching email attachments with MCPEmails (email_read extract or attachment, attachments on draft or email_compose, upload links), and whenever a call returns server_busy_large_files or a size error.
---

# Attachments with MCPEmails

## Read what a file says: extract

To know what is in an attachment, call `email_read` with `action: "extract"`, the `message_id`, and `attachment_index` (0-based) or `filename`. It returns the text (Excel sheets as CSV) for most document, sheet, slide, mail, calendar, contact, archive and text formats; not .xls, .ppt, audio or video. Images and scanned PDFs come back as images, with no OCR. Long output is truncated, and the result says so.

Use `action: "attachment"` (download) only when the user needs the file itself. It returns the bytes, or a short-lived download link for large files, and costs far more than extract.

Run extract and download one at a time. On `server_busy_large_files` nothing changed: let the other reads finish, then retry the same request once.

## Attaching files: never paste large base64

The `attachments` list on `draft` and `email_compose` takes, in order of preference:

1. A file from another email: `{"source_message_id": "<message id>", "attachment_index": 0}` (or `filename`). The server copies the bytes; nothing passes through the chat.
2. A file the user has: `draft` with `action: "upload_link"` and the `filename`. Give the user the `page_url` to upload it in their browser (or use the `put_url` if you have the file in a shell), then attach `{"upload_id": "<upload_id>"}`. The link lasts 2 hours.
3. Inline `{filename, mime_type, data}` base64. The server's only limit is the 15 MB per message, but every byte passes through your own output, which is slow and often truncated. Keep it to small files you made yourself, up to about 100 KB; use an upload link for anything larger.

Never mix `data`, `source_message_id` and `upload_id` in one entry. Updating a draft with `attachments` adds files and keeps the ones already there.

`schedule` is the exception: it takes inline base64 only, so for a large file make a draft and send it when the time comes, or tell the user.

## Size limits

- One outgoing message: 15 MB of attachments in total, whatever the source.
- One upload: 15 MB. The draft card's Attach button: 5 MB.
- Download or extract: 25 MB per attachment. The whole original (.eml): 30 MB.
- Forward: the original's attachments go along (byte for byte from IMAP and Gmail, copied by Outlook), up to 40 MB from IMAP inboxes and 25 MB from Gmail or Outlook.

If a file is over the limit, say so and suggest sharing a link instead. Do not split or recompress it on your own.
