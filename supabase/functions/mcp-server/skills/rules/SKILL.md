---
name: rules
description: Load before setting up, changing or checking an automation in MCPEmails (automation, automation_read), a rule that moves, labels, marks read, forwards or drafts replies to new mail on its own.
---

# Rules (automations) with MCPEmails

A rule is a stored search plus one action, run on a schedule with no model in the loop. Actions: move, label, mark_read, forward (always held for approval unless a person allowed every address in the dashboard) and draft_reply (writes a draft only). Rules never delete mail.

## Set one up

1. Dry run: `automation_read` `action: "preview"` with the `filter` and an `inbox_id`. It shows what the filter matches now and changes nothing. Show the user.
2. `automation` `action: "create"` with `name`, `filter`, `rule_action` and `interval_minutes`. The rule is created disabled.
3. `automation` `action: "enable"` with the `automation_id`, after the user agrees.

## When it runs

- The first run comes within about a minute of enabling. After that, every `interval_minutes` after the previous run ends. There is no run-now action.
- It acts only on mail that arrives after it is first enabled, unless `include_past_mail` is true. To test a new rule, send a matching message right after enabling it, so it arrives before that first run; mail that arrives after it waits a full interval (15 minutes at the least).

## Check it

- `automation_read` `action: "runs"` with the `automation_id` shows each run and its counters.
- Check the mail too: list the destination folder for a move, or for an IMAP label (a keyword) search with `query: "KEYWORD <name>"`.
- `automation_read` `action: "list"` shows every rule in the workspace. Check each rule's `inbox_id` before you change or delete one.
- An enabled rule that has not run shows why in `paused_reason`, `disabled_reason` or `consecutive_failures`.
