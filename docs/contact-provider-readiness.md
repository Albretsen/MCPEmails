# Contacts provider readiness

## Release controls

This candidate is isolated from staging calendar work. The migration creates an independent `contact_rollout` table. It starts disabled with no providers and no workspaces. The service role can read this policy but cannot change it. A missing or unreadable row closes access. Disconnect stays available to the connection owner during a pause.

1. Apply [the migration](../supabase/migrations/20261215190000_contacts.sql) before the dashboard and MCP server. Verify the migration, [access controls](../supabase/tests/contact_rollout.sql), review cleanup job, callbacks and matching encryption keys on both services. Confirm that the existing mailbox-only tool list is unchanged.
2. Set `CONTACTS_ENABLED=true` on the MCP server and web service for the pilot. An unset value avoids contact policy lookups during normal mailbox use. Confirm OAuth approvals and the disclosures below before enabling the corresponding providers. Use the exact origin of the deployment for the callback paths below. Provider grants, staging credentials and review links are environment-specific.
3. In an operator session, select a private workspace cohort and enable only tested providers. `workspace_ids` of `{}` allows nobody. NULL admits all workspaces. `contact_providers` accepts `google`, `graph` and `carddav`. All DAV accounts share that switch. Keep optional `contact_imports` and `contact_writes` off until separately tested.
4. Start with saved contact reads and check a key without a grant. For a separate write pilot, use a new grant with reviewed changes enabled. Copy no user data to tickets or logs.
5. To pause, set `enabled=false` on the singleton. Pending contact approvals are invalidated. In-flight requests may still complete. Check provider state before retrying. Keep the schema for rollback and use a previously verified build.

### Disclosures for review

Mail-only contact search scans recent mail headers. A separate key-specific connection reads names and email addresses from the selected address book. Directory searches send the query to the selected provider. Your connected AI client receives matching results. Directory entries and automatically collected contacts alone never select a recipient. Disconnecting cannot erase results already returned to the client.

The service stores connection labels, access settings and encrypted provider credentials. Live lookups do not retain an address book. Optional vCard imports retain encrypted names and email addresses until disconnected. Contact proposals temporarily store encrypted review details. A proposal expires after ten minutes. Rejection or use removes it, and cleanup runs every five minutes. Contact deletion also deletes details outside the name and email shown for review. Revoking provider access may require a separate step with the provider.

### Monitoring

Check usage, provider failures, paused permissions and review retention after each cohort change. Use aggregate data only.

```sql
select tool_name, status, count(*) as calls,
       percentile_cont(0.95) within group (order by duration_ms) as p95_ms
from public.activity_log
where created_at > now() - interval '1 hour'
  and tool_name in ('address_book_search','contact_resolve','address_book_list',
    'contact_create','contact_update','contact_delete','contact_confirm')
group by tool_name, status;
select count(*) as overdue from public.contact_reviews
where expires_at < now() - interval '10 minutes';
```

## Provider verification

Open [Address books](https://staging.mcpemails.com/dashboard/contacts) and use a controlled key. Select only the sources needed. Directory searches send the query to each opted-in directory provider, including when searching across connections. Use `connection_id` to select just one book. Saved contact lists, Other Contacts, Outlook folders, CardDAV and imported names are filtered locally. A directory or Other Contacts hit alone never resolves automatically.

## Google

Enable the [People API](https://developers.google.com/people/v1/getting-started) and register `https://staging.mcpemails.com/auth/gmail/callback`. Set the same `GMAIL_CLIENT_ID` and `GMAIL_CLIENT_SECRET` on both services. Use a test account authorized by the consent screen. For production, confirm the [scope verification requirements](https://developers.google.com/identity/protocols/oauth2/production-readiness/sensitive-scope-verification) for the requested features. A Workspace administrator may need to allow the OAuth app.

All Google scope suffixes below use the prefix `https://www.googleapis.com/auth/`.

| Feature | Scope suffix | Expected test |
| --- | --- | --- |
| [Saved contacts](https://developers.google.com/people/api/rest/v1/people.connections/list) | `contacts.readonly` or `contacts` for reviewed changes | A personal saved contact resolves by exact name. |
| [Other Contacts](https://developers.google.com/people/api/rest/v1/otherContacts/list) | `contacts.other.readonly` | An automatically collected address appears only after opt-in. |
| [Workspace directory](https://developers.google.com/people/api/rest/v1/people/searchDirectoryPeople) | `directory.readonly` | Search by prefix for both a domain profile and a shared domain contact. Use a Workspace account with directory visibility. |

Each Google source reads at most five pages of 200 people per call. Workspace lookup uses the provider's prefix matching and local filtering by display name or address. A consumer Gmail account can skip directory consent.

## Microsoft

Register `https://staging.mcpemails.com/auth/outlook/callback`. Configure matching `OUTLOOK_CLIENT_ID`, `OUTLOOK_CLIENT_SECRET` and tenant selection on both services. Use delegated permissions with `offline_access`. Test personal Outlook and organizational accounts separately. Review [Microsoft Graph permissions](https://learn.microsoft.com/en-us/graph/permissions-reference#orgcontactreadall) with the tenant administrator before organizational testing.

| Feature | Delegated scope | Expected test |
| --- | --- | --- |
| [Default contacts](https://learn.microsoft.com/en-us/graph/api/contactfolder-list-contacts?view=graph-rest-1.0) | `Contacts.Read` or `Contacts.ReadWrite` for reviewed changes | An exact saved contact resolves. |
| [Additional folders](https://learn.microsoft.com/en-us/graph/api/user-list-contactfolders?view=graph-rest-1.0) and [children](https://learn.microsoft.com/en-us/graph/api/contactfolder-list-childfolders?view=graph-rest-1.0) | Same permission, separate opt-in | Verify one contact in a top-level folder and one nested below it. |
| [Organization users](https://learn.microsoft.com/en-us/graph/api/user-list?view=graph-rest-1.0) | `User.ReadBasic.All` | Search work or school users by display name or mail prefix. Entries without a mail address are excluded. |
| [Organizational contacts](https://learn.microsoft.com/en-us/graph/api/orgcontact-list?view=graph-rest-1.0) | `OrgContact.Read.All` | A tenant administrator must consent. Search for an organization-managed external contact independently of the user directory. |

Default contacts and each directory source read at most five pages of 100 records each. Folder discovery inspects one page of 100 IDs per level of each branch, visits up to five distinct folders, and reads two pages of 100 contacts per folder. The reviewed write path targets default personal contacts only.

## CardDAV

Use a dedicated app password for a controlled account. The dashboard checks discovery before retaining the encrypted credential. Verify that the server supports Basic authentication, principal and home discovery, and address book queries. A successful connection proves discovery only. Test a real search and a reviewed change separately. A provider may restrict third-party access, and an app password may grant broader permissions than the selected MCP access.

| Test accounts | Setup notes |
| --- | --- |
| [Apple iCloud](https://www.davx5.com/tested-with/icloud) | Verify the returned account-specific Apple host as well as the initial endpoint. |
| Yahoo and AOL | Verify that the individual account can generate an app password and accepts CardDAV. Use an export if unavailable. |
| [Zoho](https://help.zoho.com/portal/en/kb/zoho-contacts/articles/carddav) | Choose the account's data center. Test US, EU, India, Japan, Canada, Australia and China independently. |
| Fastmail, Migadu, mailbox.org, [GMX](https://hilfe.gmx.net/adressbuch/synchronisieren/router.html), [WEB.DE](https://hilfe.web.de/adressbuch/synchronisieren/router.html) | Use the matching preset and the account's full email address. |
| Nextcloud and custom CardDAV | Use a public HTTPS deployment with a trusted certificate. Enter the installation base for Nextcloud or the discovery endpoint for a custom server. |

## Proton and other export-only accounts

[Proton Mail Bridge](https://proton.me/support/imap-smtp-and-pop3-setup) provides desktop email access through IMAP and SMTP. Proton’s published setup guidance does not describe a CardDAV endpoint for live contact access. Use [Proton Contacts export](https://proton.me/support/proton-contacts) and select vCard in the dashboard. This creates a read-only snapshot. Later changes at the provider require a fresh export and import. Disconnect the old snapshot to delete its stored data.

Import a UTF-8 vCard 3.0 or 4.0 file up to 512 KiB containing up to 1,000 email addresses. Only formatted names and addresses are retained, encrypted. Cards without addresses are skipped. An unsupported email, ambiguous formatted name or invalid file rejects the import. Test with synthetic contacts and verify that notes and photos are absent from results.

## Reviewed changes

Use a key with `manage:contacts` and explicitly select the contact change option on a new grant. Run `address_book_list` to find writable connections. Propose one `contact_create` with a connection ID, name and email. For `contact_update`, include the current email and both final fields. For `contact_delete`, supply only the connection ID and current email. Deletion removes the entire record including fields beyond those displayed.

Follow the returned review URL and check the key, label, action, name and address. Reject the change or approve it and return to the client for `contact_confirm` with the review ID. Approvals expire ten minutes after proposal creation. Each confirmation consumes the approved request even if the provider subsequently fails. Check provider state before requesting another change. Limits are 30 proposals per minute and 180 per hour per key, and 10 confirmation attempts per minute and 60 per hour per workspace.

Only unambiguous single-address personal records can be edited. Creating a CardDAV contact requires one collection. For [Google deletions](https://developers.google.com/people/api/rest/v1/people/deleteContact) the individual record is rechecked before submission, but concurrent provider edits can still race the delete. Disconnect to remove an entire grant and its pending reviews. Remove provider-side consent separately if needed.

## Release evidence

On 15 December 2026 all 15 preset endpoints reached authentication, including Fastmail after a redirect. This verifies endpoint reachability only. Controlled Migadu discovery and an authenticated REPORT succeeded on the local adapter. A disposable contact was created (201), read, updated (204), read again and deleted (204). Direct GET (404) and a fresh REPORT confirmed removal. This exercised the adapter independently of dashboard approval. The deployed staging dashboard and MCP server subsequently passed the full Migadu creation, update and deletion workflow, including rejection and replay checks. A vCard snapshot resolved through its paired key and denied access through an unrelated key and after disconnection. Other providers need signed-in verification.

For each account type, record the tested build, provider and region, enabled source options, consent outcome, search outcome, partial-result behavior, reviewed change outcome where applicable, and disconnect outcome. Keep personal data and credentials out of reports. A failed or capped source must suppress automatic resolution. Check an unrelated key before and after disconnect. For writes, check that rejection, expiry and a stale provider record prevent the change. Confirm successful mutations in the provider app using only disposable test records.

A production release requires the provider checks above, registered callbacks for the production origin, privacy review covering directory queries and stored snapshots, and an explicitly reviewed rollout. The new tools follow the staging usage model with contact rate limits and no additional billable tool entries. Confirm plan treatment before a public launch. Only the canonical application and staging hosts can use the workflow. The new production policy defaults to disabled.
