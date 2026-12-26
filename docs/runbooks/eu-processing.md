# Runbook: move hosted mailbox processing to the EU

Status: done. Everyone moved on 2026-12-25, `enforce` has been on since 2026-12-26, and the public text was published the same day on the owner's go.

After the move, Supabase edge functions run in Frankfurt (`eu-central-1`) and Vercel functions in Stockholm (`arn1`). The database is already in Stockholm.

The repo is public. Keep customer names, addresses and measurements tied to a customer out of this file and out of PR text.

## Two pull requests

1. **Routing** (`feat/eu-processing`). Adds the switches. With every switch off, production routing does not change.
2. **Region move** (`feat/eu-processing-regions`, stacked on 1). Moves the Vercel functions that sign in to mail hosts from `iad1` to `arn1`. This has no switch: it is live as soon as it deploys. Merge it at step 5, so that a mailbox is never connected from Stockholm and then read from Virginia for days.

## The switches

| Switch | Where | Values | Effect |
|---|---|---|---|
| `MCP_EU_ROUTING` | Supabase secret | unset, `route`, `enforce` | `route` pins links and internal calls, serves everything, logs strays. `enforce` refuses anything outside Frankfurt with 503. |
| `MCP_EU_ROUTING` | Vercel, web project | unset, `1` | `/api/mcp` and four server-side calls go to Frankfurt. Read at build time. |
| `VITE_MCP_EU_ROUTING` | Vercel, client project | unset, `1` | The web client calls Frankfurt. Read at build time. |
| `mailbox_execution_region` | Vault | absent, `eu-central-1` | The nine patched database dispatchers and `dispatch_inbox_review` ask for Frankfurt. |

`1` is the Vercel value and `route` / `enforce` are the Supabase values. A wrong value in Supabase changes nothing and logs `eu_region_misconfigured`; only `enforce` can refuse traffic.

A changed Vercel variable needs a new build, and the ignore step skips a build with no change under `apps/web` or `apps/client`. Ship each switch with a small commit there.

## Before starting

- Main is green, and both PRs are rebased and green.
- `bash scripts/rehearse-eu-db.sh origin/main HEAD` passes.
- Supabase secret `APP_URL` is exactly `https://mcpemails.com` and `APP_ENV` is not `staging`. Compare the digest from `supabase secrets list` with `printf 'https://mcpemails.com' | shasum -a 256`.
- `public._app_base_url()` returns `https://mcpemails.com`. Without it the Vault switch does nothing.
- The Vercel client project has the production `VITE_SUPABASE_URL`, and `VITE_WEB_APP_URL` is unset or `https://mcpemails.com`. Otherwise the client build shows its "not configured" page.
- Record error rate, p50 and p95 latency per provider, and queue ages for the previous seven days.
- The owner has decided on the privacy and DPA text (see Public text).

## Rollout

1. **Canary by workspace.** `MCP_FRANKFURT_WORKSPACES` already sends the listed workspaces' tool calls to Frankfurt from the current code. Add our own workspaces first, covering Gmail, Outlook, iCloud, Yahoo and plain IMAP. Watch sign-in refusals for at least 24 hours. Some mail hosts judge the calling address, so this is the step that finds a host that refuses Frankfurt. Keep the existing entries. Leave out workspaces that make 25 or more calls in a minute: the canary hop is a function calling a function, Supabase allows 30 of those per chain in 60 seconds, and calls above that get an empty 502 that is logged on the Virginia side only. The full switch has no hop.
2. **Database.** Apply in order, each with `npx supabase db query --linked -f <file>` and then `npx supabase migration repair --status applied <version> --linked`:
   - `20261214123341_eu_staging_dispatch.sql`
   - `20261217183000_prepare_eu_dispatch.sql`

   Each is all or nothing. A second run raises an error and changes nothing; if only the repair was missed, run only the repair.
3. **Routing PR.** Merge, wait for green, then deploy every function from `main`: `attachment-extract` first, then `mcp-server`, `mcp-automations`, `mcp-inbox`, `client-api`, `system-notify`, `synthetic-monitor`, `outlook-token-refresh`. Check that production behaves as before.
4. **Supabase `route`.** `supabase secrets set MCP_EU_ROUTING=route`. Look for `eu_region_misconfigured`; there must be none.
5. **Web and client.** Set both Vercel switches and merge the region PR in the same sitting. Verify:
   - `curl -s -o /dev/null -D - -X POST https://mcpemails.com/api/mcp -H 'content-type: application/json' -d '{}'` shows `x-sb-edge-region: eu-central-1`.
   - The same call with an `x-region: us-east-1` header is refused, not served from Virginia.
   - `outage-watch` now reports a `mail` probe, and it is healthy.
   - Websupport mailboxes: customers were told to open its country filter for the United States and Germany. Tool calls come from Germany and keep working, but reconnecting a mailbox now signs in from Sweden. Watch reconnects on Websupport hosts, and tell anyone refused to add Sweden.
6. **Vault.** `select vault.create_secret('eu-central-1', 'mailbox_execution_region');` Then check that scheduled sends, automations, reminders, briefs, the Outlook token refresh and the inbox watch keep completing.
7. **Drain.** Search the function logs for `eu_region_stray`. Each line names a route still arriving outside Frankfurt: an old client tab, a download link made before step 4 (they live one hour), or a caller using the supabase.co address directly. Wait until a full day passes with none, or with only callers we accept breaking.
8. **Supabase `enforce`.** Force one call per function to `us-east-1` and expect 503. Watch 5xx, queue ages and the `mail` probe for a full day.

Never set `enforce` before step 6. A database job that lands elsewhere would get a 503, and `pg_net` does not retry: scheduled sends and automations would stop quietly.

## Rollback

| Problem | Do this |
|---|---|
| 503s, or Frankfurt is down | `supabase secrets set MCP_EU_ROUTING=route`. Took under 6 seconds on staging. Then unpin the callers as below. |
| Any web or client rollback, for any reason | Set `route` **first**. A build without the switch calls Virginia, and `enforce` would refuse every MCP call. |
| A mail host refuses Frankfurt or Stockholm | Set `route`, turn the web and client switches off with a rebuild, and revert the region PR. |
| Database jobs fail | `delete from vault.secrets where name = 'mailbox_execution_region';` |

Leave both migrations in place; without the Vault row they change nothing. Once customers have been promised EU processing, going back to Virginia is a broken promise: pause the affected work instead, and ask the owner.

## Public text

The DPA, privacy policy, security page, trust page, comparison table, law firm page and the Arabic guide all say live processing happens in US East. They become wrong at step 5. Prepare the new text beforehand as its own PR, approved by the owner, and publish it after step 8 is verified. The text is ready in branch `docs/eu-processing-text`. On merge day set the real date in `DPA_VERSION`, `DPA_EFFECTIVE`, `DPA_EFFECTIVE_DE` and `PRIVACY_LAST_UPDATED`, and rebuild the PDF.

The owner decided on 2026-12-24 to publish without a customer email. Publish on the day `enforce` is verified, with that day as the date.

Do not claim that all data stays in the EU. Outside this change:

- Vercel and Supabase terminate TLS on global networks before a request reaches Frankfurt.
- Vendor and support staff access is not limited to the EU by this change.
- The web client assistant and the internal inbox review call OpenAI.
- Mail providers, AI clients, cloud storage and webhooks run where the customer's choice of them runs.
