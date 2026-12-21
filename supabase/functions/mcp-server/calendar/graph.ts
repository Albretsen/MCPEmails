import { checkProviderEvent, eventTime } from "./recurrence.ts";
import { weekdayNames, weekdays } from "./recurrence-schema.ts";
import {
  type Entry,
  type Input,
  type Provider,
  request,
  requireValid,
} from "./model.ts";
import { outlookAuthority } from "../outlook-graph.ts";

export async function refreshGraph(
  refresh: string,
  write: boolean,
  save: (token: string) => Promise<void>,
  shared = false,
  delegate?: string,
) {
  const tenant = outlookAuthority(Deno.env.get("OUTLOOK_TENANT_ID"));
  const { text } = await request(
    "https://login.microsoftonline.com/" + tenant + "/oauth2/v2.0/token",
    {
      method: "POST",
      body: new URLSearchParams({
        client_id: Deno.env.get("OUTLOOK_CLIENT_ID")!,
        client_secret: Deno.env.get("OUTLOOK_CLIENT_SECRET")!,
        refresh_token: refresh,
        grant_type: "refresh_token",
        scope: "offline_access Calendars." + (write ? "ReadWrite" : "Read") +
          (shared ? ".Shared" : ""),
      }),
    },
  );
  const token = JSON.parse(text);
  // A successful token response may still have lost the requested permission.
  // Never save a replacement or expose a delegate under reduced consent.
  // Microsoft can omit scope or qualify Graph permissions with the resource.
  const granted = typeof token?.scope === "string"
    ? token.scope.split(/\s+/).map((s: string) =>
      s.replace(/^https:\/\/graph\.microsoft\.com\//i, "")
    )
    : [];
  requireValid(
    typeof token?.access_token === "string" && token.access_token &&
      (token.scope === undefined || granted.some((scope: string) => {
        const permission = /^Calendars\.(Read|ReadWrite)(\.Shared)?$/.exec(
          scope,
        );
        return permission && (!write || permission[1] === "ReadWrite") &&
          (!shared || permission[2]);
      })),
    "Reconnect Microsoft Calendar.",
    "access",
  );
  if (token.refresh_token) await save(token.refresh_token);
  return graph(token.access_token, shared ? delegate : undefined);
}
type GraphEvent = {
  id: string;
  subject: string;
  iCalUId?: string;
  isOnlineMeeting?: boolean;
  onlineMeeting?: { joinUrl?: string } | null;
  start: { dateTime: string };
  end: { dateTime: string };
  isCancelled: boolean;
  showAs: string;
  isOrganizer: boolean;
  hideAttendees?: boolean;
  "attendees@odata.nextLink"?: string;
  "attendees@odata.count"?: number;
  isAllDay: boolean;
  attendees: { emailAddress: { address: string } }[];
  organizer?: { emailAddress: { address: string } };
  location?: { displayName: string };
  bodyPreview?: string;
  recurrence?: unknown;
  type: string;
  seriesMasterId?: string;
  responseStatus?: { response: string };
  "@odata.etag": string;
};
type ExpandedMaster = GraphEvent & {
  exceptionOccurrences?: GraphEvent[];
  "exceptionOccurrences@odata.nextLink"?: string;
  "exceptionOccurrences@odata.count"?: number;
  "@odata.nextLink"?: string;
};

function completeGuests(e: GraphEvent) {
  return typeof e.isOrganizer === "boolean" &&
    (e.isOrganizer || !e.hideAttendees) &&
    e["attendees@odata.nextLink"] === undefined &&
    Array.isArray(e.attendees) &&
    (e["attendees@odata.count"] === undefined ||
      e["attendees@odata.count"] === e.attendees.length) &&
    e.attendees.every((a) =>
      typeof a?.emailAddress?.address === "string" &&
      a.emailAddress.address.trim()
    );
}

// A series change can notify each modified instance separately. Graph's
// exceptionOccurrences needs both $select and $expand on a master GET.
// Do not infer completeness from instances in an arbitrary date window.
// https://learn.microsoft.com/graph/api/event-get?view=graph-rest-1.0
function checkSeriesGuests(master: GraphEvent, expanded: ExpandedMaster) {
  const incomplete =
    "Microsoft did not return a complete series guest list. Edit one occurrence or use Outlook.";
  const rows = expanded?.exceptionOccurrences;
  requireValid(
    expanded?.id === master.id && expanded.type === "seriesMaster" &&
      master["@odata.etag"] &&
      expanded["@odata.etag"] === master["@odata.etag"] &&
      expanded["@odata.nextLink"] === undefined &&
      expanded["exceptionOccurrences@odata.nextLink"] === undefined &&
      Array.isArray(rows) && rows.length <= 16 &&
      (expanded["exceptionOccurrences@odata.count"] === undefined ||
        expanded["exceptionOccurrences@odata.count"] === rows.length),
    incomplete,
  );
  const identity = (event: GraphEvent) => {
    const organizer = event.organizer?.emailAddress?.address;
    requireValid(
      completeGuests(event) && typeof organizer === "string" &&
        organizer.trim(),
      incomplete,
    );
    return JSON.stringify([
      event.isOrganizer,
      organizer.toLowerCase(),
      event.attendees.map((a) => a.emailAddress.address.toLowerCase()).sort(),
    ]);
  };
  const expected = identity(master);
  requireValid(identity(expanded) === expected, incomplete);
  const seen = new Set([master.id]);
  for (const exception of rows) {
    requireValid(
      typeof exception?.id === "string" && exception.id.trim() &&
        !seen.has(exception.id) &&
        exception.type === "exception" &&
        exception.seriesMasterId === master.id && !exception.isCancelled,
      incomplete,
    );
    seen.add(exception.id);
    requireValid(
      identity(exception) === expected,
      "An Outlook exception has different participants. Edit one occurrence or use Outlook.",
    );
  }
}

// Only advertise provider-hosted Teams URLs. Event bodies and arbitrary
// conference strings are untrusted and must never be promoted to join links.
function teamsLink(url?: string) {
  if (
    url &&
    /^https:\/\/teams\.(?:microsoft\.com|live\.com)\/[^\s\\]+$/i.test(url)
  ) return url;
}
function entry(e: GraphEvent): Entry {
  const utc = (time: string) =>
    new Date(time.replace(/Z?$/, "Z")).toISOString();
  return {
    // CalendarView returns a separate id for each occurrence or exception.
    // Keep that id for writes. seriesMasterId is metadata only.
    event_id: e.id,
    uid: e.iCalUId,
    join_url: teamsLink(e.onlineMeeting?.joinUrl),
    title: e.subject,
    start: utc(e.start.dateTime),
    end: utc(e.end.dateTime),
    all_day: e.isAllDay,
    busy: !e.isCancelled && e.showAs !== "free" &&
      e.responseStatus?.response !== "declined",
    attendees: e.attendees.map((x) => x.emailAddress.address),
    organizer: e.organizer?.emailAddress.address,
    location: e.location?.displayName,
    description: e.bodyPreview,
    invitation: !e.isOrganizer,
    response: e.responseStatus?.response,
    recurrence: e.recurrence ??
      (e.seriesMasterId
        ? { series_id: e.seriesMasterId, type: e.type }
        : undefined),
    version: e["@odata.etag"],
  };
}
export function graphBody(a: Input) {
  const zone = a.time_zone ?? "UTC";
  const local = (v: string) => ({
    dateTime: eventTime(v, a).toPlainDateTime().toString(),
    timeZone: zone,
  });
  const start = a.start ? eventTime(a.start, a) : undefined;
  const pattern = start && a.frequency
    ? {
      type: ({
        daily: "daily",
        weekly: "weekly",
        monthly: "absoluteMonthly",
        yearly: "absoluteYearly",
      })[a.frequency],
      interval: a.interval ?? 1,
      ...(a.frequency === "weekly"
        ? {
          daysOfWeek:
            a.weekdays?.map((day) => weekdayNames[weekdays.indexOf(day)]) ??
              [weekdayNames[start.dayOfWeek - 1]],
          firstDayOfWeek: "monday",
        }
        : {}),
      ...(["monthly", "yearly"].includes(a.frequency)
        ? { dayOfMonth: start.day }
        : {}),
      ...(a.frequency === "yearly" ? { month: start.month } : {}),
    }
    : undefined;
  return {
    subject: a.title,
    ...(a.all_day ? { isAllDay: true } : {}),
    ...(a.conference === "teams"
      ? { isOnlineMeeting: true, onlineMeetingProvider: "teamsForBusiness" }
      : {}),
    start: a.start && local(a.start),
    end: a.end && local(a.end),
    location: a.location === undefined
      ? undefined
      : { displayName: a.location },
    body: a.description === undefined
      ? undefined
      : { contentType: "text", content: a.description },
    attendees: a.attendees?.map((address) => ({
      type: "required",
      emailAddress: { address },
    })),
    recurrence: pattern && start
      ? {
        pattern,
        range: {
          type: a.until ? "endDate" : "numbered",
          endDate: a.until,
          numberOfOccurrences: a.count,
          startDate: start.toPlainDate().toString(),
          recurrenceTimeZone: zone,
        },
      }
      : undefined,
  };
}
export function graph(token: string, delegate?: string): Provider {
  if (delegate !== undefined) {
    requireValid(
      typeof delegate === "string" &&
        /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(delegate) &&
        delegate.length <= 254,
      "Invalid delegated mailbox.",
    );
  }
  const base = "https://graph.microsoft.com/v1.0/";
  const delegated = delegate
    ? "users/" + encodeURIComponent(delegate.toLowerCase()) + "/"
    : undefined;
  const delegateId = delegate
    ? "delegated:" + delegate.toLowerCase()
    : undefined;
  async function call(
    path: string,
    method = "GET",
    data?: unknown,
    etag?: string,
    optional = false,
  ) {
    const url = new URL(path, base);
    requireValid(
      (url.href.startsWith(base + "me/") ||
        (delegated && url.href.startsWith(base + delegated))) &&
        !url.username && !url.password && !url.hash,
      "Invalid Microsoft calendar URL.",
    );
    const { text } = await request(
      url.href,
      {
        method,
        headers: {
          Authorization: "Bearer " + token,
          Prefer: 'outlook.timezone="UTC", outlook.body-content-type="text"',
          "Content-Type": "application/json",
          ...(etag ? { "If-Match": etag } : {}),
        },
        body: JSON.stringify(data),
      },
      optional
        ? async (url, init) => {
          const response = await fetch(url, init);
          if ([403, 404].includes(response.status)) {
            await response.body?.cancel();
            return Response.json(null);
          }
          return response;
        }
        : fetch,
    );
    return text ? JSON.parse(text) : {};
  }
  async function pages<T>(path: string) {
    const rows: T[] = [];
    const first = new URL(path, base);
    for (let n = 0; path; n++) {
      requireValid(n < 10, "Too many results. Narrow the window.");
      requireValid(
        new URL(path, base).pathname === first.pathname,
        "Unexpected Microsoft page location.",
      );
      const page = await call(path);
      rows.push(...page.value);
      path = page["@odata.nextLink"];
    }
    return rows;
  }
  const segment = (id: string) => {
    requireValid(/^[a-z0-9_+=/-]+$/i.test(id), "Invalid Graph id.");
    return encodeURIComponent(id);
  };
  const root = (id: string) =>
    delegated && id === delegateId
      ? delegated + "calendar/"
      : "me/calendars/" + segment(id) + "/";
  const item = (id: string, event: string) =>
    root(id) + "events/" + segment(event);
  return {
    async list() {
      type Calendar = {
        id: string;
        name: string;
        canEdit: boolean;
        allowedOnlineMeetingProviders?: string[];
        owner?: { address?: string };
      };
      const fields =
        "$select=id,name,canEdit,allowedOnlineMeetingProviders,owner";
      const calendars = await pages<Calendar>(
        "me/calendars?$top=100&" + fields,
      );
      if (delegated && delegateId) {
        const calendar: Calendar | null = await call(
          delegated + "calendar?" + fields,
          "GET",
          undefined,
          undefined,
          true,
        );
        if (calendar?.id) calendars.push({ ...calendar, id: delegateId });
      }
      return calendars.map((x) => ({
        id: x.id,
        name: x.name,
        writable: x.canEdit === true,
        ...(x.owner?.address ? { owner: x.owner.address } : {}),
        ...(x.id === delegateId ? { delegated: true } : {}),
        conference:
          x.allowedOnlineMeetingProviders?.includes("teamsForBusiness")
            ? "teams" as const
            : undefined,
      }));
    },
    async events(id, a) {
      return (await pages<GraphEvent>(
        (delegated && id === delegateId ? delegated : root(id)) +
          "calendarView?" +
          new URLSearchParams({
            startDateTime: a.start!,
            endDateTime: a.end!,
            $top: "100",
          }),
      )).map(entry);
    },
    async get(id, event, occurrence) {
      requireValid(
        !occurrence,
        "Use the Microsoft occurrence event_id from calendar_events.",
      );
      const current: GraphEvent = await call(item(id, event));
      requireValid(
        current.id === event && completeGuests(current),
        "Microsoft did not return an unambiguous guest list.",
      );
      // Only a confirmed single instance can use the pilot notification
      // policy. Missing series metadata must never look like a one-off.
      requireValid(
        (current.type === "singleInstance" && !current.recurrence &&
          !current.seriesMasterId) ||
          (current.type === "seriesMaster" && current.recurrence &&
            !current.seriesMasterId) ||
          (["occurrence", "exception"].includes(current.type) &&
            current.seriesMasterId),
        "Microsoft did not return the event's recurrence scope. Use Outlook.",
      );
      if (current.type === "seriesMaster") {
        const fields =
          "id,type,seriesMasterId,isCancelled,organizer,isOrganizer,hideAttendees,attendees,exceptionOccurrences";
        const expanded = await call(
          item(id, event) + "?$select=" + fields +
            "&$expand=exceptionOccurrences",
        );
        checkSeriesGuests(current, expanded);
      }
      return entry(current);
    },
    async write(id, action, a, prior) {
      checkProviderEvent("graph", action, a, prior);
      const delivery =
        a.attendees?.length || prior?.attendees.length || action === "rsvp"
          ? {
            notification: "unconfirmed",
            message:
              "Microsoft accepted the change. Delivery to participants is unconfirmed.",
          }
          : {};
      if (action === "create") {
        const created: GraphEvent = await call(root(id) + "events", "POST", {
          ...graphBody(a),
          transactionId: crypto.randomUUID(),
        });
        return {
          event_id: created.id,
          ...delivery,
          join_url: teamsLink(created.onlineMeeting?.joinUrl),
          ...(a.conference === "teams" &&
              !teamsLink(created.onlineMeeting?.joinUrl)
            ? {
              warning:
                "Microsoft created the event without returning a join link. Check the event before retrying.",
            }
            : {}),
        };
      }
      requireValid(
        !a.occurrence_id,
        "Use the Microsoft occurrence event_id from calendar_events.",
      );
      const path = item(id, a.event_id!);
      if (action === "rsvp") {
        await call(
          (delegated && id === delegateId ? delegated : "me/") + "events/" +
            segment(a.event_id!) + "/" +
            (a.response === "tentative" ? "tentativelyAccept" : a.response),
          "POST",
          { sendResponse: true },
          prior?.version,
        );
      } else if (action === "cancel") {
        await call(path, "DELETE", undefined, prior?.version);
      } else await call(path, "PATCH", graphBody(a), prior?.version);
      return { event_id: a.event_id, ...delivery };
    },
  };
}
