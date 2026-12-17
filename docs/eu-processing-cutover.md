# EU mailbox processing release

## Start a fresh chat with this prompt

> Read AGENTS.md and docs/eu-processing-cutover.md. EU routing only. Never promote the staging branch or its migration backlog. Rehearse only, using a clean worktree, local Docker and staging. Keep production untouched. Report the exact revisions, migration list, CI and deployed versions, staging results, untested paths, rollback targets and a go or hold recommendation. Stop for explicit approval before production access or changes. No publishing marketing, privacy, DPA or UI changes without separate owner review. Leave device push to the mobile developer.

## Scope gate · hold by default

The shared staging branch is a test environment. **Never merge, fast-forward or copy it into main for this release.** The December 17 baseline (main 49d526eb2, staging 25011e0da) includes 939 changed files and 17 migrations. It fails this gate. Passing staging tests cannot clear the gate.

1. Freeze current main. Build a separate candidate from that commit in a clean worktree. Port only reviewed EU routing, fail-closed enforcement, necessary dispatch SQL, region configuration and tests. Inspect individual hunks, including shared files. Even 787ed5622 mixes OAuth and EU work. Never cherry-pick it whole.
2. Exclude cloud OAuth fixes, calendar and contacts, billing, mobile delivery and pairing, Air, marketing, privacy, DPA, UI and every unrelated job, secret, flag, workflow and schema change. Separate owner approval of copy does not expand this release. Block on dependencies instead of importing other features. Inspect generated bundles and deploy hooks too.
3. Record the base and candidate commit IDs, tree ID, full binary patch digest, reviewed files and hunks, exact ordered migration names and checksums, function and app targets and configuration changes in an independent review record. No wildcard approvals. Verify every SQL statement against the main schema. The dispatch patch expects earlier staging definitions. Never apply it alone without proving prerequisites. Preserve applied histories and plan a compatible forward reconciliation for shared staging.
4. Rehearse the exact isolated candidate on a disposable main-based database and a separate staging target that matches the candidate, including its migration ledger. Do not reset shared staging, overwrite another team's deployment or use production data. If an isolated target is unavailable, report a hold. Shared staging tests below remain supporting evidence only.
5. Stop for explicit owner approval of the frozen EU-only record. No approval carries over after drift. Repeat the following gate in a clean checkout before every promotion step. Supply the approved values from the independent record, never derive approval from the checkout being tested.

```sh
set -eu
git fetch origin main staging
test -z "$(git status --porcelain)"
test "$(git rev-parse HEAD)" = "${APPROVED_RC:?}"
test "$(git rev-parse HEAD^{tree})" = "${APPROVED_TREE:?}"
test "$(git rev-parse HEAD)" != "$(git rev-parse origin/staging)"
test "$(git rev-parse HEAD^{tree})" != "$(git rev-parse origin/staging^{tree})"
test -z "$(git rev-list --merges "${APPROVED_BASE:?}..HEAD")"
git merge-base --is-ancestor "${APPROVED_BASE:?}" HEAD
test "$(git rev-parse origin/main)" = "${EXPECTED_MAIN:?}"
test "$EXPECTED_MAIN" = "$APPROVED_BASE" || test "$EXPECTED_MAIN" = "$APPROVED_RC"
patch_file=$(mktemp)
trap 'rm -f "$patch_file"' EXIT
git diff --binary --full-index --no-ext-diff --no-textconv "$APPROVED_BASE" HEAD > "$patch_file"
test -s "$patch_file"
test "$(shasum -a 256 "$patch_file" | cut -d ' ' -f1)" = "${APPROVED_PATCH_SHA256:?}"
```

EXPECTED_MAIN is the approved base before promotion and the exact approved candidate afterwards. Require linear promotion of only the approved commits. Stop on a different merge result, unexpected migration, extra target or unapproved side effect. Rehearse with `bash scripts/rehearse-eu-db.sh "$APPROVED_BASE" "$APPROVED_RC"` in the candidate containing the reviewed rehearsal script.

## Shared staging regression only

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

If refs diverge, stop and reassess the baseline. Review the entire diff, including unrelated pages, client changes, flags, triggers and newly scheduled jobs. Keep applied migrations immutable, including both Air histories and forward reconciliation. Never use this full migration listing as a production execution plan. The script builds the main schema in a disposable local database, applies candidate migrations and runs pgTAP. The dispatch test switches the Vault marker on and back off inside a transaction. This exercises schema compatibility without live data, traffic, restore timing or provider failover.

Confirm green CI passed, staging migration ledger, both Vercel aliases and all changed functions at the reviewed revision. Install the conformance harness dependencies first. Use only designated staging fixtures.

```sh
node scripts/verify-staging-eu.mjs
node scripts/check-calendar-staging.mjs
node scripts/mcp-conformance/run.mjs all
```

Exercise allowed and denied personas, consent cancellation, exact callback replay and changed code rejection, mail review and refusal, calendar/contact grants within pilot scope, sandbox checkout and webhook retries. Use synthetic attachments to verify extraction, signed downloads, authorized cloud copies, byte equality and cleanup. Record skips. Do not infer Google calendar access from Drive consent. Use a disposable local or isolated environment for a full flag rehearsal. Hosted staging always pins the region so it cannot demonstrate production's off mode.

## Hold for approval

Do not merge staging wholesale. A main push promotes web after green CI and the web configuration already changes Node placement to Stockholm (arn1) even with routing flags off. Exclude all public copy and UI changes and retest. Keep external claims on hold through verification. EU execution and storage require separate evidence. Review network ingress, support access, telemetry, backups, AI assistants and customer-selected mail and cloud providers separately.

With permission for production preflight, compare the live ledger and schema with the reviewed plan. Stop on drift. Confirm project identity, database, storage and backup regions, platform failover settings, APP_URL and _app_base_url() matching https://mcpemails.com, production Supabase URLs, existing overrides and Vault marker. Check old clients, service workers, direct callers and unexpired links for unpinned calls. Record baseline errors, latency, queue ages, job retries, previous deployments, protected settings snapshots and recovery point. Verify a rollback operator can restore them. Never copy credentials into chat.

## Only after an explicit production go for the frozen release

1. Run the scope gate above in a fresh shell and require exit code zero. Compare the independent record with live targets, config and migration checksums. Recheck refs and approval. Pause conflicting deploys. Confirm migrations are compatible with old code and that trigger or cron activation is safe. In a verified production-linked checkout apply only missing migrations on the frozen EU allowlist in order with `npx supabase db query --linked -f <file>`. Verify its postconditions before `npx supabase migration repair --status applied <version> --linked`. Never use db push. Stop on any error or partial application.
2. Promote the reviewed tree via main with production routing settings initially absent. Verify green CI, exact tree and web/client aliases. Never run vercel --prod in a worktree. Check main still points at that green commit before each `gh workflow run deploy-edge-function.yml --ref main -f target=production -f function=<fn>`. Verify each run for mcp-server, client-api, attachment-extract, system-notify, synthetic-monitor and outlook-token-refresh. Stop on any additional function. Deploy only targets on the frozen allowlist.
3. In **Supabase only** set MCP_EU_ROUTING=route. Verify newly generated attachment links and extractor requests target Frankfurt. This phase still accepts legacy traffic. In **Vercel web** set MCP_EU_ROUTING=1 and in **Vercel client** set VITE_MCP_EU_ROUTING=1. Rebuild both reviewed versions. Legacy MCP_EDGE_URL and VITE_API_BASE overrides are bypassed. Never copy staging isolation settings or the web flag value into Edge.
4. Create or update the single Vault entry mailbox_execution_region to eu-central-1. Verify all nine dispatchers including token refresh and notifications, then check actual safe job outcomes. Check normal MCP, direct HTTP, sockets, proxy, downloads and refreshed client builds. Wait for old links to expire or replace them and migrate old callers. Stop on unexpected failures.
5. Set Supabase MCP_EU_ROUTING=enforce. Confirm normal canaries succeed and controlled empty requests forced outside the EU fail closed with 503 on all six functions. Verify blocked proxy region overrides, runtime region evidence and matched web routes. Regional steering alone cannot prove execution. Watch 5xx and 503 rates, p95, OAuth failures, queue age, duplicate sends, extraction failures and payment/webhook retries through a job cycle. Record versions, time and a dated OWED follow-up with owner and readout time.

## Rollback

Stop progression on region mismatch, failed canaries, duplicate side effects or rising errors. If EU processing is required, keep enforcement, pause affected work and restore a verified EU version. Never silently resume non-EU handling. Before any commitment, with approval to revert geography, return enforcement to route first, restore the previous Vault marker (remove only a newly created marker), then prior client and web settings and builds, then previous Edge settings and deployments. Verify aliases, canaries and queues after each step. Preserve additive schema and migration history. Use a reviewed forward fix for schema issues. Reconcile job and webhook IDs before replaying anything. Record the outcome and keep claims paused.

## Publication after verified cutover

Treat publication as a separate, owner-approved step of the EU rollout. A routing release must contain no public changes. Prepare the copy and previews alongside the technical rehearsal. Keep them unpublished until the owner has reviewed the final diff and production evidence matches the claims.

### Homepage design for review

Use the selected first option above the headline, with a decorative EU flag and **EU mailbox processing**. No arrow. Keep the existing headline, CTA and layout experiment unchanged. In the original hero (HeroTextBlock in apps/web/components/marketing/Sections.jsx) use a pale blue pill with a fine blue border. In the Air hero (apps/web/app/lab/air/index.tsx) use a translucent white pill, fine white border and navy type. Match the reviewed desktop and mobile previews. Check contrast, keyboard navigation, wrapping and overflow at 320px. If linked, use a locale-aware link to the exact processing disclosure with visible focus.

US conversion impact is unknown. No geographic suppression or experiment is approved by this guide. Decide US treatment with the owner before publication. If separately approved, compare the EU badge with a privacy-led variant within US traffic, independent of the original versus Air assignment. Use connected mailbox conversion per eligible visitor as the primary outcome. Keep processing disclosures consistent worldwide.

### Copy to reconcile before publication

- Proposed disclosure for the homepage and security page — “MCPEmails runs mailbox operations in the EU. Your email provider, AI assistant and connected services may process data elsewhere. Network gateways and support may also handle data outside the EU.”
- Privacy review — identify which records are stored in the EU, state where credentials, backups and temporary attachments are held, and distinguish message processing from delivery to selected services. Include any operational exceptions. Verify the wording in apps/web/messages/en/privacy.json, security content and supported translations.
- DPA review — replace the existing US live-processing statement in apps/web/app/[locale]/dpa/content.mjs only when accurate. Draft for review — “For the hosted service, MCPEmails performs mailbox operations on compute located in the European Union. The subprocessor and transfer provisions continue to apply to network ingress, support and other documented exceptions.” Preserve contracting entities, transfer safeguards and customer instructions. Reconcile the subprocessor table, effective dates and versioned PDF. Retain historical documents. Review contractual notice requirements before setting the effective date.

Before approval, verify all covered mailbox paths including scheduled jobs, attachments and any newer dispatchers actually in the candidate. Record region and failover evidence separately for execution and storage. Check public HTML, translated pages and PDF for contradictory US wording or blanket EU-only promises. If verification fails, keep the badge off and escalate any disclosure mismatch. After approval, publish only the reviewed content in a distinct release and verify both homepage variants, security, privacy and the PDF. On rollback, pause the badge and coordinate disclosures with the owner. Never silently weaken a contractual commitment.
