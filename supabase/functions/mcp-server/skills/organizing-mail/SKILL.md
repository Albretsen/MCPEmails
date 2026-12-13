---
name: organizing-mail
description: Load before moving, copying, archiving, flagging or labelling email with MCPEmails (email_organize, email_search_and_move, folder), and whenever the user asks to tidy, file or label messages that match a search.
---

# Organizing mail with MCPEmails

## Messages you have ids for: email_organize

`email_organize` acts only on the `message_id` values you pass: `move` or `move_batch` (up to 500) into `destination_folder_id`, `copy` or `copy_batch`, `flag`, and `archive`. Each is undone by another call, such as a move back.

On IMAP a move gives the message a new id. Use the `new_message_id` from each result row for any further action, including moving it back.

## Everything matching a search: email_search_and_move

It moves every match at once, up to `limit` (default and maximum 500). It does not ask first, except on an inbox set to review bulk plans, where a card asks the user. So:

1. Run the same criteria through `email_read` `action: "search"` and show the user what matched.
2. Call `email_search_and_move` with those criteria only after they agree.
3. `has_more: true` means matches were left behind; run it again or move the rest with `move_batch`.

A result may carry an `undo` object. It backs the Undo button on the result card; no tool takes it. To undo yourself, move the messages back with `move_batch` and the new ids.

## Labels

- Gmail: folders are labels. A move adds the destination label and removes INBOX.
- IMAP: `inbox_list` reports `labels: false` because there are no label folders; the `labels` on an IMAP read are keywords. To file a message under a name, move it to a folder (create one with `folder`). To keep it in INBOX as well, use `copy_batch` instead.
- Only an automation applies a label without moving (a Gmail label, an Outlook category or an IMAP keyword); see the rules skill. To check an IMAP keyword, search with `query: "KEYWORD <name>"`.

## Check the result

Batch calls and `email_search_and_move` return `succeeded` and `failed` with a row per message; a single move returns `success`. To confirm, list the destination folder with `email_read` `action: "list"`.
