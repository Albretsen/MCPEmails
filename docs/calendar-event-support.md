# Calendar events in staging

Connect the account in [calendar settings](https://staging.mcpemails.com/dashboard/calendars), select the calendars visible to the intended key and refresh the MCP client. Use the exact identifiers from `calendar_list`. The provider must already give the connected user access. A local grant cannot elevate provider privileges.

| Capability | Microsoft Graph | Google Calendar | CalDAV |
| --- | --- | --- | --- |
| Timed and all-day events | Yes | Yes | Yes |
| Bounded daily, weekly, monthly and yearly series | Yes, with month-end restrictions | Yes | Yes |
| Weekly days, interval and inclusive end date | Yes | Yes | Yes |
| Skip dates and Norwegian public holidays | No atomic skip list | Yes | Yes |
| Move, edit or cancel one occurrence | Occurrence event ID | Occurrence event ID | Event ID and occurrence ID |
| Change this and subsequent occurrences | Use Outlook | Use Google Calendar | Simple bounded series only |
| Shared calendars | Mounted calendars and an optional delegated default calendar | Visible shared calendars with reader or higher access | Collections exposed by the provider |
| Conference links on creation | Teams on eligible calendars | Meet on eligible calendars | No automatic links |

## Schedule an event

Use `calendar_create` with `calendar_id`, `title`, `start` and `end`. Timed events use ISO timestamps with offsets and an IANA `time_zone` such as `Europe/Oslo`. The default zone is UTC. Use an explicit time zone for recurring meetings to keep local wall times across daylight saving changes. Pick a different time if a later instance would fall in a missing or ambiguous hour.

For a one-day event on 17 May, set `all_day` to true, `start` to `2027-05-17` and `end` to `2027-05-18`. The end is exclusive. Use one to 31 days. Preserve the all-day setting when rescheduling. Supply the calendar's local time zone so conflict checks use the same day boundaries.

Ask the MCP client to schedule “every other Monday and Wednesday at 10 in Oslo for eight occurrences.” The client can supply structured fields or use the bounded English `recurrence_text` pattern in this example.

```json
{
  "calendar_id": "<id from calendar_list>",
  "title": "Project check-in",
  "start": "2027-03-22T10:00:00+01:00",
  "end": "2027-03-22T10:30:00+01:00",
  "time_zone": "Europe/Oslo",
  "recurrence_text": "every other Monday and Wednesday for 8 occurrences"
}
```

The equivalent structured fields are `frequency: "weekly"`, `weekdays: ["MO", "WE"]`, `interval: 2` and `count: 8`. The start must be one of the chosen weekdays. Weeks begin on Monday. Use an interval of 1 to 30 and either a count of 2 to 365 or an inclusive local `until` date such as `2027-06-30`. The series can contain at most 365 dates before exclusions. Other accepted patterns include “every weekday until 2027-06-30” and “monthly for 6 times.” For other phrases or languages, have the client translate the request into structured fields and inspect the preview.

Google and CalDAV accept `exclude_dates` such as `["2027-04-05"]` for matching local start dates. Set `exclude_norwegian_holidays` to true to include matching national public holidays. Skips count toward the original limit and must leave at least one occurrence. No regional, employer or school calendar is implied. For Outlook, cancel specific occurrences separately. Use a monthly date from the 1st through the 28th in Outlook and avoid 29 February for annual events. Google and CalDAV recurrence skips nonexistent month dates.

## Edit meetings and invitations

Use `calendar_events` to find an occurrence. On Microsoft and Google use the returned occurrence’s `event_id` for just that date. To target the entire series, pass `recurrence.series_id` as `event_id`. Check the proposed `change_scope` and the dashboard scope label before approving. Use `calendar_update` for title, description, location or a full replacement guest list. Use `calendar_reschedule` to move it and `calendar_cancel` to remove it. Invitees can use `calendar_rsvp`. For CalDAV, omitting `occurrence_id` selects the series. Moving a whole CalDAV series requires the provider app.

To edit, move or cancel a suffix of a simple CalDAV series, include its exact `occurrence_id` and `future: true`. The selected occurrence counts toward the limit of 32 remaining dates. A move preserves the gaps in calendar days between the original instances. The adapter writes individual exceptions or exclusions in one version-checked PUT. Existing overrides, floating times, duration-based events, complex rules and unbounded series require the provider app. Later bulk edits after creating overrides may require the provider app too. Google and Graph do not support this workflow in a single atomic write.

For Microsoft, enable shared calendar consent and specify the optional delegated mailbox during setup. Select its default calendar explicitly. The signed-in user must already have the required delegated rights. If the mailbox becomes inaccessible, reconnect or review permissions. Personal calendars remain discoverable.

With guests, `conference: "auto"` requests Teams or Meet when the chosen calendar advertises support. Use `"teams"`, `"google_meet"` or `"none"` to make the choice explicit. Change online meeting descriptions in Outlook to preserve Teams joining instructions. Check the saved event for delayed conference links before retrying.

Every change needs a fresh dashboard review followed by `calendar_confirm`. Use only controlled staging mailboxes. A successful write confirms storage. Delivery of invitations, cancellations and replies depends on the provider. Check any returned scheduling warning before retrying.

## Verify locally

Run the calendar tests from the repository root with cached dependencies. These tests use fixtures and simulated HTTP responses.

```sh
deno test --cached-only --no-lock --node-modules-dir=none --allow-read --allow-env supabase/functions/mcp-server/calendar/
```

Provider references include [Microsoft shared calendar access](https://learn.microsoft.com/en-us/graph/outlook-get-shared-events-calendars), [Outlook recurrence patterns](https://learn.microsoft.com/en-us/graph/api/resources/recurrencepattern?view=graph-rest-1.0) and [Google event and calendar concepts](https://developers.google.com/workspace/calendar/api/concepts/events-calendars).

## Guest changes on recurring meetings

For a series edit or cancellation, the guest list shown on the series can differ from the guests on an individual date. Microsoft Graph checks modified occurrences, up to 16, including the organizer. Google Calendar checks active instances of bounded series, up to ten pages of 100 results. Both checks run when the change is proposed and again when it is confirmed.

If the organizer or guest list differs, or the provider cannot return complete information within these limits, the series change stops. Open the affected occurrence and request the change for its own event ID, or manage the series in the provider's calendar. A single occurrence still requires its own review. Adding or removing an invitee may trigger a provider notification.
