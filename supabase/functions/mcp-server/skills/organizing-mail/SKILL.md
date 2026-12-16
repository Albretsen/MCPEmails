---
name: organizing-mail
description: Move, copy, label, archive or delete mail. Use for cleanup across folders, partial bulk results and changed message IDs.
---

# Organize the intended messages

Preview the exact filter and representative matches before a sweep. Confirm the inbox, destination, scope and whether the user wants copies or moves. Prefer explicit IDs for a selected set. Never broaden the filter after approval.
{{folder_list}} identifies the destination in this inbox. Use its actual ID or name.
{{folder_create}} creates a missing folder when requested.
{{email_move}} moves a selected message. IMAP may return a new ID.
{{email_move_batch}} moves selected IDs to `destination_folder_id` in batches of up to 500.
{{email_copy}} keeps the original in place.
{{email_copy_batch}} copies a selected set. Repeating it may create duplicates.
{{email_archive}} removes mail from the inbox. Gmail uses labels rather than a separate Archive folder.
{{email_flag}} changes message flags. IMAP keywords differ from folders.
{{email_search_and_move}} acts on matching messages immediately unless held for review. If `has_more` is true, check remaining matches against the approved scope before continuing.
{{email_delete}} can remove mail. Check trash versus permanent behavior before acting. Never escalate from trash to permanent deletion on a retry.
{{email_delete_batch}} applies to the selected IDs. Check every outcome.
{{email_search_and_delete}} affects matches beyond a single preview page. Only use it for an explicitly authorized sweep.

A review card is a pending plan. After execution inspect `succeeded`, `failed` and any cancelled or unprocessed rows. Verify the destination and keep `new_message_id` for later work. Reconcile partial or uncertain results before retrying only the outstanding items. Report counts and any unresolved failures.
