# Directory listing kit

The one source every external listing is synced from. Each fact below was read from code on 2026-10-19 (sources at the end); tools, providers, prices and client pages were read again on 2026-12-26. If code changes, change this file first, then the listings.

## Name

- Default: **MCPEmails** (one word, camel case; owner decision 2026-10-20)
- Where a title may not contain "MCP" or "Server" (Docker MCP catalog, Claude Directory slug): **Emails**
- Registry id: `com.mcpemails/emails`. npm package: `mcpemails`.
- Transport: **remote, Streamable HTTP** at `https://mcpemails.com/api/mcp` (OAuth 2.0 + PKCE, or a `mcpe_` API key as a bearer token). Optional: the `mcpemails` npm package, a **stdio bridge** to that same endpoint for clients that can only spawn a local command. Any listing that says "stdio" only is wrong. Never use the connect URL as a website link: a browser GET is a 405.

## One-liner (99 chars, fits the MCP registry's 100 cap)

> Never-stored live email: read, send and triage Gmail, Outlook / Microsoft 365, or any IMAP mailbox.

This is the `server.json` description verbatim. Keep them identical.

Published to the registry as 1.0.9 on 2026-12-26 (`isLatest: true`, title "MCPEmails", npm package 1.1.0), so the registry carries this one-liner. The next change needs a new `version` in `server.json` (see the registry note in project memory for auth).

## Short description (297 chars)

> Hosted email for AI agents. Connect Gmail, Outlook / Microsoft 365 or any IMAP mailbox to Claude, ChatGPT, Cursor and other MCP clients, then read, search, send, organize, draft, schedule and auto-triage mail. Email is fetched live and never stored. Free for 1 inbox and 150 email actions a month.

## Long description

> MCPEmails is a hosted MCP server that gives your AI agent your real inbox. Connect Gmail, Outlook / Microsoft 365, Fastmail, iCloud, Yahoo, Zoho or any IMAP/SMTP mailbox once, add https://mcpemails.com/api/mcp to Claude, ChatGPT, Cursor, VS Code or any MCP client, and your agent can read, search, send, reply, forward, organize, draft, schedule and auto-triage email.
>
> The mail your agent reads is fetched live from your provider on every call and not kept. You choose per inbox whether a send waits for your approval, needs a yes in the chat, or goes out automatically. Outbound mail is sent by your own provider from your real address. If a provider refuses connections from cloud addresses, the connection goes through our own relay instead, a plain tunnel; TLS still runs end to end to your provider, so the relay never sees your mail or password. Credentials are encrypted at rest. Permissions are scoped per API key and per inbox, so a key can be read-only, or allowed to send but never delete. Clients that support MCP Apps get in-chat cards to review a held send, preview a bulk move or delete before it runs, and edit a draft.
>
> 29 tools, 7 workflow prompts (morning triage, follow-up radar, reply drafts, safe cleanup and more). OAuth sign-in for Claude, ChatGPT and Cursor; a scoped API key for everything else.
>
> Pricing: Free connects 1 inbox with 150 email actions a month (the first 3 days are not counted). Personal $9/month for 3 inboxes, Pro $19/month for up to 10 inboxes, Business $39/month includes 10 inboxes ($3/month for each extra) and adds unlimited members with roles. Paid plans have no monthly action cap (fair use).
>
> LIMITS: Gmail connects with a Google app password over IMAP. Gmail has labels, not folders: a copy adds a label to the same message rather than a duplicate, and delete moves to Trash; a permanent delete follows Gmail's IMAP settings (by default it removes only the label, and an expunge from Trash erases the message). Labels are Gmail-only; Outlook uses folders. Outlook search cannot combine text with the unread, attachment, flagged or date filters. Work or school Microsoft 365 accounts can need an IT admin to approve the app once; personal Outlook.com, Hotmail, Live and MSN accounts do not. A Microsoft account with no Exchange Online mailbox cannot connect. Plain IMAP servers cannot search by "has attachment".

Wording rule: never write "no relay", "nothing in between" or "never our mail relay". Since PR #109 (2026-10-15) IMAP and SMTP connections to a provider that refuses cloud addresses go through our tunnel (`supabase/functions/mcp-server/smtp-client.ts:283-297`, `smtp-relay.ts:26-30`). What stays true: the provider sends the mail, from the user's address, and on the tunnel TLS is end to end. The exception is the short host list in `supabase/functions/mcp-server/legacy-tls-bridge.ts` (IONOS hosted Exchange, `imap.139.com`): there our own web app makes the TLS connection to the provider. Fix any listing that claims otherwise.

## Tools (29 model-visible)

`inbox_list`, `email_read`, `email_save_to_cloud`, `email_organize`, `email_search_and_move`, `email_delete`, `email_compose`, `folder_list`, `folder`, `draft_list`, `draft`, `schedule_list`, `schedule`, `inbox_memory`, `inbox_review_start`, `inbox_review_finish`, `inbox_review_discard`, `inbox_shortcut_save`, `inbox_shortcut_remove`, `inbox_shortcut_use`, `reminder_list`, `reminder`, `signature_get`, `signature_set`, `automation_read`, `automation`, `contact_search`, `draft_read`, `draft_editor_hide`

A full-scope key's `tools/list` has 37 entries. The other 8 are app-only card plumbing and must not be listed as tools: `approval_review`, `approval_decide`, `approval_update`, `approval_schedule`, `bulk_execute`, `bulk_cancel`, `draft_editor_save`, `card_automation`. Calendar and address book tools appear only for a key that has been given one, so leave them out of listings too.

ChatGPT and Codex keys get a different, per-operation listing (one tool per action, for OpenAI's review rules). Quote 29 everywhere else. `reminder` and `reminder_list` are Pro and Business features: every key lists them, and a call from another plan gets a note naming Pro. Do not quote the per-operation count on general directories.

## Prompts (7)

`morning_inbox_triage`, `find_and_brief`, `follow_up_radar`, `decision_tracker`, `prepare_reply_drafts`, `clean_up_safely`, `review_scheduled_sends`

## Providers

- Gmail and Google Workspace (Google app password, IMAP/SMTP)
- Outlook and Microsoft 365 (Sign in with Microsoft, Microsoft Graph)
- Fastmail (Sign in with Fastmail, or an app password)
- Zoho (Sign in with Zoho, or an app password; the plan must include IMAP)
- iCloud, Yahoo, Yandex (app password)
- Any IMAP/SMTP mailbox, including mail on your own domain at a web host (IONOS, cPanel, Plesk and similar)

Full matrix: https://mcpemails.com/docs/providers. Do not advertise "Sign in with Google" for Gmail: it exists but is an unverified Google app with a lifetime 100-account cap.

## Pricing line

> Free: 1 inbox, 150 email actions a month (first 3 days uncounted). Personal $9/mo: 3 inboxes. Pro $19/mo: up to 10 inboxes. Business $39/mo: 10 inboxes included, $3/mo each extra, unlimited members with roles. Paid plans: no monthly action cap. Annual saves about 20%.

Rules: the unit is "email actions". Never print an action number for a paid plan. Annual prices are $86.40, $182.40 and $374.40 a year ($28.80 a year per extra Business mailbox). The per-person Business price in `plans.ts` is behind the `business_seat_pricing` switch, which is off: do not quote it.

## Icons

| Use | URL |
| --- | --- |
| Directories that draw the icon on their own background (LobeHub, Glama, mcp.so, PulseMCP, Claude Directory, Cursor, OpenAI) | https://mcpemails.com/icon.png (512x512 filled tile) |
| Theme-aware surfaces (MCP registry `icons`, Smithery) | https://mcpemails.com/connector-icon-light.svg and https://mcpemails.com/connector-icon-dark.svg (transparent glyphs) |

Glama takes its icon from the GitHub owner avatar; there is no repo field for it.

## Landing pages

| Page | Use for |
| --- | --- |
| https://mcpemails.com/docs/clients | General directories: the setup hub for every client |
| https://mcpemails.com/docs/<client> | Client-specific directories. The slugs are in `apps/web/src/lib/clients/clients.mjs`, for example `claude`, `claude-code`, `chatgpt`, `cursor`, `vscode`, `n8n`, `curl`. `/docs/claude-desktop` is a 404 |
| https://mcpemails.com/docs/providers | Provider matrix |
| https://mcpemails.com/connect | Per-provider connect guides |
| https://mcpemails.com/pricing | Pricing |

UTM scheme: `utm_source=<directory>&utm_medium=directory&utm_campaign=listing`. Use the exact `utm_source` values below: the site maps them to a fixed list of categories (see "What the UTMs record").

## Directories

| Directory | Listing | How it is edited | Landing URL | Followed links? |
| --- | --- | --- | --- | --- |
| Official MCP registry | https://registry.modelcontextprotocol.io/v0/servers?search=com.mcpemails/emails (API only, no page) | `mcp-publisher publish` of `server.json` with a new `version` | `websiteUrl` stays https://mcpemails.com (no UTM: it is an identity field) | n/a |
| npm | https://www.npmjs.com/package/mcpemails (1.1.0 since 2026-12-26) | `npm publish` of `packages/mcpemails` (README + `homepage`); the owner has to approve it | https://mcpemails.com/docs/clients?utm_source=npm&utm_medium=directory&utm_campaign=listing | no (nofollow) |
| Glama | https://glama.ai/mcp/servers/Albretsen/MCPEmails | Glama Admin > Profile (GitHub sign-in), then Sync Server; also re-reads README | https://mcpemails.com/docs/clients?utm_source=glama&utm_medium=directory&utm_campaign=listing | no (ugc nofollow) |
| Smithery | https://smithery.ai/servers/bjellanda/mcpemails | smithery.ai dashboard (WorkOS: GitHub, then emailed code). Re-scan with every scope ticked | https://mcpemails.com/docs/clients?utm_source=smithery&utm_medium=directory&utm_campaign=listing | YES |
| LobeHub | https://lobehub.com/mcp/albretsen-mcpemails | `lhm plugin update` from `lhm.plugin.json` (its `homepage` is the landing URL). The README copy is a GitHub crawl from first publish: there is no re-sync command, and a `readme` field in the update payload is accepted but not shown (tested 2026-10-19) | https://mcpemails.com/docs/clients?utm_source=lobehub&utm_medium=directory&utm_campaign=listing | YES |
| PulseMCP | https://www.pulsemcp.com/servers/mcpemails | No self-serve editor found; request changes from PulseMCP | https://mcpemails.com/docs/clients?utm_source=pulsemcp&utm_medium=directory&utm_campaign=listing | YES |
| freemcp.space | https://freemcp.space/asgeiralbretsen/mcpemails | Owner API with the owner token (no edit UI). Never click Deploy / Try in Sandbox | https://mcpemails.com/docs/clients?utm_source=freemcp&utm_medium=directory&utm_campaign=listing (its homepage link pointed at /api/mcp, a 405) | yes |
| mcp.so | https://mcp.so/servers/MCPEmails (Chinese section, transport streamable-http, read 2026-12-26) | Owner edit form: Edit link on the listing (signed in with Google as owner), /settings/submissions/<id>/edit. Its "Fetch tools" asks for access to a mailbox, so the page still shows an old tool list | https://mcpemails.com/docs/clients?utm_source=mcp.so&utm_medium=directory&utm_campaign=listing (`mcp.so` with the dot; `mcp_so` records as other) | no (nofollow ugc) |
| mcpservers.org | https://mcpservers.org/servers/mcpemails-com and https://mcpservers.org/zh-CN/servers/mcpemails-com (new description live 2026-12-26). They do not change titles, so it stays "MCP Emails" | "Request update" on the page, or reply to contact@mcpservers.org | https://mcpemails.com/docs/clients?utm_source=mcpservers&utm_medium=directory&utm_campaign=listing | no (nofollow) |
| mcpservers.org (duplicate) | https://mcpservers.org/servers/albretsen/mcpemails | Same contact. Ask them to merge it into `mcpemails-com`, or sync it to the same text | same as above | no (nofollow) |
| punkpeye/awesome-mcp-servers | https://github.com/punkpeye/awesome-mcp-servers | PR editing our one line | https://mcpemails.com/docs/clients?utm_source=github_punkpeye&utm_medium=directory&utm_campaign=listing | no (GitHub nofollows) |
| TensorBlock/awesome-mcp-servers | https://github.com/TensorBlock/awesome-mcp-servers (`docs/communication--messaging.md`) | PR editing our line | https://mcpemails.com/docs/clients?utm_source=github_tensorblock&utm_medium=directory&utm_campaign=listing | no (GitHub nofollows) |
| Docker MCP catalog | https://github.com/docker/mcp-registry/pull/4973 (open) | Push to the PR branch. Title must be "Emails" | https://mcpemails.com/docs/clients?utm_source=docker&utm_medium=directory&utm_campaign=listing | unknown until merged |
| best-of-mcp-servers | https://github.com/tolkonepiu/best-of-mcp-servers/pull/386 (open) | Push to the PR branch (`projects.yaml`) | https://mcpemails.com/docs/clients?utm_source=github_bestof&utm_medium=directory&utm_campaign=listing | no (GitHub nofollows) |
| Claude Directory | claude.ai/directory (sign-in only); submission at claude.ai/admin-settings/directory/submissions/emails, in review | Submission form (editable in review). "Sync from server" refreshes tool and prompt NAMES only | https://mcpemails.com/docs/claude?utm_source=claude_directory&utm_medium=directory&utm_campaign=listing | n/a (behind sign-in) |
| OpenAI plugin directory (ChatGPT and Codex) | Listed 2026-11-16 as "Any Mailbox" (developer MCPEmails): https://chatgpt.com/plugins/plugin_asdk_app_6ace084f569081919174189f44ccc61e | New ZIP from `tools/openai-review/plugin` (steps in its README), reviewed by OpenAI | https://mcpemails.com/?utm_source=chatgpt_directory&utm_medium=directory&utm_campaign=listing (home page: OpenAI asks for the product website. In the package from 1.0.6; 1.0.5 has no tag) | unknown |
| Cursor directory | https://cursor.directory/plugins/mcpemails | PR to https://github.com/cursor/community-plugins | https://mcpemails.com/docs/cursor?utm_source=cursor_directory&utm_medium=directory&utm_campaign=listing | unknown |

### Chinese directories and AI apps

Added 2026-12-26. Texts and exact form fields are in the listing kit outside the repository. Nothing here was paid for; do not buy placements or links.

| Directory | Listing | How it is edited | State |
| --- | --- | --- | --- |
| Plugin repository | https://github.com/Albretsen/mcpemails-agent-plugins (Kimi, WorkBuddy and CodeBuddy, DeepSeek Harness, Qwen Code) | Push to `main`; its "Install check" workflow installs it with the vendors' own programs | Live |
| npm `dsh-mcpemails` | https://www.npmjs.com/package/dsh-mcpemails (DeepSeek Harness plugin) | `npm publish` from the plugin repository; the owner has to approve it | Live, 1.0.0 |
| ClawHub (OpenClaw) | https://clawhub.ai/albretsen/skills/mcpemails | Upload `skills/mcpemails` as a new version (GitHub sign-in). Raise `version` in its `SKILL.md` first. ClawHub checks every version itself and shows "Pending publication" to the owner until it is done, a few minutes | Live, 1.0.3 since 2026-12-27 |
| Kimi plugin marketplace | No public page yet | Only in the Kimi app for Mac or Windows: plugin page, envelope, "User Feedback", "Apply to publish to the official marketplace". The web version has no form | Applied 2026-12-26, the answer comes by email |
| mcpmarket.cn | https://mcpmarket.cn/server/6a7029aa1777cecabfb6f44f | Support ticket (GitHub sign-in); owners cannot edit their page | Correction asked for 2026-12-26 |
| AIbase | No public page yet | https://mcp.aibase.com/zh/submit; state under 用户中心, 提交管理 | Submitted 2026-12-26 |
| AICPB | No public page yet | https://www.aicpb.com/zh/submit; no account and no edit page, a change is a new submission | Submitted 2026-12-26 |
| yzfly/Awesome-MCP-ZH | https://github.com/yzfly/Awesome-MCP-ZH/pull/2029 | Push to the PR branch | Open |
| EmbraceAGI/awesome-chatgpt-zh | https://github.com/EmbraceAGI/awesome-chatgpt-zh/pull/392 | Push to the PR branch | Open |
| YSGStudyHards/Awesome-Tools | https://github.com/YSGStudyHards/Awesome-Tools/pull/580 | Push to the PR branch | Merged 2026-12-27 |
| HelloGitHub | https://github.com/521xueweihan/HelloGitHub/issues/5387 | Comment on the issue | Open |
| DSH Plugin | https://github.com/dshplugin/dsh-plugin-hub/issues/1312 | Comment on the issue | Accepted 2026-12-27 for the next indexing run. Check both the site and the in-app Plugin Hub |
| DeepChat (built-in preset) | https://github.com/ThinkInAIXYZ/deepchat/pull/2822 | Push to the PR branch; one commit, body lines under 100 characters | Merged 2026-12-27. Check the next DeepChat release for availability |
| Cherry Studio (built-in preset) | https://github.com/CherryHQ/cherry-studio/pull/30500 | Push to the PR branch | Submitted 2026-12-27 with contributor sign-off. Check upstream review before announcing availability |

Not worth another try: mcpso.cn (an old copy of mcp.so nobody can edit), OSCHINA (its sign-in fails on their side), MCPHello (answers 500; free, one field, https://mcphello.com/submit).

## What the UTMs record

UTMs are captured end to end, but only as coarse categories, first touch, for 30 days, in the visitor's browser.

- Every page (the root layout mounts `AcquisitionCapture`) stores a sanitized record in `localStorage` key `mcpe-acquisition` on first visit; an unexpired record is never overwritten.
- At signup it lands in `public.workspaces`: `acquisition_source`, `acquisition_landing`, `acquisition_landing_path`, `acquisition_locale`, `acquisition_referrer`, `acquisition_utm_source`, `acquisition_utm_medium`, `acquisition_utm_campaign`. Password signups go through `auth.users.raw_user_meta_data` and the `handle_new_user` trigger; Google and GitHub signups carry the params through the OAuth round trip and `/auth/callback` writes them.
- Raw UTM strings are never stored. `utm_source` maps to one of: smithery, glama, cursor, lobehub, pulsemcp, mcpservers, mcp_so, freemcp, github, claude, chatgpt, and others (else `other`). `utm_source` also becomes `acquisition_source`.
- `utm_medium=directory` is stored as `other` (allowed: organic, paid_search, social, email, referral, affiliate, display, other). `utm_campaign=listing` is stored as `other`.
- `acquisition_landing_path` keeps the route shape, so `/docs/clients`, `/docs/claude` and `/connect` all survive.
- Before PR #143: npm, the MCP registry and Docker recorded as `other`; all three GitHub lists as `github`; the Claude Directory as `claude`; `utm_medium=directory` and `utm_campaign=listing` as `other`.
- After PR #143 (needs its migration applied first, see the PR): every `utm_source` in the table above is its own `acquisition_source` value, `directory` and `listing` are allowed medium and campaign values, and /admin/growth labels each one. Filter on `acquisition_utm_medium = 'directory'` for the total across listings.
- Caveat: the record lives in one browser. A visitor who reads a listing on a phone and signs up on a laptop records as `direct`.

## Monthly drift check

1. Tool count and names: run `tool-surface.test.ts` ("tools/list advertises exactly the post-split surface") and compare with the 29 + 8 split above (`apps/web/src/lib/public-facts.mjs` holds both numbers). Check `DRAFT_EDITOR_MODEL_VISIBLE_TOOL_NAMES` in `mcp-app-resources.ts`.
2. Prompt count: `WORKFLOW_PROMPTS` in `supabase/functions/mcp-server/index.ts`.
3. Prices, inbox limits, Free allowance and grace days: `PLANS`, `FREE_ACTION_ALLOWANCE` and `FREE_ACTION_GRACE_DAYS` in `apps/web/src/lib/stripe/plans.ts`.
4. Provider limits: `COMPATIBILITY_PROFILES` in `supabase/functions/mcp-server/index.ts`.
5. Each listing above, in a real browser (several are SPAs that return 200 for any slug): tool count, prompt count, price, "7 days" (now 3), Outlook claims, icon, and where the website link points.
6. `lhm.plugin.json` tools and prompts still match, then `lhm plugin update`.
7. `server.json` description still equals the one-liner.
8. One signup per directory in `workspaces.acquisition_source` for the month (exclude internal workspaces).

## Sources

Line numbers are from 2026-10-19. Search by name if they have moved.

- Registry order and contents: `supabase/functions/mcp-server/index.ts:8710-8732`; app-only approval and bulk tools pushed with `appOnlyReviewCardToolMeta()` at `index.ts:8774-8776` and `8795-8797`; draft editor tools at `index.ts:8854-8856`. `signature` unlisted: `advertised-schema.ts:121`. Full list pinned by `tool-surface.test.ts:105-141`.
- Visibility: `mcp-app-resources.ts:383-387` (the three draft editor tools), `:428-431` (`draft_read` and `draft_editor_hide` are model + app), `:765-772` (`draft_editor_save` app-only when the editor is on). Editor defaults off for customers: `supabase/migrations/20260916140000_draft_editor_flag.sql:32`; with it off `draft_editor_save` refuses (`index.ts:8840-8841`).
- Prompts: `WORKFLOW_PROMPTS`, `index.ts:31116-31172`, filtered by scope at `index.ts:31193`.
- Prices and inboxes: `apps/web/src/lib/stripe/plans.ts:227,246` (Free), `:277,294-295` (Personal), `:332,346-347` (Pro), `:375,385-390` (Business). Allowance and grace: `plans.ts:168-169`, `supabase/migrations/20261017160000_free_grace_three_days.sql:25-27`.
- Provider limits: `index.ts:9526-9527` (no copy and Trash-only delete on the Gmail API connector; Gmail over IMAP copies and expunges like any IMAP host), `:9553`, `:9555`, `:9556` (Outlook), `:9566` (IMAP attachment search). No Exchange mailbox: `apps/web/app/auth/outlook/callback/route.ts:334`. Gmail OAuth cap: `apps/web/components/marketing/ProvidersClient.jsx:89-96`.
- Docs slugs: `apps/web/src/lib/clients/clients.mjs:45-232`.
- Icons: `apps/web/public/icon.png`, `connector-icon-light.svg`, `connector-icon-dark.svg`.
- UTMs: `apps/web/app/layout.js:99`; `apps/web/components/analytics/acquisition-storage.mjs:16,30,114-116`; `apps/web/src/lib/acquisition-context.mjs:29-51,139-149,173-254,274-293`; `apps/web/components/auth/SignupApp.jsx:160-174`; `apps/web/app/auth/callback/route.ts:95-115`; `supabase/migrations/20261005113000_attribute_business_landing_pages.sql:84-91,127-145`.
