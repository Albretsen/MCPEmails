import { checkProviderEvent, googleRules } from "./recurrence.ts";
import { googleConnectionsClient } from "../google-connections-client.ts";
import { Temporal } from "npm:@js-temporal/polyfill@0.5.1";
import {
  CalendarError,
  type Entry,
  type Input,
  type Provider,
  request,
  requireValid,
  zoned,
} from "./model.ts";

const API = "https://www.googleapis.com/calendar/v3/";
const TOKEN = "https://oauth2.googleapis.com/token";

// Calendar consent is separate from the Gmail connection. Never fall back to a mailbox token.
export async function refreshGoogle(
  refresh: string,
  write: boolean,
  save: (refresh: string) => Promise<void>,
): Promise<Provider> {
  const client = googleConnectionsClient((name) => Deno.env.get(name));
  requireValid(client && refresh, "Reconnect Google Calendar.");
  const { text } = await request(TOKEN, {
    method: "POST",
    body: new URLSearchParams({
      client_id: client.id,
      client_secret: client.secret,
      grant_type: "refresh_token",
      refresh_token: refresh,
    }),
  });
  const tokens = JSON.parse(text);
  requireValid(
    typeof tokens.access_token === "string" && tokens.access_token,
    "Reconnect Google Calendar.",
  );
  if (tokens.refresh_token && tokens.refresh_token !== refresh) {
    await save(tokens.refresh_token);
  }
  return google(tokens.access_token, write);
}

type Calendar = {
  id: string;
  summary: string;
  summaryOverride?: string;
  timeZone?: string;
  accessRole: string;
  conferenceProperties?: { allowedConferenceSolutionTypes?: string[] };
};
type Guest = {
  email?: string;
  self?: boolean;
  responseStatus?: string;
  organizer?: boolean;
  optional?: boolean;
  comment?: string;
  additionalGuests?: number;
  resource?: boolean;
  displayName?: string;
};
type When = { dateTime?: string; date?: string; timeZone?: string };
type Event = {
  id: string;
  etag: string;
  iCalUID?: string;
  status?: string;
  transparency?: string;
  start: When;
  end: When;
  organizer?: { email?: string; self?: boolean };
  summary?: string;
  location?: string;
  description?: string;
  attendees?: Guest[];
  attendeesOmitted?: boolean;
  guestsCanSeeOtherGuests?: boolean;
  recurringEventId?: string;
  recurrence?: string[];
  originalStartTime?: When;
  hangoutLink?: string;
  conferenceData?: {
    entryPoints?: { entryPointType: string; uri: string }[];
    createRequest?: { status?: { statusCode?: string } };
  };
};

function instant(value: When, zone: string) {
  const tz = value.timeZone ?? zone;
  if (value.dateTime && /(?:Z|[+-]\d\d:\d\d)$/i.test(value.dateTime)) {
    return Temporal.Instant.from(value.dateTime).toString();
  }
  const local = value.dateTime ?? value.date;
  requireValid(local, "Google returned an event with incomplete dates.");
  // All-day dates have an exclusive end in the calendar's zone. Midnight
  // can be 23 or 25 hours from the previous midnight.
  return Temporal.PlainDateTime.from(local).toZonedDateTime(tz).toInstant()
    .toString();
}
function joinLink(event: Event) {
  const url = event.hangoutLink ??
    event.conferenceData?.entryPoints?.find((p) => p.entryPointType === "video")
      ?.uri;
  if (url && /^https:\/\/meet\.google\.com\//i.test(url)) return url;
}
function entry(event: Event, zone: string): Entry {
  const self = event.attendees?.find((a) => a.self);
  return {
    event_id: event.id,
    uid: event.iCalUID,
    title: event.summary ?? "",
    start: instant(event.start, zone),
    end: instant(event.end, zone),
    time_zone: event.start.timeZone ?? zone,
    busy: event.status !== "cancelled" &&
      event.transparency !== "transparent" &&
      self?.responseStatus !== "declined",
    all_day: !!event.start.date,
    // Keep Google's local dates for review. Availability still needs instants.
    all_day_dates: event.start.date && event.end.date
      ? { start: event.start.date, end: event.end.date }
      : undefined,
    attendees: (event.attendees ?? []).flatMap((a) =>
      a.self || !a.email ? [] : [a.email]
    ),
    organizer: event.organizer?.email,
    invitation: !event.organizer?.self,
    response: self?.responseStatus,
    location: event.location,
    description: event.description,
    version: event.etag,
    join_url: joinLink(event),
    recurrence: event.recurringEventId
      ? {
        series_id: event.recurringEventId,
        original_start: event.originalStartTime,
      }
      : event.recurrence,
  };
}

// PATCH replaces whole arrays. Preserve existing guest roles and RSVPs when
// editing the guest list, including a calendar owner's own entry when present.
function guests(addresses: string[], existing: Guest[]) {
  const previous = new Map(existing.map((a) => [a.email?.toLowerCase(), a]));
  const result = existing.filter((a) => a.self);
  for (const email of addresses) {
    const guest = previous.get(email.toLowerCase());
    if (!guest?.self) result.push(guest ?? { email });
  }
  return result;
}
function body(a: Input, existing: Guest[]) {
  const zone = a.time_zone ?? "UTC";
  const when = (v: string) =>
    a.all_day ? { date: v } : ({
      dateTime: zoned(v, zone).toInstant().toString(),
      timeZone: zone,
    });
  return {
    summary: a.title,
    location: a.location,
    description: a.description,
    start: a.start && when(a.start),
    end: a.end && when(a.end),
    attendees: a.attendees && guests(a.attendees, existing),
    recurrence: a.frequency ? googleRules(a) : undefined,
    ...(a.conference === "google_meet"
      ? {
        conferenceData: {
          createRequest: {
            requestId: crypto.randomUUID(),
            conferenceSolutionKey: { type: "hangoutsMeet" },
          },
        },
      }
      : {}),
  };
}

function completeGuests(event: Event) {
  requireValid(
    (event.attendeesOmitted === undefined ||
      event.attendeesOmitted === false) &&
      (event.attendees === undefined || Array.isArray(event.attendees)) &&
      (event.organizer?.self === true ||
        event.guestsCanSeeOtherGuests === undefined ||
        event.guestsCanSeeOtherGuests === true) &&
      (event.organizer?.self === undefined ||
        typeof event.organizer.self === "boolean") &&
      (event.attendees ?? []).every((a) =>
        typeof a?.email === "string" && a.email.trim() &&
        (a.self === undefined || typeof a.self === "boolean")
      ) &&
      (event.attendees ?? []).filter((a) => a.self).length <= 1,
    "Google did not return the complete guest list.",
  );
}

// An exception may have its own guests even when the master ETag is unchanged.
// Ignore RSVP state and ordering, but preserve identity and self/organizer roles.
function identities(event: Event) {
  requireValid(
    typeof event.organizer?.email === "string" && event.organizer.email.trim(),
    "Cannot verify the organizer of the Google series and its guests.",
  );
  return JSON.stringify([
    event.organizer.email.toLowerCase(),
    event.organizer.self === true,
    (event.attendees ?? []).map((a) =>
      JSON.stringify([a.email!.toLowerCase(), a.self === true])
    ).sort(),
  ]);
}

export function google(token: string, write: boolean): Provider {
  const zones = new Map<string, string>();
  // Provider objects are request-scoped. Keep attendee metadata off the model
  // response and re-read it with get() before a confirmed conditional write.
  let current: { calendar: string; event: Event } | undefined;
  async function call<T>(
    path: string,
    query: Record<string, string> = {},
    method = "GET",
    data?: unknown,
    etag?: string,
  ): Promise<T> {
    const url = new URL(API + path);
    url.search = new URLSearchParams(query).toString();
    const { text } = await request(url.href, {
      method,
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
        ...(etag ? { "If-Match": etag } : {}),
      },
      body: JSON.stringify(data),
    });
    return JSON.parse(text || "{}");
  }
  async function pages<T>(path: string, params: Record<string, string>) {
    const rows: T[] = [];
    let pageToken: string | undefined;
    let zone: string | undefined;
    for (let page = 0; page < 10; page++) {
      const result = await call<
        { items?: T[]; nextPageToken?: string; timeZone?: string }
      >(path, {
        ...params,
        maxResults: "100",
        ...(pageToken ? { pageToken } : {}),
      });
      rows.push(...(result.items ?? []));
      zone ??= result.timeZone;
      pageToken = result.nextPageToken;
      if (!pageToken) return { rows, zone };
    }
    throw new CalendarError("Too many Google results. Narrow the time window.");
  }
  function segment(value: string) {
    requireValid(
      value && value !== "." && value !== ".." && !/[\/\\\r\n]/.test(value),
      "Invalid Google calendar id.",
    );
    return encodeURIComponent(value);
  }
  const events = (calendar: string) =>
    "calendars/" + segment(calendar) + "/events";
  const item = (calendar: string, id: string) =>
    events(calendar) + "/" + segment(id);
  // get() runs at proposal and again at confirmation. Inspect every active
  // instance without time bounds, including exceptions moved outside the rule.
  // https://developers.google.com/workspace/calendar/api/v3/reference/events/instances
  async function verifySeries(calendar: string, master: Event) {
    const unavailable =
      "Cannot verify all Google series guests. Edit one occurrence or use Google Calendar.";
    const rules = master.recurrence;
    requireValid(
      !master.recurringEventId && Array.isArray(rules) && rules.length &&
        rules.some((r) => /^R(?:RULE|DATE)[:;]/i.test(r)) &&
        rules.every((r) =>
          /^(?:EXDATE|RDATE)[:;]/i.test(r) ||
          (/^RRULE:/i.test(r) &&
            /[:;](?:COUNT=[1-9]\d*|UNTIL=\d{8}(?:T\d{6}Z?)?)(?:;|$)/i.test(r))
        ),
      unavailable,
    );
    const expected = identities(master);
    const seen = new Set<string>();
    const tokens = new Set<string>();
    let pageToken: string | undefined;
    for (let page = 0; page < 10; page++) {
      const result = await call<{ items: Event[]; nextPageToken?: string }>(
        item(calendar, master.id) + "/instances",
        {
          maxResults: "100",
          showDeleted: "false",
          fields:
            "nextPageToken,items(id,status,recurringEventId,organizer(email,self),attendees(email,self),attendeesOmitted,guestsCanSeeOtherGuests)",
          ...(pageToken ? { pageToken } : {}),
        },
      );
      requireValid(
        Array.isArray(result?.items) && result.items.length <= 100,
        unavailable,
      );
      for (const instance of result.items) {
        requireValid(
          instance?.recurringEventId === master.id &&
            typeof instance.id === "string" && instance.id &&
            instance.id !== master.id,
          unavailable,
        );
        // Cancelled tombstones have no active guest list.
        if (instance.status === "cancelled") continue;
        completeGuests(instance);
        requireValid(
          !seen.has(instance.id) && identities(instance) === expected,
          unavailable,
        );
        seen.add(instance.id);
      }
      pageToken = result.nextPageToken;
      if (pageToken === undefined) {
        requireValid(seen.size, unavailable);
        return;
      }
      requireValid(
        typeof pageToken === "string" && pageToken.trim() &&
          !tokens.has(pageToken),
        unavailable,
      );
      tokens.add(pageToken);
    }
    throw new CalendarError(unavailable);
  }
  return {
    async list() {
      const { rows } = await pages<Calendar>("users/me/calendarList", {
        minAccessRole: "reader",
      });
      return rows.map((c) => {
        if (c.timeZone) zones.set(c.id, c.timeZone);
        return {
          id: c.id,
          name: c.summaryOverride || c.summary,
          writable: write && ["owner", "writer"].includes(c.accessRole),
          conference:
            c.conferenceProperties?.allowedConferenceSolutionTypes?.includes(
                "hangoutsMeet",
              )
              ? "google_meet" as const
              : undefined,
        };
      });
    },
    async events(calendar, a) {
      const { rows, zone } = await pages<Event>(events(calendar), {
        timeMin: zoned(a.start!).toInstant().toString(),
        timeMax: zoned(a.end!).toInstant().toString(),
        singleEvents: "true",
        orderBy: "startTime",
        showDeleted: "false",
      });
      return rows.filter((e) => e.status !== "cancelled").map((e) =>
        entry(e, zone ?? zones.get(calendar) ?? "UTC")
      );
    },
    async get(calendar, id, occurrence) {
      current = undefined;
      requireValid(
        !occurrence,
        "Use the Google occurrence event_id from calendar_events.",
      );
      const event = await call<Event>(item(calendar, id));
      requireValid(
        event.id === id && event.status !== "cancelled",
        "Google event is no longer available.",
      );
      completeGuests(event);
      if (write && event.recurrence !== undefined) {
        await verifySeries(calendar, event);
      }
      current = { calendar, event };
      return entry(event, zones.get(calendar) ?? "UTC");
    },
    async write(calendar, action, a, prior) {
      checkProviderEvent("google", action, a, prior);
      requireValid(write, "Read-only Google connection.");
      requireValid(
        !a.occurrence_id,
        "Use the Google occurrence event_id from calendar_events.",
      );
      // Google can notify guests independently of the email transport.
      // Use the same staging recipient guard as the review service.
      const recipients = [...(a.attendees ?? []), ...(prior?.attendees ?? [])];
      if (prior?.invitation) {
        requireValid(prior.organizer, "No Google organizer available.");
        recipients.push(prior.organizer);
      }
      requireValid(
        recipients.every((email) =>
          /^staging-[ab]@mcpemails\.com$/i.test(email)
        ),
        "Staging permits only controlled recipients.",
      );
      const sendUpdates = recipients.length ? "all" : "none";
      const query = { sendUpdates, conferenceDataVersion: "1" };
      const delivery = recipients.length
        ? {
          notification: "unconfirmed",
          message:
            "Google accepted the change. Delivery to participants is unconfirmed.",
        }
        : {};
      if (action === "create") {
        const created = await call<Event>(
          events(calendar),
          query,
          "POST",
          body(a, []),
        );
        requireValid(created.id, "Check Google Calendar before retrying.");
        const link = joinLink(created);
        const status = created.conferenceData?.createRequest?.status
          ?.statusCode;
        return {
          event_id: created.id,
          ...delivery,
          join_url: link,
          ...(a.conference === "google_meet" && !link
            ? {
              warning: status === "pending"
                ? "Google created the event and is generating the Meet link. Read the event again shortly."
                : "Google created the event without a Meet link. Check the event before retrying.",
            }
            : {}),
        };
      }
      requireValid(
        current && current.calendar === calendar && a.event_id &&
          current.event.id === a.event_id && prior?.version &&
          current.event.etag === prior.version,
        "Google event changed. Request a new review.",
      );
      const path = item(calendar, a.event_id);
      const existing = current.event.attendees ?? [];
      if (action === "rsvp") {
        const self = existing.find((a) => a.self);
        requireValid(
          prior.invitation && self?.email && a.response,
          "No matching Google invitation.",
        );
        const responseStatus =
          ({ accept: "accepted", tentative: "tentative", decline: "declined" })[
            a.response
          ];
        await call(path, query, "PATCH", {
          attendeesOmitted: true,
          attendees: [{ email: self.email, responseStatus }],
        }, prior.version);
      } else {
        requireValid(
          current.event.organizer?.self,
          "Only organizers can edit Google meetings.",
        );
        if (action === "cancel") {
          await call(path, { sendUpdates }, "DELETE", undefined, prior.version);
        } else {
          await call(
            path,
            query,
            "PATCH",
            body(a, existing),
            prior.version,
          );
        }
      }
      return { event_id: a.event_id, ...delivery };
    },
  };
}
