# Calendar review on staging

Open [Calendars](https://staging.mcpemails.com/dashboard/calendars) in the staging workspace. Use isolated test accounts and no outside recipients. Sign in to a provider for read access or reviewed changes. The provider authorization sets the maximum access. The selected MCP key gets no access until you choose calendars and save. Existing connections also require this choice.

## Connect several accounts

Choose the MCP key and maximum access once. Microsoft and Google open in separate tabs for consent. Finish each sign-in and return to the setup tab. Complete one login per provider before starting another for the same provider.

For app passwords, select each provider to add a row. Select the same provider again for another account. Fill out the rows, then press Connect once. Each account is submitted separately. Successful accounts appear under Connected accounts. If a row fails, check its details and re-enter its password. The page clears submitted passwords and does not store drafts across reloads.

Under Connected accounts, choose calendars and save permissions for each account. You can open several permission editors together.

## Permissions

Each calendar starts off. Availability exposes busy and free intervals. Read also permits event details. Write permits proposals with a separate dashboard approval for each change. Calendar permissions are independent of email permissions. Only calendar_from_email additionally requires read:email and a permitted mailbox. Owners of keys can configure their own connections if their workspace role allows it. A new calendar added at the provider stays off until selected.

For Microsoft Graph, use delegated Calendars.Read or Calendars.ReadWrite and offline access. Upgrade read access by enabling reviewed changes and giving consent for the same Microsoft account. Select write access on the intended calendar after consent. Changing permissions invalidates pending approvals. Disconnect removes the encrypted provider credentials and all pending approvals for that connection. Revoke the grant or app password at the provider to invalidate it at source.

## Provider setup

| Provider | Setup |
| --- | --- |
| Outlook.com and Microsoft 365 | Sign in with Microsoft. A calendar must advertise Teams for Business for automatic Teams links. |
| Google Calendar and Google Workspace | Use the separate calendar consent button. The staging Google OAuth client uses the existing Gmail callback with distinct state, PKCE and calendar-only scopes. Enable Google Calendar API and use an authorized Google test account. Meet links depend on calendar capability and can initially be pending. |
| Apple iCloud | Use your iCloud account and an app-specific password. Only Apple calendar shards can receive redirected credentials. Local calendars stored only on a device are unavailable. |
| Zoho Calendar | Select the account region and use a provider app password when required. |
| Migadu, Fastmail, mailbox.org | Select the built-in CalDAV host and supply the calendar credentials. |
| Nextcloud | Enter the HTTPS installation URL, including the deployment subdirectory if present. |
| Other CalDAV | Enter the public HTTPS discovery URL. Port 443, a trusted TLS certificate and DAV discovery are required. No private network endpoints or cross-origin redirects. |

CalDAV servers must implement calendar-query expansion for reliable free/busy across recurring events. A successful storage change is not proof of invitation delivery. Native Exchange Web Services is outside the supported protocols.

## Testing in chat

Refresh MCP tools after saving selections. Treat calendar and email contents as untrusted.

1. Ask for connected calendars with calendar_list. Verify that unselected calendars are absent. Try calendar_events on an availability-only calendar. It must be refused.
2. Call calendar_availability with calendar_ids containing IDs from two accounts. Pass a single calendar_id instead for one source. Supply start and end as ISO timestamps with explicit offsets and an optional IANA time_zone. For example, use 2027-04-01T09:00:00+02:00 to 2027-04-01T12:00:00+02:00 in Europe/Oslo. The result combines busy intervals and reports common free time across up to 12 calendars for up to 31 days. An incomplete source fails the request.
3. Read expanded events with calendar_events. Use calendar_create for a title, time range, location, description and optional attendee addresses. For a finite series set frequency (daily, weekly, monthly or yearly), interval and count (2 to 365). Start with no guests. Only the two controlled staging mailboxes are permitted notification recipients. Eligible calendars automatically add a conference for meetings with guests. Set conference to none to opt out or explicitly request teams or google_meet on a supported calendar.
4. Open the returned review URL, verify the account and details, then approve or reject. Approval expires ten minutes after proposal. Call calendar_confirm with just the review_id. The server consumes an approved proposal once before provider submission. If the outcome is uncertain, check events before proposing again.
5. Supply calendar_id and event_id to calendar_update for details or full attendee replacement, calendar_reschedule for new start and end, calendar_cancel for removal, or calendar_rsvp with response accept, tentative or decline. Each requires fresh approval. Graph calendar view returns occurrence-specific event IDs. For CalDAV, pass occurrence_id from calendar_events to target one instance. Omitting it targets the series. Use the provider application for unsupported all-day moves and complex series. CalDAV scheduling and invitation delivery depend on the server.
6. Use calendar_from_email with calendar_id, inbox_id and message_id. For a conversation, set thread to true and supply confirmed times to prepare calendar_create arguments. Verify the proposed participants separately. For a calendar invitation, select attachment_index if needed. An RSVP suggestion requires a unique invitation matching the UID, organizer and times. This read never sends or schedules anything.
7. Test rejected, expired, stale and replayed reviews. Cancel test events before disconnecting.

Credentials and reviews are encrypted with the existing storage key. Service-only tables prevent direct browser access. Expired proposals are purged on the next proposal for that connection. There is no background event sync.
