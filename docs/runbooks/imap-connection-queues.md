# IMAP connection queues

The MCP server uses Postgres leases to admit up to three connections per
normalized host and login across workers. Built-in queues cover Yahoo, AOL,
AT&T and Amazon WorkMail by domain suffix, plus the exact endpoint
`imap.exmail.qq.com`. The first-party client uses its own connection pool.

## Opt in another host

1. Check that parallel calls to the same mailbox routinely fail after login.
   Compare their `connect_ms`, `select_ms`, `search_ms`, `fetch_ms` and
   `lease_wait_ms` with successful calls. An unfinished command may have
   no timing sample at the deadline.
2. Set the Supabase Edge Function secret `IMAP_QUEUED_HOSTS` in the intended
   environment. Supply comma-separated exact hostnames such as
   `mail.example.net,imap.example.org`. Preserve other entries. Hostname
   comparison ignores case, surrounding spaces and a trailing dot.
   Do not include usernames, ports, URLs or wildcards. Keep private hostnames
   out of source control and logs.
3. Verify on fresh MCP workers that overlapping requests queue. Check
   `lease_wait_ms`, `connection_limit`, `search_timeout` and successful
   completions together. A queue adds one lease acquisition per connection.
   Remove the host from the secret if throughput falls without fewer failures.
   Clearing this secret removes all optional entries and keeps built-in queues.

The existing queue can lower the cap temporarily on a connection refusal
or mid-command disconnect. It waits up to about 20 seconds for a slot.
The store fails open on database errors and RPC timeouts. An isolated slow
search can still reach its deadline even with no other calls.
