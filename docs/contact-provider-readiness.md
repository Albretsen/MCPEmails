# Contacts provider readiness

The staging branch implements these paths. Automated tests use provider fixtures. A separate read-only check with a controlled Migadu account verified dashboard discovery and an edge query with a complete response. Unauthenticated probes reached the 15 preset CardDAV origins, but those probes cannot verify account access or changes. Live OAuth, other account flows and production rollout still require verification.

## Staging setup

Apply the address book, rollout and [contact management migration](../supabase/migrations/20261215173000_contact_management.sql) before updating the dashboard and MCP service together. Use the same storage encryption key on both. Follow the [staging controls](calendar-rollout-staging.md) to restrict the test cohort. In `calendar_rollout`, `contact_providers` selects one or more of `google`, `graph`, `carddav`. Imports require `contact_imports` and at least one enabled provider. On first installation, an active staging policy with all three contact providers enables imports and copies the calendar write setting to `contact_writes`. The two write controls are independent thereafter. Existing connections stay read-only. Change access in Address books and complete any requested provider consent.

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

Use a key with `manage:contacts` and select read and write access for the book. Run `address_book_list` and follow `next_offset` while `has_more` is true. Select a connection with `writable` set to true. For searches across more than six books, search each connection by ID. Reconnect Outlook with the same account and confirm that read-only access stays read-only. If an older expired connection has no verifiable account identity, disconnect it and add it again. Propose one `contact_create` with a connection ID, name and email. For `contact_update`, include the current email and both final fields. For `contact_delete`, supply only the connection ID and current email. Deletion removes the entire record including fields beyond those displayed.

Follow the returned review URL and check the key, label, action, name and address. Reject the change or approve it and return to the client for `contact_confirm` with the review ID. Approvals expire ten minutes after proposal creation. Each confirmation consumes the approved request even if the provider subsequently fails. Check provider state before requesting another change. Limits are 30 proposals per minute and 180 per hour per key, and 10 confirmation attempts per minute and 60 per hour per workspace.

Only unambiguous single-address personal records can be edited. Creating a CardDAV contact requires one collection. For [Google deletions](https://developers.google.com/people/api/rest/v1/people/deleteContact) the individual record is rechecked before submission, but concurrent provider edits can still race the delete. Disconnect to remove an entire grant and its pending reviews. Remove provider-side consent separately if needed.

## Release evidence

On 15 December 2026 all 15 preset endpoints reached authentication, including Fastmail after a redirect. This verifies endpoint reachability only. Controlled Migadu discovery and an authenticated REPORT succeeded on the local adapter. A disposable contact was created (201), read, updated (204), read again and deleted (204). Direct GET (404) and a fresh REPORT confirmed removal. This exercised the adapter independently of dashboard approval. Other providers need signed-in verification.

For each account type, record the tested build, provider and region, enabled source options, consent outcome, search outcome, partial-result behavior, reviewed change outcome where applicable, and disconnect outcome. Keep personal data and credentials out of reports. A failed or capped source must suppress automatic resolution. Check an unrelated key before and after disconnect. For writes, check that rejection, expiry and a stale provider record prevent the change. Confirm successful mutations in the provider app using only disposable test records.

A production release requires the provider checks above, registered callbacks for the production origin, privacy review covering directory queries and stored snapshots, and an explicitly reviewed rollout. The existing staging URL guard remains in place.
