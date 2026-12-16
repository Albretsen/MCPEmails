---
name: finding-mail
description: Find missing or historical messages across inboxes and folders, handle ambiguous accounts, search timeouts, empty results and incomplete pages.
---

# Find mail without losing results

{{inbox_list}} resolves the exact `inbox_id`. Refresh it for `inbox_not_found` or `inbox_ambiguous`. Ask if the intended account remains unclear. Use `inbox_id: "all"` only where advertised, otherwise check permitted accounts separately. Keep each hit's inbox and opaque message ID together.
{{folder_list}} gives real folder IDs, names and roles. Refresh on `folder_not_found`. Use returned paths for Outlook and localized IMAP names. Gmail archives remove the INBOX label.
{{email_list}} gives recent mail in one folder without search criteria. It is a useful fallback for a slow server.
{{email_search}} requires a real criterion. Start with sender or subject and a bounded date range. Criteria combine with AND. `since` includes its date and `before` excludes it. IMAP uses whole days. Verify exact timestamps yourself.

On `search_timeout`, split the original period into smaller windows and search headers before bodies. Keep covering older windows until the requested range is complete. On IMAP verify `has_attachments` on individual results.

Check `searched_folders` and per-inbox failures. IMAP normally searches INBOX only. `include_folders` replaces defaults, so include inbox, sent and archive when relevant. On IMAP `["*"]` still excludes trash and spam unless named. On Gmail and Outlook it uses the provider default. Report skipped folders before concluding nothing matched.

Follow `next_offset` as `offset` with unchanged criteria while `has_more`. Deduplicate copies by nonempty `rfc_message_id` for summaries, retaining each provider ID for actions.
{{email_read}} reads a selected row by `message_id`. If `body_truncated`, pass `body_next_offset` as `body_offset`. On `message_not_found`, search again in the correct account and folder. Moving mail can change its ID.
{{email_read_batch}} can return per-message errors. Retry only unresolved items, in smaller batches after other large reads finish.
Respect retry delays. If authentication needs renewal, ask the user to reconnect the affected account. Never request their password in chat.
