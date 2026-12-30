# MCPEmails

Instructions for every coding agent working in this repository. Nested files add rules when you work in their folder: `apps/web/CLAUDE.md` and `supabase/functions/mcp-server/CLAUDE.md`.

This repo is public. Never commit customer email addresses, customer or company names, revenue figures or credentials, and never paste them into PR text.

@~/.claude/mcpemails-private.md

## Layout

- `apps/web`: Next.js 16 site, dashboard and API routes (mcpemails.com), deployed by Vercel.
- `apps/client`: Vite + React web mail client (app.mcpemails.com).
- `apps/mcp-app`: the in-chat draft card. Its build is generated into `supabase/functions/mcp-server/ui/review-card.html.ts`.
- `supabase/functions`: Deno edge functions. `mcp-server` is the product; also `mcp-inbox`, `client-api`, `system-notify`, `synthetic-monitor`, `outlook-token-refresh`. `mcp-inbox` and `client-api` bundle `mcp-server`'s code, so a fix there reaches them only when they are deployed too.
- `inbox.mcpemails.com`: the OAuth-only MCP endpoint for the Claude Directory, on the same Vercel project. Its site is `apps/web/src/lib/inbox-host` (routes in `router.ts`), its server is `mcp-server` with the flag in `inbox-surface.ts` set. No page, tool text or link there may lead to a mailbox password, and nothing there may reach a mailbox that has one.
- `supabase/migrations`, `supabase/tests`: schema, RLS and pgTAP tests.
- `self-host/`: Docker self-host stack. `self-host/db/00-schema.sql` must keep up with what mcp-server queries (a test enforces it). `self-host/admin/` is its optional web admin: it imports `mcp-server/storage-crypto.ts` and the wordmark from `apps/web/public`, so its image builds from the repo root.
- `packages/mcpemails`: the npm package. `tools/video-studio`: video pipeline (read its `AGENTS.md`).

## Shipping

IMPORTANT: a push to `main` is a production deploy of the web app. Vercel promotes only after the `CI passed` check in `.github/workflows/ci.yml` is green, and there are no preview deploys. When you add a CI job, add it to that job's `needs:` list, and never rename `CI passed`.

- Other sessions work in this repo at the same time. Never switch branches or `git checkout -b` in the main checkout; work in a git worktree. Stage explicit paths only, and never commit or deploy files you did not change.
- CI batches pushes on each of `main` and `staging`. The active run finishes and only the latest queued push runs next. If your pending run was superseded, follow the newer run and verify it includes your changes. Deploy only the exact commit with a green `CI passed` check. Don't rerun superseded commits to clear the queue.
- Before redoing work, check git and open PRs: another session may already have done it.
- `gh auth switch --user Albretsen` is always available. When a `gh` command (merging, auto-merge, workflow dispatch) is refused for permissions, switch to that account and retry rather than stopping.
- Decide whether something shipped by grepping the content of `origin/main`, never by commit ancestry.
- "Done" means merged, deployed to every surface the change touches (web, edge functions, migrations), and checked in production. Say which surfaces you deployed.
- Every production ship names the stats to watch and adds a dated `OWED:` read-out line.
- Never run `vercel --prod` from a worktree: the CLI walks up to the main checkout's `.vercel` link and uploads that tree, including other sessions' uncommitted files. Pushing to `main` is the web deploy.
- Edge functions: apply migrations first, then deploy the function. Use the `deploy-edge-function.yml` workflow from `main` with `-f target=production` (its default target is staging), or `npx supabase functions deploy <fn> --project-ref swvaxorwumispmjaaszb --no-verify-jwt --use-api`. If that returns 413 "exceeds the maximum deployment size (5 MB)" (client-api does since 2026-10-24), drop `--use-api` so the CLI bundles with Docker; the workflow does this on its own. `node scripts/edge-function-size.mjs <fn>` shows how close a function is. Never use the Supabase MCP deploy tool, and never omit `--no-verify-jwt`.
- `mcp-automations` runs the automations with mcp-server's code. The workflow deploys it together with `mcp-server`; from the CLI, deploy both.
- `functions deploy` uploads the working tree, not a commit. Deploy from a clean worktree at the pushed SHA, after checking `git rev-list --left-right --count HEAD...origin/main` is `0 0`.
- PR screenshots go in the separate repo `Albretsen/mcpemails-pr-assets` (one folder per ticket, e.g. `mcpe-14/`), linked as `https://raw.githubusercontent.com/Albretsen/mcpemails-pr-assets/main/<folder>/<file>`. Never push a screenshot or assets branch to this repo: Vercel builds every branch and emails a failure for each push.
- After a web deploy, verify a route with `curl -sI <url> | grep -i x-matched-path`, not the status code: an unmatched route can still answer 200.
- After any change in `apps/mcp-app/src`, or in `supabase/functions/mcp-server/html-text-merge.ts` or `quoted-reply.ts` (the card imports both), run `cd apps/mcp-app && npm run build` and commit the regenerated `review-card.html.ts`, or CI fails.

## Staging

A full copy of the stack for end-to-end checks: `staging.mcpemails.com` (web) and `app-staging.mcpemails.com` (client) on the Vercel projects `mcp-emails-web-staging` and `mcp-emails-client-staging`, a separate Supabase project and a Stripe sandbox. Both Vercel projects build the long-lived `staging` branch as their production branch.

- A change that needs an end-to-end check (billing, auth, OAuth, mail, cron, the web client) goes to `staging` first, then to `main`. Everything else goes straight to `main` as before.
- `sync-staging.yml` brings `staging` up to `main` every Monday: a fast-forward when staging has nothing main lacks, otherwise a merge of main into staging (never a reset, so migrations already applied to the staging database keep their files). A merge conflict fails the run and pushes nothing; resolve it with a "Merge main into staging" PR into staging.
- Name the staging Supabase project only through `vars.SUPABASE_REF_STAGING`; never hardcode its ref.
- Migrations reach staging through `migrate-staging.yml` (push to `staging`), the only place `db push` is allowed. It refuses the prod ref. Production keeps the manual apply under Database.
- Edge functions: `gh workflow run deploy-edge-function.yml --ref staging -f function=<fn>` (staging is the default target). If it fails 403, the repo token lacks staging access: deploy with the CLI from a clean worktree at `origin/staging`, passing the staging ref.
- Never put a production key, secret or webhook in staging. Staging secrets live in `~/.config/mcpemails-staging/staging.env`, outside the repo.
- Seed test users with `node scripts/seed-staging.mjs` (dry run, then `--apply`). Personas are `staging-a+<tier>@mcpemails.com` on the Migadu test mailbox, and the seed connects `staging-a@` and `staging-b@` as IMAP inboxes. The staging allowlists compare whole addresses, so a new persona must be added to each of them by its exact address. Set up the Stripe sandbox catalog and webhook with `node scripts/stripe-staging-setup.mjs`. Both read `staging.env`, never `apps/web/.env.local`.

## Sessions and hand-off

IMPORTANT: use the built-in Claude browser (`mcp__Claude_Browser__*`) before asking Asgeir. When it hits a sign-in wall or can't get something done, try Claude in Chrome (`mcp__claude-in-chrome__*`), where most of his sign-ins live (Stripe, Folio, Fiken). If an answer can be read in a browser (a count, a setting, a console value, what a page shows), get it yourself, read-only, and never ask him for it. Ask Asgeir only for real decisions, and for actions the safety rules reserve for him (passwords, payments, signing in).

IMPORTANT: NEVER ask Asgeir for information that a Google search can find (a company, a product, a person's public work, docs, a competitor's listing). Search the web and open the pages in the built-in browser yourself.

- Keep the Browser pane shown while you test. When it is hidden its pages run as background tabs, and a page can stall half-loaded: the dashboard with `?setup=1` once sat on its loading skeleton until the pane was opened.

Asgeir runs many sessions at once.

- A session that starts more than 2 child sessions creates a sidebar group named after itself and moves its children into it.
- WIP cap: at most 3 PR-producing sessions in flight, plus up to 2 read-only ones. Before starting another, count the open ones; if at the cap, propose instead of starting.
- A large research fan-out ends in a ranked list for Asgeir to pick from. It does not auto-start the follow-up sessions.
- Customer support (a pasted ticket, a `Ref: MCPE-` block, a customer email): use the `/ticket` skill.

## Commands

npm only, one root `package-lock.json`, Node 24 from `.nvmrc`. Run `npm ci` at the root of a new worktree (a symlinked `node_modules` breaks Turbopack). If npm rewrites thousands of lockfile lines in an unrelated change, revert the lockfile.

- Web: `cd apps/web && npx tsc --noEmit`, `npm run lint` (zero warnings), `npm test`, `npm run build`. Targeted suites are the `test:<area>` scripts in `apps/web/package.json`.
- `npm test` in `apps/web` runs every suite and ends with an `N/N suites passed` line. Read that line and the exit code, not the scrollback.
- Build with `npm run build`, never bare `npx next build`, which can pick up a different Next version in a worktree.
- Draft card: `cd apps/mcp-app && npm run typecheck && npm test`.
- Web client: `cd apps/client && npm run typecheck && npm test && npm run build`.
- Edge functions: `deno check --node-modules-dir=none supabase/functions/<fn>/index.ts` and `HOST_GUARD_SKIP_NETWORK_TESTS=1 deno test --node-modules-dir=none --allow-read --allow-env --allow-run=git supabase/functions/<fn>/`. Run the `deno check` after touching `mcp-server/index.ts`: a syntax error there otherwise only shows up as a failed deploy.
- Database: `supabase db start && supabase test db` applies every migration and runs the RLS tests.

## Database

- Never run `supabase db push`. Apply one migration with `npx supabase db query --linked -f <file>`, then `npx supabase migration repair --status applied <version> --linked`.
- Always pass `--linked` to `db query`. Without it the query hits a local database and returns plausible but wrong rows.
- `apps/web/.env.local` points at the production project: local dev reads and writes live rows.
- PostgREST cuts any select off at 1000 rows without an error. Aggregate in SQL, or page with `.range()` and a total order. Call `rpc` as `supabase.rpc.bind(supabase)` when passing it around.
- RPCs gated on `auth.uid()` or `my_workspace_ids()` return zero rows under the service-role client. Never treat that empty result as a real answer (for example by falling back to `'free'`).
- Count signups with `public.signup_scoreboard()`, never `count(users)`.
- `apps/web/src/types/database.types.ts` is generated: run `npm run gen:types`, never hand-edit it, never cast around it with `as any`.
- Prefer the Supabase and Stripe CLIs and REST APIs over their MCP connectors, which fail often.

## Public copy and claims

- Never claim SOC 2, even as "in progress". Data is stored in one region, Stockholm.
- Customer-facing copy never mentions action caps, never says "30 days" (the refund window is 14 days), and never shows raw plan slugs (use `planDisplayName`).
- **Any Mailbox** is the name of the MCPEmails app in ChatGPT's plugin directory (see README). A customer who writes "Any Mailbox" means MCPEmails: answer as MCPEmails and never tell them they have the wrong product.
- The product is "MCPEmails", one word, camel case, in anything a customer or an AI engine reads (page titles, JSON-LD, copy, emails, tool descriptions). Lowercase `mcpemails` appears only in the domain, the npm package and ids. "MCP Emails" survives only in the JSON-LD `alternateName` list.
- No em dashes. Avoid common signs of AI writing (filler, "the honest answer is", stacked adjectives).
- Copy must match the code. Do not hardcode a tool count, and never claim JMAP. On mcpemails.com Fastmail connects with Sign in with Fastmail or an app password (IMAP and SMTP either way); on `inbox.mcpemails.com` only with Sign in with Fastmail.
- The pre-commit hook in `.githooks/` blocks customer addresses under `docs/` and untracked working briefs. A fresh clone must run `git config core.hooksPath .githooks`.

## Changelog

When a PR ships something a customer would notice, add an entry to `apps/web/src/lib/changelog/entries.mjs` in the same PR. Read that file's header comment first; it is the full rulebook.

- One or two sentences on what changed for the customer. If the change is a fix, describe what was broken before. Date it the day it lands on `main`.
- Positive or neutral wording only. Describe what works now. Do not describe something that was removed, withheld or made worse.
- Never add an entry about pricing, plans, usage limits or billing, even when a price or limit moved.
- Leave out internal work: CI, tooling, admin and kiosk pages, analytics, internal email settings, refactors, dependency bumps, and perf work a customer cannot feel.
- Leave out anything still behind an internal rollout flag (for example the draft editor card) until it is on for customers.
- Style: straight apostrophes, no em dashes, no angle brackets (`<` breaks next-intl in production).
- Keep the `getEntries`, `getEntriesByMonth` and `getLatestDate` exports; the page imports them.
