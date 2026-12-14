# EU execution on staging

Use synthetic mailboxes only. The goal is to exercise the existing connector and webmail application with EU application servers. Regional execution does not establish where TLS terminates, where service metadata travels, who can access diagnostics, or where mail and AI providers operate.

## Before rollout

* Verify the staging branch and the separate Vercel projects mcp-emails-web-staging and mcp-emails-client-staging. Both use their own production environment for this branch. Keep the web default and route regions on arn1, with no non-EU failover. The web settings APP_ENV and NEXT_PUBLIC_APP_ENV must both equal staging.
* Compare the public Supabase URLs for both apps with the repository variable SUPABASE_REF_STAGING. The web MCP_EDGE_URL should end in /functions/v1/mcp-server/web?forceFunctionRegion=eu-central-1. The staging web build constructs this destination from the public project URL.
* Verify Supabase APP_ENV is staging, APP_URL is https://staging.mcpemails.com and the project database is in Stockholm. Verify _app_base_url() and _functions_base_url() match the staging web and Edge origins. Do not print Vault secrets. Keep relay overrides unset unless the relay is verified for this environment.
* Check staging-only changes after each sync from main, including default regions, new functions and all outbound calls to Edge Functions. Keep regional routing out of customer settings.

## Session middleware on staging

Vercel deploys Next.js session middleware globally. Even an explicit region for the older middleware filename produced 19 deployed regions. Keep the supported `proxy.ts` name. The first staging check uses the runtime [VERCEL_REGION](https://vercel.com/docs/environment-variables/system-environment-variables) value. Only Stockholm, Paris, Dublin and Frankfurt are allowed under the [current region list](https://vercel.com/docs/regions). Recheck after platform upgrades. Ignore client-supplied routing and location headers.

When execution is elsewhere or unknown, interactive routes return 503 before application code reads the session or OAuth parameters. This can block staging login outside the EU. Public marketing pages render without the original cookies, headers or query. The public preview health probe and signature-verified Stripe and Resend callbacks proceed only without cookies. Their existing server checks still apply. Internal jobs remain guarded. MCP and legacy TLS skip this middleware entirely. The hosting network can still receive traffic globally, so this is an application control only.

Check `x-staging-proxy-region` on a request to `/dashboard/settings` without credentials. Expect a login redirect from an allowed region and a non-cacheable 503 otherwise. Verify the deployed application functions separately. Expect no non-Stockholm app functions in this output.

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

## Restricted hosted staging features

Keep both the dashboard and the MCP tool surface consistent. This environment disables upload links, temporary attachment downloads that use Storage, cloud export, external signature images, Slack approvals, push delivery and webhook delivery. Check the deployed feature gates before relying on a tool list. Mailbox-derived notices must not put message fields, attachment names or signed review links into transactional email. Account authentication and billing remain separate services. Use only the seeded personas. Do not enable external monitoring, mail relays or notification targets to make a test pass.

The staging project still uses global platform ingress and managed keys. Other services can process account metadata, and the user's provider and AI client have their own data flows. No deletion of old temporary objects is implied. The production Hetzner relay also serves other production systems and must stay out of staging. A directly terminated German TLS fixture requires a separately verified machine and DNS. Do not publish an EU-only claim on this evidence.

### Repeat after deploy, restore or sync from main

1. Check both environment markers, the active branch SHA, database region, deployed routes and proxy guard before issuing test credentials. Invoke the read-only script above. It also checks that the tool catalog omits external export and upload inputs and that push dispatch and test paths refuse requests. Check that /upload displays the staging-disabled notice. Use a seed login and empty JSON bodies to confirm signature image POST, Slack approval PUT and webhook POST all return 403. Cloud storage sign-in must return 403 before redirecting to a provider.
2. Run the read-only report with an explicit staging target. Never use a linked default project. Inspect the counts only.

```sh
ref=$(gh variable get SUPABASE_REF_STAGING)
test -n "$ref" && test "$ref" != "$(gh variable get SUPABASE_REF_PROD)" &&
  test "$ref" = "$(node --env-file="$HOME/.config/mcpemails-staging/staging.env" -p 'process.env.SUPABASE_PROJECT_REF')" &&
  supabase db query --linked --project-ref "$ref" --file supabase/verify_eu_staging_storage.sql
```

3. All three buckets must be private, the public signature read policy absent, dispatch-inbox-watch paused and service_role unable to execute lease_inbox_watches, webhook_enqueue_event and lease_webhook_deliveries. Investigate any active leases or live upload slots. Recheck at least two hours after the last write. Verify signed URL and CDN expiry independently. Retained objects can include records whose owners are unconfirmed. Do not inspect contents or delete objects as part of this check.
4. A restored database may replay migrations **before** the staging Vault marker exists. A later migration can regrant execute or recreate a timer. An apparently healthy migration history alone proves neither restriction. Keep consumers stopped until the marker and project are correct. Reapply the staging-only policy block via a reviewed forward migration through the staging workflow if the checks fail. Never edit applied history or enable a watcher to test this. Recheck all six deployed runtime guards, any new endpoint and every dispatcher after each sync.

### Re-enabling features

Keep disabled by default. Require a reviewed EU data path, documented recipient scope, cache and retention evidence, synthetic acceptance tests and authorization before changing a restriction. For webhook and push delivery, inventory pending jobs and leases first. Resolve stale deliveries under explicit instructions so old events cannot replay. Deploy the reviewed consumer with the watcher still paused, grant only necessary function permissions in a new staging-scoped migration, test using a synthetic sink, then enable the timer last. On failure pause the timer, revoke the three grants, keep queues intact and rerun the report. Do not restore public Storage access as a rollback.
