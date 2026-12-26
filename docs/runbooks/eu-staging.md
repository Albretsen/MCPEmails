# EU execution on staging

Replaced on 2026-12-26. Staging now runs production's own region setting, described in [eu-processing.md](eu-processing.md), and the staging-only guards below are gone from the code. The last version that had them is the branch `backup/staging-before-sync-20261226`. Kept for the history of the managed staging features.

Use synthetic mailboxes only. The goal is to exercise the existing connector and webmail application with EU application servers. Regional execution does not establish where TLS terminates, where service metadata travels, who can access diagnostics, or where mail and AI providers operate.

## Before rollout

* Verify the staging branch and the separate Vercel projects mcp-emails-web-staging and mcp-emails-client-staging. Both use their own production environment for this branch. Keep the web default and route regions on arn1, with no non-EU failover. The web settings APP_ENV and NEXT_PUBLIC_APP_ENV must both equal staging.
* Compare the public Supabase URLs for both apps with the repository variable SUPABASE_REF_STAGING. The web MCP_EDGE_URL should end in /functions/v1/mcp-server/web?forceFunctionRegion=eu-central-1. The staging web build constructs this destination from the public project URL.
* Verify Supabase APP_ENV is staging, APP_URL is https://staging.mcpemails.com and the project database is in Stockholm. Verify _app_base_url() and _functions_base_url() match the staging web and Edge origins. Do not print Vault secrets. Keep relay overrides unset unless the relay is verified for this environment.
* Check staging-only changes after each sync from main, including default regions, new functions and all outbound calls to Edge Functions. Keep regional routing out of customer settings.

## Session middleware on staging

Vercel deploys Next.js session middleware globally. Even an explicit region for the older middleware filename produced 19 deployed regions. Keep the supported `proxy.ts` name. The first staging check uses the runtime [VERCEL_REGION](https://vercel.com/docs/environment-variables/system-environment-variables) value. Only Stockholm, Paris, Dublin and Frankfurt are allowed under the [current region list](https://vercel.com/docs/regions). Recheck after platform upgrades. Ignore client-supplied routing and location headers.

Since 2026-12-26 the web app refuses nothing by region on staging, as in production: the header `x-staging-proxy-region` says where the session middleware ran and that is all. The rest of this paragraph is how it worked before. When execution was elsewhere or unknown, interactive routes returned 503 before application code read the session or OAuth parameters. This can block staging login outside the EU. Public marketing pages render without the original cookies, headers or query. The public preview health probe and signature-verified Stripe and Resend callbacks proceed only without cookies. Their existing server checks still apply. Internal jobs remain guarded. MCP and legacy TLS skip this middleware entirely. The hosting network can still receive traffic globally, so this is an application control only.

Check `x-staging-proxy-region` on a request to `/dashboard/settings` without credentials. Expect a login redirect from every region. Verify the deployed application functions separately. Expect no non-Stockholm app functions in this output.

```sh
vercel inspect staging.mcpemails.com --format json | jq '
  [.builds[].output[] | select(.lambda and .path != "_middleware" and .lambda.deployedTo != ["arn1"]) | .path]'
```

## Deploy and verify

Push the reviewed changes to staging only. Wait for the staging migration workflow and the CI passed check on the exact SHA. Confirm that both staging domains serve the new deployments and use the staging Supabase project. Run the deployment workflow on the same commit for each function.

```sh
for fn in mcp-server client-api attachment-extract outlook-token-refresh synthetic-monitor system-notify
do
  gh workflow run deploy-edge-function.yml --ref staging -f target=staging -f function="$fn"
done
```

Wait for all six runs. Use the existing private staging seed file and run the read-only check.

```sh
node scripts/verify-staging-eu.mjs
```

Unauthenticated direct GET requests in Frankfurt should return the original method, path or authentication error. The equivalent US probes must all return 503 with eu_region_unavailable. Caller routing overrides on the web endpoint should be rejected before forwarding. Only after checking the web endpoint's project and region does the script list the seed account's inboxes and the synthetic mailbox's folders. It never reads or sends messages.

Check dispatcher coverage on staging using a read-only query. Expect nine pinned functions and no unpinned functions using the Edge URL helper at rollout. Check scheduled job outcomes and recent pg_net responses separately.

```sql
select count(*) filter (where p.prosrc like '%"x-region":"eu-central-1"%') as pinned,
       count(*) filter (where p.prosrc like '%public._functions_base_url()%'
                          and p.prosrc not like '%"x-region":"eu-central-1"%') as missing
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public';
```

## Failure recovery

If any check fails, pause the test and keep the region guard in place. Check deployment SHA, region, project identity and environment markers. Fix or revert the broken application change on staging while preserving the EU policy. Redeploy affected surfaces and repeat verification. Avoid routing around an outage. Reconcile any uncertain work before restarting scheduled sends. Never reuse staging branch configuration for a production promotion without a separate review.

## Managed staging features

Set MCP_EU_MANAGED_FEATURES=1 only on the staging Supabase project. It requires the Frankfurt runtime and matching staging project and origin. Keep the recipient allowlist and restricted diagnostics. Leave the built-in assistant disabled until an approved inference service is configured.

The dashboard connects to customer-selected cloud storage, Slack and webhooks. Push uses browser delivery services. These destinations, network ingress, support, mail providers and AI clients may process data outside the EU. Use synthetic data only. Keep the production mail relay separate.

### Repeat after deploy, restore or sync from main

1. Verify deployment identity, region checks and synthetic inbox access with the script above. Check the upload page, a signed synthetic upload, an authenticated push preferences read and a webhook ping to the staging client-event endpoint. Remove the temporary endpoint after testing.
2. Run the read-only report with an explicit staging target. Never use a linked default project. Inspect the counts only.

```sh
ref=$(gh variable get SUPABASE_REF_STAGING)
test -n "$ref" && test "$ref" != "$(gh variable get SUPABASE_REF_PROD)" &&
  test "$ref" = "$(node --env-file="$HOME/.config/mcpemails-staging/staging.env" -p 'process.env.SUPABASE_PROJECT_REF')" &&
  supabase db query --linked --project-ref "$ref" --file supabase/verify_eu_staging_storage.sql
```

3. Keep all three buckets private and the public read policy absent. Uploaded logos use unguessable public links through the Stockholm route. Check upload expiry and retention separately from cache expiry.
4. Before enabling dispatch on a restore, inspect subscriptions, pending deliveries, watches and leases. Reconcile stale work first. Verify the staging Vault URLs and the three service role grants in 20261217133000_managed_staging_watch.sql. Check the authenticated Frankfurt dispatcher with empty queues, then enable dispatch-inbox-watch via cron.alter_job. Verify its next run and HTTP responses. On rollback pause that timer before removing the managed feature flag. Preserve queue records.
