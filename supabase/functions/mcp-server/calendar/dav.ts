import ICAL from "npm:ical.js@2.2.1";
import { DOMParser } from "npm:@xmldom/xmldom@0.9.12";
import { Temporal } from "npm:@js-temporal/polyfill@0.5.1";
import {
  type Entry,
  type Input,
  type Provider,
  request,
  requireValid,
  zoned,
} from "./model.ts";

const ns = 'xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav"';
const mail = (v: unknown) =>
  String(v ?? "").replace(/^mailto:/i, "").toLowerCase();
const stamp = (v: string) =>
  new Date(v).toISOString().slice(0, 19).replace(/[-:]/g, "") + "Z";
export function davPath(value: string, origin: string, base = "/") {
  const url = new URL(value, new URL(base, origin));
  requireValid(
    url.origin === origin && !url.username && !url.password && !url.search &&
      !url.hash && !/%(2f|5c|25|00)/i.test(url.pathname),
    "Invalid CalDAV path.",
  );
  return url.pathname;
}
function parseDate(p: ICAL.Property, zone: string) {
  const value = p.getFirstValue() as ICAL.Time;
  if (value.toString().endsWith("Z")) {
    return value.toJSDate().toISOString();
  }
  const tz = String(p.getParameter("tzid") || zone);
  try {
    return Temporal.PlainDateTime.from(value.toString()).toZonedDateTime(tz)
      .toInstant().toString();
  } catch (error) {
    if (value.zone?.component) return value.toJSDate().toISOString();
    throw error;
  }
}
export function parseDav(
  data: string,
  id: string,
  user: string,
  zone = "UTC",
  version?: string,
) {
  const doc = new ICAL.Component(ICAL.parse(data));
  const components = doc.getAllSubcomponents("vevent");
  requireValid(components.length, "Incomplete calendar resource.");
  const entries = components.map((event) => {
    const prop = (k: string) => String(event.getFirstPropertyValue(k) ?? "");
    const start = parseDate(event.getFirstProperty("dtstart")!, zone);
    const endProp = event.getFirstProperty("dtend");
    const all_day =
      (event.getFirstPropertyValue("dtstart") as ICAL.Time).isDate;
    const end = endProp ? parseDate(endProp, zone) : zoned(start, zone).add(
      event.hasProperty("duration")
        ? {
          seconds: (event.getFirstPropertyValue("duration") as ICAL.Duration)
            .toSeconds(),
        }
        : { days: all_day ? 1 : 0 },
    ).toInstant().toString();
    const guests = event.getAllProperties("attendee");
    const organizer = mail(prop("organizer"));
    const response = String(
      guests.find((p) => mail(p.getFirstValue()) === user.toLowerCase())
        ?.getParameter("partstat") ?? "",
    );
    return {
      event_id: id,
      title: prop("summary"),
      start,
      end,
      all_day,
      version,
      busy: prop("transp") !== "TRANSPARENT" &&
        prop("status") !== "CANCELLED" && response !== "DECLINED",
      attendees: guests.map((p) => mail(p.getFirstValue())),
      organizer,
      invitation: !!organizer && organizer !== user.toLowerCase(),
      response,
      description: prop("description"),
      location: prop("location"),
      recurrence: prop("rrule") || prop("recurrence-id") || prop("rdate") ||
        undefined,
    } satisfies Entry;
  });
  return { doc, entries };
}
export function davBody(
  user: string,
  action: string,
  a: Input,
  doc = new ICAL.Component("vcalendar"),
) {
  const create = action === "create";
  if (create) {
    doc.addPropertyWithValue("version", "2.0");
    doc.addPropertyWithValue("prodid", "-//MCPEmails//Calendar//EN");
    doc.addSubcomponent(new ICAL.Component("vevent"));
  }
  const event = doc.getFirstSubcomponent("vevent")!;
  if (create) event.addPropertyWithValue("uid", crypto.randomUUID());
  if (action === "rsvp") {
    const attendee = event.getAllProperties("attendee").find((p) =>
      mail(p.getFirstValue()) === user.toLowerCase()
    );
    requireValid(attendee, "No matching attendee.");
    attendee.setParameter(
      "partstat",
      ({ accept: "ACCEPTED", decline: "DECLINED", tentative: "TENTATIVE" })[
        a.response!
      ],
    );
    attendee.setParameter("rsvp", "FALSE");
  } else {
    event.updatePropertyWithValue(
      "sequence",
      Number(event.getFirstPropertyValue("sequence") ?? 0) + 1,
    );
    for (
      const [key, value] of [["summary", a.title], ["location", a.location], [
        "description",
        a.description,
      ]] as const
    ) {
      if (value !== undefined) event.updatePropertyWithValue(key, value);
    }
    if (a.start) {
      event.removeAllProperties("duration");
      for (const [key, value] of [["dtstart", a.start], ["dtend", a.end!]]) {
        event.removeAllProperties(key);
        const zone = a.time_zone ?? "UTC";
        const local = zoned(value, zone).toPlainDateTime().toString({
          smallestUnit: "second",
        });
        const p = event.addPropertyWithValue(
          key,
          ICAL.Time.fromString(local + (zone === "UTC" ? "Z" : ""), null),
        );
        if (zone !== "UTC") p.setParameter("tzid", zone);
      }
    }
    if (a.frequency) {
      event.addPropertyWithValue(
        "rrule",
        ICAL.Recur.fromString(
          "FREQ=" + a.frequency.toUpperCase() + ";INTERVAL=" +
            (a.interval ?? 1) + ";COUNT=" + a.count,
        ),
      );
    }
    if (a.attendees) {
      event.removeAllProperties("attendee");
      if (a.attendees.length && !event.hasProperty("organizer")) {
        event.addPropertyWithValue("organizer", "mailto:" + user);
      }
      for (const address of a.attendees) {
        const p = event.addPropertyWithValue("attendee", "mailto:" + address);
        p.setParameter("partstat", "NEEDS-ACTION");
        p.setParameter("rsvp", "TRUE");
      }
    }
  }
  event.updatePropertyWithValue(
    "dtstamp",
    ICAL.Time.fromJSDate(new Date(), true),
  );
  return doc.toString() + "\r\n";
}
export function dav(host: string, user: string, password: string): Provider {
  requireValid(
    [
      "cdav.migadu.com",
      "caldav.fastmail.com",
      "caldav.mailbox.org",
      "dav.mailbox.org",
    ].includes(host),
    "Unsupported CalDAV host.",
  );
  const origin = "https://" + host;
  const auth = "Basic " +
    btoa(
      String.fromCharCode(...new TextEncoder().encode(user + ":" + password)),
    );
  const call = (
    path: string,
    method: string,
    headers: Record<string, string> = {},
    body?: string,
  ) =>
    request(origin + davPath(path, origin), {
      method,
      headers: { Authorization: auth, ...headers },
      body,
    });
  async function xml(
    path: string,
    depth: number,
    body: string,
    report = false,
  ) {
    const { text } = await call(
      path,
      report ? "REPORT" : "PROPFIND",
      {
        Depth: String(depth),
        "Content-Type": "application/xml; charset=utf-8",
      },
      report
        ? body
        : "<d:propfind " + ns + "><d:prop>" + body + "</d:prop></d:propfind>",
    );
    requireValid(!/<!DOCTYPE|<!ENTITY/i.test(text), "Unsupported DAV XML.");
    const root = new DOMParser().parseFromString(text, "application/xml");
    requireValid(
      root.documentElement?.localName === "multistatus",
      "Incomplete CalDAV response.",
    );
    return Array.from(root.getElementsByTagNameNS("*", "response")).map(
      (node) => {
        const tag = (name: string) =>
          node.getElementsByTagNameNS("*", name).item(0);
        const get = (name: string) => tag(name)?.textContent?.trim() ?? "";
        requireValid(
          get("href") && (!report || get("calendar-data")),
          "Incomplete CalDAV response.",
        );
        return { path: davPath(get("href"), origin, path), tag, get };
      },
    );
  }
  async function load(cal: string, id: string) {
    requireValid(
      id.startsWith(cal) && davPath(id, origin) === id &&
        !id.slice(cal.length).includes("/") && id !== cal,
      "Invalid event id.",
    );
    const { text, headers } = await call(id, "GET");
    const resource = parseDav(
      text,
      id,
      user,
      "UTC",
      headers.get("etag") ?? undefined,
    );
    requireValid(
      resource.entries.length === 1,
      "Edit series with exceptions in your calendar app.",
    );
    return resource;
  }
  return {
    async list() {
      const principal = (await xml("/", 0, "<d:current-user-principal/>"))[0]
        ?.get("current-user-principal");
      requireValid(principal, "Cannot discover CalDAV principal.");
      const home =
        (await xml(davPath(principal, origin), 0, "<c:calendar-home-set/>"))[0]
          ?.get("calendar-home-set");
      requireValid(home, "Cannot discover calendar home.");
      return (await xml(
        davPath(home, origin),
        1,
        "<d:displayname/><d:resourcetype/>",
      )).filter((x) => x.tag("calendar")).map((x) => ({
        id: x.path.replace(/\/?$/, "/"),
        name: x.get("displayname") || x.path,
      }));
    },
    async events(cal, a) {
      const window = 'start="' + stamp(a.start!) + '" end="' + stamp(a.end!) +
        '"';
      const rows = await xml(
        cal,
        1,
        "<c:calendar-query " + ns +
          "><d:prop><d:getetag/><c:calendar-data><c:expand " + window +
          '/></c:calendar-data></d:prop><c:filter><c:comp-filter name="VCALENDAR"><c:comp-filter name="VEVENT"><c:time-range ' +
          window +
          "/></c:comp-filter></c:comp-filter></c:filter></c:calendar-query>",
        true,
      );
      return rows.flatMap((row) => {
        const { entries, doc } = parseDav(
          row.get("calendar-data"),
          row.path,
          user,
          a.time_zone,
          row.get("getetag"),
        );
        requireValid(
          !doc.getAllSubcomponents("vevent").some((e) =>
            e.hasProperty("rrule") || e.hasProperty("rdate")
          ),
          "Server did not expand recurrence. Availability is unknown.",
        );
        return entries;
      });
    },
    async get(cal, id) {
      return (await load(cal, id)).entries[0];
    },
    async write(cal, action, a, prior) {
      const id = a.event_id ?? cal + crypto.randomUUID() + ".ics";
      const doc = prior ? (await load(cal, id)).doc : undefined;
      const condition: Record<string, string> = prior
        ? { "If-Match": prior.version! }
        : { "If-None-Match": "*" };
      if (action === "cancel") await call(id, "DELETE", condition);
      else {await call(id, "PUT", {
          ...condition,
          "Content-Type": "text/calendar; charset=utf-8",
        }, davBody(user, action, a, doc));}
      return { event_id: id };
    },
  };
}
