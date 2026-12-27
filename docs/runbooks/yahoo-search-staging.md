# Yahoo search checks on staging

Use only a dedicated Yahoo test account containing invented messages. Do not
use production keys or mailboxes. The included offline tests use two simulated
IMAP connections and require no Yahoo login.

```sh
HOST_GUARD_SKIP_NETWORK_TESTS=1 deno test --node-modules-dir=none --allow-read --allow-env --allow-run=git \
  supabase/functions/mcp-server/{yahoo-search,imap-leased-connect,imap-search-partial}.test.ts
```

## Deployment and rollback

Both options default on only for APP_ENV=staging and the staging web origin.
Set YAHOO_SEARCH_PARALLEL=0 or YAHOO_SEARCH_PREVIEWS=0 independently on the
staging MCP server to disable either one. Restore with 1. Refresh the tool
listing after a rollout. No database change is required.

Use email_search (or email_read with action search) on one test inbox using
imap.mail.yahoo.com. Ordinary searches keep standard previews. A search with
at least five resolved folders may borrow a second session. It needs a fast
first lease and enough remaining time. The second lease is a single attempt
under a lower cap, so competing calls retain headroom under the normal cap.
Other hosts, multi-inbox searches, bulk changes, automation and the first-party
client keep their usual behavior.

## Compare like searches

- Start with the parallel switch off and repeat the same calls with it on.
  Compare 1, 3, 5, 10, 20 and 50 folders. Include a no-match query, subjects,
  senders, date ranges, full text, identical dates across folders, and pages
  with offsets. Keep the mailbox unchanged between runs.
- Compare preview_mode standard, brief and none with limits of 10, 20, 50
  and 100. Brief avoids fetching additional bytes after the initial 2 KB.
  None skips body previews while retaining envelope and attachment metadata.
  Empty previews are intentional in this mode. Check the cost of follow-up
  reads if an agent needs more information.
- Verify ordered IDs, totals, flags, attachment indicators, folder coverage,
  and pagination against the serial control. For incomplete results verify
  that the note accurately identifies the coverage. Exercise refusal, stalls
  and bursts on the simulator before testing with live accounts.

## Measurements

Use bounded staging function logs. Aggregate the numeric fields on tools/call
records with dispatch_name email_search and yahoo_search equal to 1.
Do not export the original log records.

- Compare p50 and p95 duration_ms for successes, separately for search_complete
  equal to 1. Use all calls for error rates, including connection_limit and
  search_timeout from the activity log. Track incomplete successes separately.
- Group by folders_requested, search_limit, preview_mode (0 standard, 1 brief,
  2 none), and whether parallel_folders is positive. Track parallel_eligible,
  parallel_fallback, folders_done, folders_capped, search_returned and partial_result.
- connect_ms already includes lease_wait_ms. Use connect_nonlease_ms for the
  remainder. select_count and search_count include both connections. Durations
  and byte counts prefixed with peer_ overlap the primary and must not be added
  to wall time. summary_fetch_ms excludes preview_extension_ms. Compare
  preview_extensions and preview_extension_bytes at equal workloads.

A useful staging target is a 30% reduction in broad-search p95 with equal
or better result coverage. Reject a change that increases connection-limit
failures, lease p95, or single-folder latency, or changes complete results.
