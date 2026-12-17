# EU mailbox processing release

## Start a fresh chat with this prompt

> Read AGENTS.md and docs/eu-processing-cutover.md. Rehearse only, using a clean worktree, local Docker and staging. Keep production untouched. Report the exact revisions, migration list, CI and deployed versions, staging results, untested paths, rollback targets and a go or hold recommendation. Stop for explicit approval before production access or changes. No publishing marketing, privacy, DPA or UI changes without separate owner review. Leave device push to the mobile developer.

## Rehearsal

Use the repo toolchain, Docker, Supabase CLI, gh and staging-only credentials. Run from a clean attached worktree at the reviewed staging commit. Fetch again before any handoff.

```sh
set -eu
git fetch origin main staging
base=$(git rev-parse origin/main)
rc=$(git rev-parse origin/staging)
test "$(git rev-parse HEAD)" = "$rc"
test -z "$(git status --porcelain)"
git merge-base --is-ancestor "$base" "$rc"
test "$(git merge-tree --write-tree "$base" "$rc")" = "$(git rev-parse "$rc^{tree}")"
git diff --stat "$base" "$rc"
bash scripts/rehearse-eu-db.sh "$base" "$rc"
```

If refs diverge, reconcile on staging first. Review the entire diff, including unrelated pages, client changes, flags, triggers and newly scheduled jobs. Keep applied migrations immutable, including both Air histories and forward reconciliation. A narrower release needs its own staging rehearsal. The script builds the main schema in a disposable local database, applies candidate migrations and runs pgTAP. The dispatch test switches the Vault marker on and back off inside a transaction. This exercises schema compatibility without live data, traffic, restore timing or provider failover.

Confirm green CI passed, staging migration ledger, both Vercel aliases and all changed functions at the reviewed revision. Install the conformance harness dependencies first. Use only designated staging fixtures.

```sh
node scripts/verify-staging-eu.mjs
node scripts/check-calendar-staging.mjs
node scripts/mcp-conformance/run.mjs all
```

Exercise allowed and denied personas, consent cancellation, exact callback replay and changed code rejection, mail review and refusal, calendar/contact grants within pilot scope, sandbox checkout and webhook retries. Use synthetic attachments to verify extraction, signed downloads, authorized cloud copies, byte equality and cleanup. Record skips. Do not infer Google calendar access from Drive consent. Use a disposable local or isolated environment for a full flag rehearsal. Hosted staging always pins the region so it cannot demonstrate production's off mode.

## Hold for approval

Do not merge staging wholesale. A main push promotes web after green CI and the web configuration already changes Node placement to Stockholm (arn1) even with routing flags off. Obtain separate approval for the exact public copy and UI diff or exclude them and retest. Keep external claims on hold through verification. EU execution and storage require separate evidence. Review network ingress, support access, telemetry, backups, AI assistants and customer-selected mail and cloud providers separately.

With permission for production preflight, compare the live ledger and schema with the reviewed plan. Stop on drift. Confirm project identity, database, storage and backup regions, platform failover settings, APP_URL and _app_base_url() matching https://mcpemails.com, production Supabase URLs, existing overrides and Vault marker. Check old clients, service workers, direct callers and unexpired links for unpinned calls. Record baseline errors, latency, queue ages, job retries, previous deployments, protected settings snapshots and recovery point. Verify a rollback operator can restore them. Never copy credentials into chat.

## Only after an explicit production go for the frozen release

1. Recheck refs and approval. Pause conflicting deploys. Confirm migrations are compatible with old code and that trigger or cron activation is safe. In a verified production-linked checkout apply each missing reviewed migration in order with `npx supabase db query --linked -f <file>`. Verify its postconditions before `npx supabase migration repair --status applied <version> --linked`. Never use db push. Stop on any error or partial application.
2. Promote the reviewed tree via main with production routing settings initially absent. Verify green CI, exact tree and web/client aliases. Never run vercel --prod in a worktree. Check main still points at that green commit before each `gh workflow run deploy-edge-function.yml --ref main -f target=production -f function=<fn>`. Verify each run for mcp-server, client-api, attachment-extract, system-notify, synthetic-monitor and outlook-token-refresh. Check the full diff for any additional functions.
3. In **Supabase only** set MCP_EU_ROUTING=route. Verify newly generated attachment links and extractor requests target Frankfurt. This phase still accepts legacy traffic. In **Vercel web** set MCP_EU_ROUTING=1 and in **Vercel client** set VITE_MCP_EU_ROUTING=1. Rebuild both reviewed versions. Legacy MCP_EDGE_URL and VITE_API_BASE overrides are bypassed. Never copy staging isolation settings or the web flag value into Edge.
4. Create or update the single Vault entry mailbox_execution_region to eu-central-1. Verify all nine dispatchers including token refresh and notifications, then check actual safe job outcomes. Check normal MCP, direct HTTP, sockets, proxy, downloads and refreshed client builds. Wait for old links to expire or replace them and migrate old callers. Stop on unexpected failures.
5. Set Supabase MCP_EU_ROUTING=enforce. Confirm normal canaries succeed and controlled empty requests forced outside the EU fail closed with 503 on all six functions. Verify blocked proxy region overrides, runtime region evidence and matched web routes. Regional steering alone cannot prove execution. Watch 5xx and 503 rates, p95, OAuth failures, queue age, duplicate sends, extraction failures and payment/webhook retries through a job cycle. Record versions, time and a dated OWED follow-up with owner and readout time.

## Rollback

Stop progression on region mismatch, failed canaries, duplicate side effects or rising errors. If EU processing is required, keep enforcement, pause affected work and restore a verified EU version. Never silently resume non-EU handling. Before any commitment, with approval to revert geography, return enforcement to route first, restore the previous Vault marker (remove only a newly created marker), then prior client and web settings and builds, then previous Edge settings and deployments. Verify aliases, canaries and queues after each step. Preserve additive schema and migration history. Use a reviewed forward fix for schema issues. Reconcile job and webhook IDs before replaying anything. Record the outcome and keep claims paused.
