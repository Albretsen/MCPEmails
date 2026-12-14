# Calendar review on staging

Open [Calendars](https://staging.mcpemails.com/dashboard/calendars) in the staging workspace. Use isolated test accounts and no outside recipients. Sign in to a provider for read access or reviewed changes. The provider authorization sets the maximum access. The selected MCP key gets no access until you choose calendars and save. Existing connections also require this choice.

## Connect several accounts

Choose the MCP key and maximum access once. Microsoft and Google open in separate tabs for consent. Finish each sign-in and return to the setup tab. Complete one login per provider before starting another for the same provider.

For app passwords, select each provider to add a row. Select the same provider again for another account. Fill out the rows, then press Connect once. Each account is submitted separately. Successful accounts appear under Connected accounts. If a row fails, check its details and re-enter its password. The page clears submitted passwords and does not store drafts across reloads.

Under Connected accounts, choose calendars and save permissions for each account. You can open several permission editors together.

## Permissions

Each calendar starts off. Availability exposes busy and free intervals. Read also permits event details. Write permits proposals with a separate dashboard approval for each change. Calendar permissions are independent of email permissions. Both `calendar_from_email` and `calendar_prepare` additionally require `read:email` and a permitted mailbox. Address book search requires a separate grant. Owners of keys can configure their own connections if their workspace role allows it. A new calendar added at the provider stays off until selected.

For personal Microsoft Graph access, use delegated Calendars.Read or Calendars.ReadWrite and offline access. Upgrade read access by enabling reviewed changes and giving consent for the same Microsoft account. Select write access on the intended calendar after consent. Changing permissions invalidates pending approvals. Disconnect removes the encrypted provider credentials and all pending approvals for that connection. Revoke the grant or app password at the provider to invalidate it at source.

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
5. Supply calendar_id and event_id to calendar_update for details or full attendee replacement, calendar_reschedule for new start and end, calendar_cancel for removal, or calendar_rsvp with response accept, tentative or decline. Each requires fresh approval. Graph calendar view returns occurrence-specific event IDs. For CalDAV, pass occurrence_id from calendar_events to target one instance. Omitting it targets the series. For all-day moves use exclusive date boundaries and preserve the all-day setting. See the event guide for complex series. CalDAV scheduling and invitation delivery depend on the server.
6. Use calendar_from_email with calendar_id, inbox_id and message_id. For a conversation, set thread to true and supply confirmed times to prepare calendar_create arguments. Verify the proposed participants separately. For a calendar invitation, select attachment_index if needed. An RSVP suggestion requires a unique invitation matching the UID, organizer and times. This read never sends or schedules anything.
7. Test rejected, expired, stale and replayed reviews. Cancel test events before disconnecting.

Credentials and reviews are encrypted with the existing storage key. Service-only tables prevent direct browser access. Expired proposals are purged on the next proposal for that connection. There is no background event sync.


## Scheduling and review

Use [connection recovery](calendar-health-staging.md) to check or renew a connection. See [provider capabilities](calendar-event-support.md) for recurrence, delegated Microsoft calendars and conference links. The [address book and meeting guide](calendar-contacts-staging.md) covers contact resolution, scheduling from messages and meeting preparation.

Try `calendar_find_times` with two granted calendars and these preferences. Replace the placeholders with IDs returned by `calendar_list`.

```json
{
  "calendar_ids": ["<work>", "<personal>"],
  "time_zone": "Europe/Oslo",
  "start": "2027-05-17T08:00:00+02:00",
  "end": "2027-05-19T17:00:00+02:00",
  "working_days": [1,2,3,4,5],
  "work_start": "09:00",
  "work_end": "17:00",
  "duration_minutes": 30,
  "lunch_start": "11:30",
  "lunch_end": "12:30",
  "buffer_before": 5,
  "buffer_after": 5,
  "travel_minutes": 10,
  "skip_norwegian_holidays": true
}
```

Suggestions reserve travel on both sides in addition to the buffers. They do not hold a slot. Set `avoid_dates` to skip other local dates. Include additional calendars in `check_calendar_ids` when creating or moving an event. The target calendar is always checked. The review counts conflicting occurrences in the first 31 days and indicates partial coverage. An existing conflict can be approved. Changed conflicts or permission revisions require a fresh proposal. Two providers can still change concurrently after the check.

## Staging release checks

1. Verify fresh installation, self-host replay, RLS, web build and edge tests on the same staging revision. Confirm the selected staging key sees only the tools and calendars it was granted. Prove cross-key access, expired approvals and replay are refused.
2. Start with test accounts and availability only. Check for leaks in suggestions, conflicts and errors. Add read access for synthetic fixtures. Exercise reviewed writes without guests, then test invitation delivery only between the two controlled staging mailboxes. Verify the organizer response and attendee cancellation independently.
3. Check activity totals before and after each batch. Separate deliberate denials from unexpected failures. Stop on any unauthorized success, missing approval, duplicated mutation or unexplained delivery. Verify the provider state before retrying. Clean up by exact fixture ID and disconnect temporary grants.
4. For recovery, disable affected test grants and revoke temporary credentials at the provider. Restore a known-good compatible staging web and edge pair if needed. Keep migrations and user connections intact. A production rollout requires separate review.

The following read-only query groups tool outcomes and latency without selecting accounts, request bodies, titles, contact details or credentials.

```sql
select tool_name, status, count(*) as calls,
       percentile_disc(0.95) within group (order by duration_ms) as p95_ms
from public.activity_log
where created_at >= now() - interval '1 hour'
  and (left(tool_name, 9) = 'calendar_' or tool_name in ('address_book_search', 'contact_resolve'))
group by tool_name, status
order by tool_name, status;
```

## Google consent and privacy review

Record calendar list discovery (`calendar.calendarlist.readonly`), event reading (`calendar.events.readonly`) or reviewed changes (`calendar.events`), and independent People contact lookup (`contacts.readonly`) with the prefix `https://www.googleapis.com/auth/`. Review each consent screen separately from Gmail. Capture the staged disclosure, grant selection, revocation and data deletion flow for the OAuth review owner. Verify public disclosures and the required assessment scope before any broader release.

Availability-only permissions limit the output a key receives. The service may process provider event details to derive busy intervals. Mail excerpts, attendee details and contact matches can be returned to an authorized MCP client. Use synthetic examples in review recordings. Disconnecting removes local grants and pending calendar approvals. It cannot erase provider events or copies already returned to a client.
