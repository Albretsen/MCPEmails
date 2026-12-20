# Contacts and Calendars release checklist

The candidate starts with a Microsoft-only read pilot. Production remains closed. “Fixed” records an implementation and regression test on the preparation branch. A live result applies only to the deployment and key tested.

| Finding | Candidate status | Evidence or remaining gate |
| --- | --- | --- |
| H1 Guest notifications | Fixed for one-off Outlook events, live verification pending | Notifications require a separate workspace opt-in. Test removal of the opt-in and changing recipients between review and confirmation. Keep recurring guest changes disabled. |
| H2 Provider coverage | Open | The read-only staging check found three Outlook calendars and zero Outlook books on the test key. Verify both Microsoft account types and separate DAV providers before admitting them. |
| H3 Rollout and recovery | Fixed in local rehearsal, deployed rehearsal pending | The disposable database test covers the closed baseline, independent pauses, stale approvals and restored credentials. Verify the deployed origin and key isolation before admission. |
| M1 Read-only calendar reconnect | Fixed | The dashboard allows reconnecting at the existing read scope with writes paused. |
| M2 Paused calendar grants | Fixed | Discovery remains available. Individual downgrades preserve other paused grants. |
| M3 Book discovery | Fixed | The MCP list pages through readable grants, including read-only books. Only eligible books report writable access. |
| M4 Outlook Contacts recovery | Fixed | New connections store an account identifier. Reauthorization checks the same identity, key, revision and access mode. Older expired grants without proof require a fresh connection. |
| M5 Error reporting | Fixed | Aggregate health output separates access, approval, expiry during confirmation, conflict, provider failure and unknown outcome. Missing or already consumed reviews share the approval category to avoid revealing their state. |
| M6 Dashboard acceptance | Open | Automated UI checks cover recovery, paused grants and focus. Desktop and mobile acceptance with live accounts and screen readers remains outstanding. |

## Before approving a pilot

- [ ] Record the candidate web and MCP revisions, database target and migration status in the private release log. Follow the [rollout procedure](calendar-rollout-staging.md). Confirm the web and MCP switches are off and the intended production row is paused with an empty cohort.
- [ ] On staging, connect a controlled personal Outlook account and a work account. Start with no selected calendars. Test free/busy, details, shared calendars, absent Teams capability and denied consent. Run both staging check scripts. Confirm a second key and a removed member cannot call previously listed tools.
- [ ] Search a synthetic contact from both surfaces. Verify the seventh read-only book through pagination, same-name conflicts and partial results. Test an empty book, nested folders, same-account renewal, wrong-account rejection, disconnect and revoked consent. Repeat for each DAV provider before enabling it.
- [ ] On both dashboard layouts, check narrow and wide screens with keyboard and screen reader. Verify focus after cancel, validation messages, translated permissions, single occurrence versus series, pending reviews, expiry, rejection, approval and disconnect. Record product owner acceptance.
- [ ] Before enabling writes, use synthetic records only. Exercise direct dashboard contact edits and the MCP proposal, approval and confirmation flow for both products. Verify provider state once, reject replay, change a grant during review, pause and resume, and verify stale confirmations fail. Reconcile uncertain outcomes at the provider before any retry.
- [ ] Before enabling invitations, use only the two controlled staging mailboxes. Verify organizer updates, removed guests, attendee responses, actual delivery and cancellation. Confirm recurring exception guests cannot receive an unreviewed notification. Leave the additional invitation switch unset until sign-off.
- [ ] Confirm provider consent copy, callback registration, encryption compatibility, retention jobs and rollback build. Keep Google and unverified providers excluded. Review failure categories and overdue counts after each cohort change.
