# Address books, email scheduling and meeting briefs on staging

Use controlled test accounts, synthetic contacts and private test messages only. The search and meeting tools below are read-only. See [provider setup and reviewed changes](contact-provider-readiness.md) for write access and imports. Refresh the MCP client after connecting or disconnecting.

## Connect an address book

Open [Address books](https://staging.mcpemails.com/dashboard/contacts) and select an active MCP key you created. Enter a unique local label, choose a provider and connect. The label identifies the connection in search results and does not select the signed-in account. Verify the provider account during consent.

The independent address book grant lets the selected key search names and email addresses. It requires current workspace membership as an owner, admin or member. A calendar or mail grant alone gives no address book access. An address book grant alone gives no access to mail or calendars.

| Provider | What is searched | Staging prerequisites |
| --- | --- | --- |
| Google Contacts | Saved contacts returned by [People connections](https://developers.google.com/people/api/rest/v1/people.connections/list). Optional Workspace directory and Other Contacts require separate consent. | Enable People API in the staging OAuth project. Authorize `https://www.googleapis.com/auth/contacts.readonly` using an approved test account. |
| Microsoft Outlook | The [default contacts folder](https://learn.microsoft.com/en-us/graph/api/user-list-contacts?view=graph-rest-1.0). Nested folders, organization users and organizational contacts can be enabled independently. | Allow delegated `Contacts.Read` and `offline_access` in the staging Microsoft application. Tenant approval may be required. |
| CardDAV | Accessible address books discovered under the authenticated principal’s [address book home](https://www.rfc-editor.org/rfc/rfc6352.html). | Choose a provider preset, Nextcloud or a public HTTPS CardDAV endpoint. Provide the account email and a dedicated app password. The provider may give that credential broader permissions. Read-only grants allow discovery and contact reads. Read and write grants also allow changes to eligible records. Discovery redirects are restricted to the same host and approved iCloud shards. |
| vCard | Encrypted read-only snapshot of imported names and addresses. | Export a UTF-8 .vcf file up to 512 KiB with up to 1,000 addresses. |

The Google and Microsoft integrations use the existing staging Gmail and Outlook callback URLs with separate authorization requests, PKCE and short-lived state tied to the user, workspace, key and provider. Staging needs the corresponding client ID and secret on both the web and MCP services. Apply the address book migration and configure the same storage encryption key on both services. Refresh tokens and CardDAV credentials are encrypted. Live searches store no contact list. Imported snapshots and temporary change reviews are encrypted.

Disconnecting deletes the selected grant and stored credential. Revoke the app password at the provider if no longer needed. Provider-wide OAuth revocation may also affect other connections using that client.

## Access and edits

Use **Address books** to select read-only or read and write access. Editing requires an active key with `manage:contacts` and workspace permission. Google and Microsoft upgrades may require fresh consent for the same account. Reducing local access cancels pending reviews without revoking provider consent. Imported vCards remain read-only.

Dashboard edits go directly to the provider after the user submits the form. Deleting removes the whole record. MCP changes require a separate dashboard decision followed by `contact_confirm`. Only single-address, unambiguous personal contacts are editable. Refresh the MCP tool list after changing access. Use the health check for the deployed stack in [rollout instructions](calendar-rollout-staging.md) before reporting a provider result.

## Verify search and name resolution

1. In a controlled test address book, add a unique synthetic contact with an address under `example.invalid`. Connect it to a test key. Verify another key without a grant cannot use the tools.
2. Run `contact_search` with a name or email fragment in `query` (2 to 100 characters for books). It combines authorized address books and recent mail by default. Set `source` to `mail` or `address_book` for one source. Use a returned `connection_id` to restrict books and `inbox_id` to restrict mail.
3. Search for an exact full name or address. A unique exact saved match on a complete search yields `resolved_email`. Confirm the address before using it. Ambiguous, partial and mail-only matches require selection.
4. Verify a book-only key cannot access mail. Keys with `manage:contacts` or `read:email` can search recent correspondents. Matching book entries enrich mail results per inbox. Book-only entries have zero messages and a null inbox ID.
5. Remove only the synthetic contact, repeat the lookup, then disconnect the test grant. Confirm its connection ID no longer works.

Search filters results locally. Opted-in directory searches also send the query to the provider. One call checks up to six connections, five pages per primary OAuth source (200 Google contacts or 100 Microsoft contacts per page) and five collections per CardDAV connection. Responses larger than 3 MB per request are rejected. A provider failure or scan cap sets `scan_truncated` when another source succeeds. All-source failure returns an error. Narrowing with a connection ID helps isolate a provider. Pass `next_offset` as `offset` while `has_more` is true. Untrusted names, labels and excerpts can contain misleading text.

## Schedule from a conversation

In [Calendar settings](https://staging.mcpemails.com/dashboard/calendars), give the same key event read access to the target calendar. Both email workflows also need `read:email` and access to the selected mailbox. Availability-only access is insufficient.

1. Run `calendar_from_email` with `calendar_id`, `inbox_id` and `message_id`. Use `thread: true` for visible participants and scheduling excerpts from up to ten messages. Only the anchor email is checked for calendar parts.
2. For an invitation, verify its organizer and time. A unique match on UID, organizer and timestamps may return proposed RSVP arguments. A cancellation or uncertain match should be reviewed in the original context. Never create a duplicate based on a subject match.
3. For a conversation, supply both `start` and `end` as ISO timestamps with offsets. Alternatively test a single unquoted date and time such as `2027-07-02 10:00` with `time_zone` set to `Europe/Oslo`. The suggested duration defaults to 30 minutes and accepts `duration_minutes` from 5 to 480. Relative dates and ambiguous daylight-saving times need explicit confirmation. Verify the suggestion even when `inferred_time` is true.
4. Check `calendar_availability` for the selected calendar. A conflict can yield later free intervals in the next four hours. Use `calendar_find_times` to consider other calendars. Choose confirmed addresses from visible senders and recipients using `participants`. No guests are added by default. Verify your own address is excluded.
5. Stop at the proposal during this test. Actual changes require separate write permission, dashboard review and confirmation. Never use real recipients for staging tests.

## Prepare for a meeting

Run `calendar_prepare` with `calendar_id`, `event_id`, optional `occurrence_id` and the authorized `inbox_id`. Choose up to three event participant addresses in `participants` or use the default organizer and first attendees. Select the other participants explicitly to exclude your own address. Set `lookback_days` from 1 to 90 (default 30).

The brief includes event details and a recent timeline per participant. It checks up to five inbox messages from the participant and five sent messages addressed to them, with exact address and date checks. Excerpts can include unrelated conversations. Inspect the source message IDs before treating a question as an action item. A provider or folder failure, a full search window with more results, or a time budget cutoff can produce a partial brief. Test that a nonparticipant address, an inaccessible mailbox and an availability-only calendar cannot return private correspondence.
