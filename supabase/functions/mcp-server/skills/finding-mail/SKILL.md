---
name: finding-mail
description: Load before looking for email with MCPEmails (email_read list or search, folder names, several inboxes), and whenever a call fails because several inboxes are connected, an inbox or folder is not found, a search timed out, or a search has no criterion.
---

# Finding mail with MCPEmails

## Start with the ids

1. Call `inbox_list` once. Keep each `inbox_id`.
2. With more than one inbox, pass `inbox_id` (or `inbox` with the address). A call without one fails and lists the inboxes: retry the same call with one of those ids. Do not guess an id; if one matches nothing, call `inbox_list` again.
3. To search every inbox at once, pass `inbox_id: "all"` to `email_read` `list` or `search` when its `inbox_id` description offers "all" (a Pro feature). Each hit carries its `inbox_id` and `inbox_address`. If "all" is refused, search the inboxes one by one.
4. Before naming a folder, call `folder_list` for that inbox and reuse an `id` or `name` from it.

Message ids are opaque. Reuse them exactly as a result gave them; never build or edit one.

## List or search

- Newest mail in one folder: `email_read` `action: "list"` with `folder`, and `unread: true` for unread only. It takes no criterion and no dates.
- Anything else: `email_read` `action: "search"`. A search needs at least one real criterion; `limit`, `offset` and `include_folders` alone are rejected. Criteria combine with AND.

## Narrow first, read bodies last

1. Start with `from` and a `since` a few days or weeks back. Add `subject` if you know a word in it.
2. Use `body` or `text` only when the cheaper fields cannot find it. On plain IMAP servers they are much slower.
3. Dates: `since` is on or after, `before` is strictly before. A day-first date like `01-08-2026` is refused. On IMAP, dates match whole days, so `since: "24 hours ago"` also returns mail from earlier that day; check each result's `date`.
4. `has_attachment` is ignored on IMAP inboxes: search on the other fields, then keep the rows whose `has_attachments` is true.
5. Read the matches with `action: "read"` (or `read_batch`) only after the search found the right ones.

If a search times out, do not repeat it: list the folder, or search `from` or `subject` with a recent `since`.

## Which folders a search covers

- Without `include_folders`: IMAP searches INBOX only. Gmail and Outlook search every folder except the trash (and Spam on Gmail). An IMAP search lists the folders it covered in `searched_folders` (under `inbox_id: "all"`, per inbox in `inboxes[]`), so `total: 0` there means "not in these folders", not "does not exist".
- `include_folders` replaces that default: only the folders named are searched. Add `inbox` to keep INBOX, for example `["inbox", "archive", "sent"]`. Under `inbox_id: "all"` the aliases resolve per inbox.
- `include_folders: ["*"]` searches every folder. On IMAP that leaves out trash and spam unless you also name them, as in `["*", "trash"]`; on Gmail and Outlook it is the same as omitting `include_folders`. If the server runs out of time, a note names the folders not searched.
- Each search row carries `rfc_message_id`. The same value in two rows is one message (for example a mail and its Sent copy in another inbox): count it once.
- On IMAP, mail the user sent is in the Sent folder, so include `sent` when it could be there.

## Folder names by provider

- Aliases work where the inbox has that role: `inbox`, `sent`, `drafts`, `trash`, `archive`, `spam`. On IMAP, `folder_list` marks the folder each alias names with `role`.
- Gmail uses labels. There is no Archive label: archived Gmail mail is mail without the INBOX label, so find it with a search.
- Outlook folder names are paths such as `Inbox/Receipts`. IMAP names are whatever the server uses, sometimes localized. Use the name or id from `folder_list`.

A folder that is not found does not exist in that inbox. It is not a temporary fault: call `folder_list` and retry with a real id or name.
