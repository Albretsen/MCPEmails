# Newsletters: how it works

A customer connects the newsletter platform they already pay for (Mailchimp, Brevo, MailerLite, Mailjet).
Their AI app saves a draft there. An owner or admin approves it in the browser. The platform sends it.

## Never

1. Send a newsletter from our servers, our domain, our relay or a customer's mailbox.
2. Read, copy or store the people on a list. Only a list's name and size. `no-addresses.test.ts` guards it.
3. Move people from a mailbox onto a list, import or add contacts, delete anything, or "send now".
4. Schedule anything that no owner or admin approved, signed in, in the browser.
5. Add links, tracking or a "sent with" line of our own. We ask platforms for no open tracking.
6. Say "scheduled" or "sent" before the platform itself has said so.

## Words

- **Account**: a connected platform account (`newsletter_connections`). Belongs to the workspace.
- **Part**: a tag or segment of a list. Without one, a newsletter goes to everyone on the list. A part that has
  disappeared is refused, never silently widened to the whole list.
- **Request**: asks a person to approve one newsletter (`newsletter_requests`). Its page is `/approvals/<request id>`.
- **Newsletter page**: `/newsletters/<newsletter id>`. The same page, for any state.

## Rules that shaped it

| Rule | Detail |
|---|---|
| Approval covers what was on the page | The page sends back a fingerprint of the content, the number of people and the time. If the platform holds something else by then, nothing is scheduled, the page reloads and the tick box is empty again |
| A changed list | At least 10 % and 20 people different from what was shown: both numbers are shown and it must be approved again. Zero people blocks |
| Time | Quarter hours only, never rounded silently. Always with weekday, year and zone. A model must send an offset |
| Late | A request closes 10 minutes before its send time. A late approval sends nothing |
| Cancel | From the page, the overview or the chat. The pages promise it until 5 minutes before the send time; it is tried for as long as the platform still says "scheduled" |
| No clear answer | The state is looked up at the platform before anything is said or tried again. Until then the status is `unknown`. After two minutes the dispatcher settles it and tells the person who approved |
| One at a time | An approval locks the newsletter's row (`scheduling`), a write marks it (`writing:…` in `platform_hash`). Whoever comes second is told to look again. A lock left by a killed function lapses after two minutes |
| "Approved by" | Only while the platform holds exactly the text and the time that were approved. Anything else we scheduled is taken back; anything somebody scheduled there is shown without a name |
| Cancel is not a promise | Our own question is taken back first, then the platform is always asked. If it does not answer, we say so (`checked: false`) |
| Who | Everyone in the workspace can look. Only an owner or admin connects, changes settings, approves, rejects and cancels in the browser. An AI app can ask, and it can cancel |
| Consent | "Everyone on this list agreed to get our newsletter." Asked once per list, never pre-ticked, logged |
| Must be there | Unsubscribe link, postal address, at least one person, no missing pictures. Otherwise it cannot be approved, and the page says how to fix it |
| Sender | One the platform calls unverified blocks. Some platforms do not say; then the check is `null` and nothing is claimed either way |
| Made-up facts | Dates, times, prices, percentages and link hosts are listed for the person to check. Placeholders are refused. A weekday that does not match its date is flagged |
| Changed at the platform | The approval page always shows what the platform holds. An AI app cannot overwrite somebody's edits there without saying so (`replace_platform_edits`) |
| Results | Totals only. A number the platform did not give is left out, never shown as 0. No opens |
| Plans | Pro and Business. A smaller plan can still read, see results, cancel, and approve that somebody leaves a list |

## Status

`draft` → `waiting_for_approval` → (`scheduling`) → `scheduled` → `sending` → `sent`.
Back to a draft: `rejected`, `expired`, `cancelled` (shown until the draft changes). Also `unknown` and `gone`.
`scheduling` is only in the database: outside it is `unknown`. No other status contains the word "sent".

A platform calls two things "paused". Before its send time it is a draft like any other. After it, some people may
already have it: then it is `unknown` with the problem `stopped`, and it can never be approved, changed or cancelled again.

Notices to people: `asked`, `reminder`, `scheduled`, `expired`, and the two for an approved newsletter that did not go out:
`not_sent` (a draft again, or gone) and `stopped` (cut off on its way). Nobody should have to find that out themselves.

## Switches

One row, `newsletter_rollout`, read on every use and never cached. No release needed.

| Column | Meaning |
|---|---|
| `enabled` | Off switch for everyone |
| `workspace_ids` | NULL: everyone. A list: only these |
| `blocked_workspace_ids` | Off switch for one customer |
| `platforms` | Which platforms can be connected |
| `scheduling` | False: every account is drafts only |
| `removals` | `newsletter_unsubscribe` |
| `chatgpt` | Show the tools to ChatGPT (only after its review) |

When it is off for a workspace: no menu entry, `/dashboard/newsletters` is a 404 and the tools do not exist.
Newsletters that a platform already has scheduled are still sent by that platform.

## Code

`supabase/functions/mcp-server/newsletters/` holds everything both doors share. Pure: no `Deno.*`, no Node builtins,
imports with `.ts`, side effects passed in as `Deps`.

| File | What |
|---|---|
| `contract.ts`, `views.ts`, `answers.ts` | Types and limits, what the pages show, what the tools answer |
| `core.ts` | The front door for the web app and the dispatcher: types, and re-exports of the files below |
| `accounts.ts`, `reading.ts`, `drafts.ts`, `approval.ts`, `removals.ts`, `dispatch.ts` | Everything that happens. `approveNewsletter` in `approval.ts` is the only code that schedules |
| `state.ts`, `saving.ts`, `store.ts` | `look`: what the platform holds now against what we know. `save`: every write, and what may be told about it. The database |
| `tools.ts`, `service.ts`, `words.ts` | The MCP tools: their definitions, who may call them, their sentences |
| `layout.ts`, `markdown.ts`, `footer-words.ts`, `checks.ts`, `links.ts` | Markdown to email HTML; links, facts and required parts |
| `platforms/` | One file per platform, `practice.ts`, sign-in, HTTP |
| `rollout.ts`, `schedule-time.ts` | The switch; time zones and quarter hours |

- `apps/web/src/lib/newsletters/`: the web app's `Deps`, sign-in, notices, and the handler behind the page's buttons.
- `apps/web/app/dashboard/newsletters/`: overview, dialogs, settings, copy.
- `apps/web/components/newsletters/`: the newsletter and approval page.
- `apps/mcp-app/src/components/Newsletter.tsx`: the chat card.
- `/api/internal/newsletters/dispatch`: called by pg_cron when something is due.

The `practice` platform is a pretend one for staging and tests: it stores its state in `newsletter_practice`, sends
nothing, and is refused when the app's address is mcpemails.com.

## Going live

Staging and production run the same files. Nothing is visible until the switch row says so, so every step before the
last one is safe on its own.

1. **Database.** Staging: `migrate-staging.yml` applies the migration when it lands on `staging`. Production, by hand:
   `npx supabase db query --linked -f supabase/migrations/20261227100000_newsletters.sql`, then
   `npx supabase migration repair --status applied 20261227100000 --linked`. It adds new tables, functions and one cron
   job. The only existing thing it touches is the list of allowed audit kinds, and it gives up after 3 seconds if that
   table is busy: run it again.
2. **Web app.** The merge. **Edge functions:** only `mcp-server`. `mcp-inbox` has its own fixed tool list, and
   automations get no newsletter tools.
3. **Settings** in the web app's environment, one pair per platform with a sign-in:
   `NEWSLETTER_MAILCHIMP_CLIENT_ID`, `NEWSLETTER_MAILCHIMP_CLIENT_SECRET`. Redirect address at the platform:
   `<app address>/auth/newsletters/mailchimp`. Brevo, MailerLite and Mailjet need none (a pasted key). The edge function
   needs none. `DISPATCH_SECRET` and its copy in the vault are the ones scheduled sends already use.
4. **Switch on**, one workspace first:

   ```sql
   update public.newsletter_rollout set enabled = true, workspace_ids = array['<workspace id>']::uuid[],
     platforms = array['mailchimp','brevo'], scheduling = false, removals = false;
   ```

   Then `scheduling = true`, more workspaces, and at last `workspace_ids = null`. On staging `platforms` also holds
   `practice`. `removals` waits for the privacy policy, `chatgpt` for the app review.
5. **Look at it as a customer:** menu entry, connect, a draft from a chat, approval page, the notice email, cancel.

**Off again:** `update public.newsletter_rollout set enabled = false;` for everyone, or add one id to
`blocked_workspace_ids`. What a platform already has scheduled still goes out from there.
