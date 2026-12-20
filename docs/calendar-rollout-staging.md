# Staging calendar and address book controls

Check the deployed dashboard, MCP revision and database target together before recording a result. Staging can use hosted Supabase or a separate EU installation. A result on one stack does not verify the other.

For hosted staging, match the dashboard's Supabase origin to the staging project, confirm the MCP deployment target and run `node scripts/check-calendar-staging.mjs`. This reports overdue approvals and aggregate tool outcomes. For the EU installation, run `/usr/local/libexec/eu-direct-reviews health` as deploy on that host. Confirm the revision, active timer, recent successful run, zero overdue reviews and actual test connections. See [EU monitoring](../self-host/eu-stack/direct/monitor/README.md).

Run `node scripts/check-calendar-providers.mjs` with the controlled staging persona after confirming the public endpoint. It checks tool discovery, a one-hour availability window and scoped address-book searches. It exits unsuccessfully for incomplete listings, failed reads or missing Outlook coverage. It reports DAV separately. A pass covers reads on that key only. Verify consent, changes and revocation separately using [the acceptance checklist](calendar-contacts-release.md).

The staging dashboard and MCP server require the exact staging app URL. A single database row narrows that access. It cannot enable production. Existing calendar permissions, address book grants, membership checks, dashboard reviews, rate limits and the two controlled notification recipients still apply.

## Before testing

1. Check the deployment identity and live revision. For hosted tests, confirm the target matches `SUPABASE_REF_STAGING`. Use a database operator session for policy changes. Browser roles have no access and the service role only has SELECT.
2. Verify the staging migration and then the staging web and edge deployments. Earlier versions ignore the switches. Keep the values below in a private operator session for rollback. Workspace IDs must stay out of tickets and shared logs.

```sql
select enabled, writes, contact_writes, contact_imports, calendar_providers, contact_providers, workspace_ids
from public.calendar_rollout where id;
```

3. First installation preserves the existing staging cohort. A missing row or failed policy read disables both features. The application reads a fresh policy on each request. The MCP server also checks before submitting a calendar change. Requests already sent to a provider can still complete.
4. Set `workspace_ids` to an array of permitted staging workspace UUIDs for a private cohort. An empty array permits nobody. NULL admits all staging workspaces subject to individual grants. Only expand the cohort after testing a permitted key and a key outside the cohort.

## Pause and recovery

These commands are separate options. Apply only the intended change in the confirmed staging database. Every global, workspace, calendar provider or write policy change invalidates pending calendar approvals across staging. Contact provider changes alone leave calendar approvals intact. Use UPDATE to pause. Keep the policy row and saved permissions in place.

| Effect | Statement |
| --- | --- |
| Pause all calendar and address book operations | `update public.calendar_rollout set enabled=false where id;` |
| Keep calendar reads, pause proposals and confirmations | `update public.calendar_rollout set writes=false where id;` |
| Pause a calendar provider | `update public.calendar_rollout set calendar_providers=array_remove(calendar_providers,'zoho') where id;` |
| Pause reviewed contact changes | `update public.calendar_rollout set contact_writes=false where id;` |
| Pause snapshot imports and reads | `update public.calendar_rollout set contact_imports=false where id;` |
| Pause all address books | `update public.calendar_rollout set contact_providers='{}' where id;` |
| Restrict to a single test workspace | `update public.calendar_rollout set workspace_ids=array['<workspace UUID>'::uuid] where id;` |

Calendar values are `graph`, `google`, `icloud`, `fastmail`, `migadu`, `mailbox`, `zoho` and `custom`. Nextcloud and other custom servers share the custom control. Recognized built-in DAV hosts retain their own controls even when entered manually. Address book values are `graph`, `google` and `carddav`. All CardDAV hosts share the CardDAV control. See [contact setup and provider checks](contact-provider-readiness.md). Changes to the global, workspace, contact provider or contact write controls invalidate pending contact reviews. The EU reviews timer handles both tables every five minutes. Hosted staging uses separate database jobs.

Refresh the dashboard and MCP tools. Confirm paused sources cannot be used through cached tool names. Check that a paused write cannot be confirmed, unrelated email tools still work, and the connection owner can disconnect. Before resuming, verify provider state for any outstanding requests. Restore the prior policy fields from the private snapshot and repeat permission checks. Create fresh proposals.

For an application rollback, keep operations paused. Restore a compatible staging web and edge revision that enforces the policy. If no suitable version exists, deploy a staging build with the feature disabled. Keep the migrations intact.

## Monitor

Run the [tool outcome and latency query](calendar-staging.md#staging-release-checks) and compare with the prior controlled batch. Check `calendar_limit` and provider errors separately. Investigate unexpected failures, a missing approval, duplicate mutations, notification recipients outside the controlled pair or any access after revocation. Pause affected operations before reproducing an unsafe result.

Reviews expire after ten minutes. Both decision and confirmation reject expired reviews independently of cleanup. On hosted staging a [Supabase Cron](https://supabase.com/docs/guides/cron/quickstart) job removes expired rows every five minutes, including on inactive accounts. Check for missed runs and overdue rows using these aggregate queries.

```sql
select count(*) filter (where expires_at <= now() - interval '10 minutes') as overdue,
       count(*) filter (where expires_at > now() and approved) as approved_pending
from public.calendar_reviews;

select j.active, j.schedule, max(r.end_time) filter (where r.status='succeeded') as last_success,
       count(*) filter (where r.status='failed') as failures
from cron.job j left join cron.job_run_details r
  on r.jobid=j.jobid and r.start_time >= now() - interval '1 hour'
where j.jobname='calendar-expire-reviews'
group by j.jobid, j.active, j.schedule;
```

Investigate any overdue rows, a missing or inactive job, or no success in ten minutes after the first run. These SQL checks apply only to hosted staging. EU staging deliberately keeps database cron disabled and alerts through the host monitor.

For a hosted Supabase read-only check only, run `node scripts/check-calendar-staging.mjs` from the repository root with the local staging environment file configured. It verifies both project and app before making requests. It returns aggregate counts and latency for up to the latest 1,000 calendar and contact calls in the last hour. It exits nonzero if staging is inaccessible or an expired approval is more than ten minutes overdue. Inspect deliberate negative tests separately from unexpected errors. No content or credentials are printed. Validate locally with `node --test scripts/check-calendar-staging.test.mjs`.

## Disabled production pilot

Production stays off unless the web build has `NEXT_PUBLIC_CALENDAR_CONTACTS_RELEASE=pilot` and the MCP deployment has `CALENDAR_CONTACTS_RELEASE=pilot` for their respective surfaces. Both require an explicit exact app URL of `https://mcpemails.com`. Each server also requires an explicit workspace allowlist in calendar_rollout. A null list never admits production workspaces. Navigation can appear before any workspace is admitted. Leave both switches unset until approval.

Before a pilot, verify the enabled providers’ callbacks for the intended origin, scope consent and revocation, encryption compatibility, data retention, access disclosures, and key isolation. Confirm the production policy starts paused with an empty workspace list and only verified providers. Test each new grant with another key, a denied user, a stale review and an expired review. Staging keeps its two-recipient limit. Production guest notifications remain disabled unless the additional opt-in below applies. To stop, pause the database row first and verify discovery and cached calls before removing both switches.

### First pilot without Google Calendar or Google Contacts

The production pilot excludes both Google providers in the shared dashboard and MCP policy, even when a database allowlist includes them. Staging can continue Google verification. This leaves Gmail and Google login unchanged. A pause preserves stored grants and permits disconnection.

For a future approved production deployment, verify the EU target, migrations, web and MCP origins, credentials and callback routing together. Keep both release switches unset. The original migration seeds staging defaults. After migrations, prepare a paused Microsoft-only baseline on the intended production database and verify exactly one row is returned. This example is for initial setup only.

```sql
update public.calendar_rollout
set enabled = false, workspace_ids = '{}'::uuid[],
    calendar_providers = array['graph'], contact_providers = array['graph'],
    writes = false, contact_writes = false, contact_imports = false
where id
returning enabled, workspace_ids, calendar_providers, contact_providers,
          writes, contact_writes, contact_imports;
```

Require Calendar and Contacts UX sign-off before admitting a pilot workspace. Enable reads for the approved cohort first. Verify Microsoft discovery and reads, absence of both Google setup options, denial of stale Google callbacks and cached tool calls, and unchanged Gmail behavior. Test reviewed writes separately before widening access. Add each verified DAV provider independently. If any check fails, pause the row and follow the rollback steps above.

After Google approval, review the exact granted scopes and staging evidence, then remove the production exclusion in a reviewed change. Add Google to the two provider lists independently after deploying both surfaces. Removing Google from either list pauses that integration again.

## Beta release boundary

Keep the staging allowlist for invitations. The request limits are independent of the mail send scope and billing. Keep the current plan behavior until pricing is decided. Review releases as an isolated calendar and contact change set against current main. Exclude unrelated staging experiments, infrastructure and Gmail changes. Before any future production approval, require live verification of the recipient policy, registered callbacks, privacy review and a compatible rollback build. Default unverified providers to disabled for any future beta. No production switch is enabled by this migration.

A deployment introducing review ID binding requires a new proposal for outstanding reviews issued by the previous edge function. Wait for the new edge deployment before testing approvals on the new dashboard.

## Validate rollback before a release

Run `supabase test db supabase/tests/calendar_rollback.sql` on a disposable local stack after migrations. The test temporarily changes the global rollout row inside a transaction. Never run this drill against a shared database. It checks approved and pending reviews, in-flight grant revisions, write pause and resume, provider removal, workspace restrictions, the global stop, and preservation of encrypted credentials and calendar selections.

If an application rollback is necessary, pause writes first. Keep the schema and the current policy row. Use a build that enforces the same rollout checks and review binding. A build that predates those controls can ignore the pause. Check the deployed dashboard and MCP server separately, then verify that a previously approved request cannot be confirmed. Restore the recorded policy only after that check succeeds. Use a fresh proposal to verify recovery.

## Invitation verification

Leave `CALENDAR_INVITATION_WORKSPACES` unset during initial rollout. It is an additional server-side allowlist of comma-separated lowercase workspace UUIDs for one-off Outlook meetings only. It requires the production origin, production environment, pilot switch, permitted workspace, enabled Graph provider, write permissions and individual approval. A malformed list disables notifications. Staging still permits only the controlled pair. Recurring invitations, notifications from other providers and events with ambiguous participant metadata remain outside this production pilot.

To withdraw invitation access, pause calendar writes first so outstanding approvals and in-flight grant revisions are invalidated. Clear the invitation allowlist, verify the running edge revision and verify rejection of a stale confirmation before restoring ordinary writes. A provider may still complete requests it already received.

The review must identify everyone the provider might notify. Reject incomplete guest lists and hidden forwarding or delegation fields. CalDAV updates rewrite the resource, so also check overrides and alarms. A reminder directed only to the connected account can remain. External forwarding rules and distribution list expansion are outside the provider event response.

Before enabling invitations outside the controlled pair, test a recurring series with a different guest on a single occurrence in each provider. Confirm that series edits and cancellations include that guest in the review or are blocked. A series master alone may omit exception guests. Keep this case out of a broader rollout until verified.

## Calendar UI/UX review before release

- [ ] Remind the product owner to finish and approve the calendar UI/UX before any release. The staging dashboard is a testing interface.
- [ ] Walk through connecting several accounts, selecting a key, granting free/busy access, and discovering a missing Teams or Meet capability.
- [ ] Review the invitation preview, changed guest warnings and the distinction between one occurrence and the entire series. Show a clear recovery path when a series cannot be verified.
- [ ] Check approval, rejection, disconnect and expired consent on mobile and desktop with keyboard and screen reader navigation.
