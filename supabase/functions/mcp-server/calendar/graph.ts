import {
  type Entry,
  type Input,
  type Provider,
  request,
  requireValid,
  zoned,
} from "./model.ts";
import { outlookAuthority } from "../outlook-graph.ts";

export async function refreshGraph(
  refresh: string,
  write: boolean,
  save: (token: string) => Promise<void>,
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
        scope: "offline_access Calendars." + (write ? "ReadWrite" : "Read"),
      }),
    },
  );
  const token = JSON.parse(text);
  requireValid(token.access_token, "Reconnect Microsoft Calendar.");
  if (token.refresh_token) await save(token.refresh_token);
  return graph(token.access_token);
}
type GraphEvent = {
  id: string;
  subject: string;
  start: { dateTime: string };
  end: { dateTime: string };
  isCancelled: boolean;
  showAs: string;
  isOrganizer: boolean;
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
function entry(e: GraphEvent): Entry {
  const utc = (time: string) =>
    new Date(time.replace(/Z?$/, "Z")).toISOString();
  return {
    event_id: e.id,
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
    dateTime: zoned(v, zone).toPlainDateTime().toString(),
    timeZone: zone,
  });
  const start = a.start ? zoned(a.start, zone) : undefined;
  const days = [
    "monday",
    "tuesday",
    "wednesday",
    "thursday",
    "friday",
    "saturday",
    "sunday",
  ];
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
        ? { daysOfWeek: [days[start.dayOfWeek - 1]], firstDayOfWeek: "monday" }
        : {}),
      ...(["monthly", "yearly"].includes(a.frequency)
        ? { dayOfMonth: start.day }
        : {}),
      ...(a.frequency === "yearly" ? { month: start.month } : {}),
    }
    : undefined;
  return {
    subject: a.title,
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
          type: "numbered",
          startDate: start.toPlainDate().toString(),
          numberOfOccurrences: a.count,
          recurrenceTimeZone: zone,
        },
      }
      : undefined,
  };
}
export function graph(token: string): Provider {
  const base = "https://graph.microsoft.com/v1.0/me/";
  async function call(
    path: string,
    method = "GET",
    data?: unknown,
    etag?: string,
  ) {
    const url = new URL(path, base);
    requireValid(
      url.href.startsWith(base) && !url.username && !url.password,
      "Invalid Microsoft calendar URL.",
    );
    const { text } = await request(url.href, {
      method,
      headers: {
        Authorization: "Bearer " + token,
        Prefer: 'outlook.timezone="UTC", outlook.body-content-type="text"',
        "Content-Type": "application/json",
        ...(etag ? { "If-Match": etag } : {}),
      },
      body: JSON.stringify(data),
    });
    return text ? JSON.parse(text) : {};
  }
  async function pages<T>(path: string) {
    const rows: T[] = [];
    for (let n = 0; path; n++) {
      requireValid(n < 10, "Too many results. Narrow the window.");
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
  const root = (id: string) => "calendars/" + segment(id) + "/";
  const item = (id: string, event: string) =>
    root(id) + "events/" + segment(event);
  return {
    async list() {
      return (await pages<{ id: string; name: string; canEdit: boolean }>(
        "calendars?$top=100",
      )).map((x) => ({ id: x.id, name: x.name, writable: x.canEdit }));
    },
    async events(id, a) {
      return (await pages<GraphEvent>(
        root(id) + "calendarView?" +
          new URLSearchParams({
            startDateTime: a.start!,
            endDateTime: a.end!,
            $top: "100",
          }),
      )).map(entry);
    },
    async get(id, event) {
      return entry(await call(item(id, event)));
    },
    async write(id, action, a, prior) {
      if (action === "create") {
        return {
          event_id: (await call(root(id) + "events", "POST", {
            ...graphBody(a),
            transactionId: crypto.randomUUID(),
          })).id,
        };
      }
      const path = item(id, a.event_id!);
      if (action === "rsvp") {
        await call(
          "events/" + segment(a.event_id!) + "/" +
            (a.response === "tentative" ? "tentativelyAccept" : a.response),
          "POST",
          { sendResponse: true },
          prior?.version,
        );
      } else if (action === "cancel") {
        await call(path, "DELETE", undefined, prior?.version);
      } else await call(path, "PATCH", graphBody(a), prior?.version);
      return { event_id: a.event_id };
    },
  };
}
