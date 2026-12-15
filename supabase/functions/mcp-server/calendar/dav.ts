import {
  checkProviderEvent,
  expandEvent,
  normalizeEvent,
  plain,
  rule,
  skips,
} from "./recurrence.ts";
import { davRoot, davUrl, pinnedDav, sendDav } from "./dav-transport.ts";
import ICAL from "npm:ical.js@2.2.1";
import {
  DOMParser,
  type Element as DavElement,
} from "npm:@xmldom/xmldom@0.9.12";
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
// Zoho EU can omit calendar-data on REPORT. A successful empty collection
// row is metadata. A successful etag-only member MUST be read separately.
function zohoTag(value: string) {
  // Observed Zoho versions are bare decimal timestamps. Also accept one
  // strong quoted tag, never a wildcard, weak tag or a list of conditions.
  return /^(?:[0-9]{1,32}|"[!#-~]{1,256}")$/.test(value);
}

function zohoReportRow(node: DavElement, collection: URL) {
  const child = (parent: DavElement, name: string) =>
    Array.from(parent.children).find((el) =>
      el.namespaceURI === "DAV:" && el.localName === name
    );
  const href = child(node, "href");
  const stat = child(node, "propstat");
  if (
    node.namespaceURI !== "DAV:" || node.children.length !== 2 ||
    !href || href.children.length || !stat || stat.children.length !== 2
  ) return;
  const prop = child(stat, "prop");
  const status = child(stat, "status");
  const path = href.textContent?.trim();
  if (
    !path || !prop || !status || status.children.length ||
    !/^HTTP\/1\.[01] 200(?: OK)?$/i.test(status.textContent?.trim() ?? "")
  ) return;
  if (path === collection.pathname || path === collection.href) {
    if (prop.childNodes.length === 0) return "collection";
    return;
  }
  const tag = child(prop, "getetag");
  if (
    !tag || tag.children.length || prop.children.length !== 1 ||
    !zohoTag(tag.textContent?.trim() ?? "")
  ) return;
  const member = davUrl(path, collection, collection);
  if (
    (path === member.pathname || path === member.href) &&
    member.pathname.startsWith(collection.pathname) &&
    /^[a-zA-Z0-9_@.+-]{1,512}\.ics$/.test(
      member.pathname.slice(collection.pathname.length),
    )
  ) return "member";
}

export function davPath(value: string, origin: string, base = "/") {
  const root = new URL(origin);
  return davUrl(value, root, new URL(base, root)).pathname;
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
    const recurrence = event.getFirstProperty("recurrence-id");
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
    const status = String(
      event.getFirstProperty("organizer")?.getParameter("schedule-status") ??
        "",
    );
    return {
      schedule_status: /^\d\.\d{1,3}$/.test(status) ? status : undefined,
      event_id: id,
      uid: prop("uid"),
      occurrence_id: recurrence
        ? (recurrence.getFirstValue() as ICAL.Time).isDate
          ? prop("recurrence-id")
          : new Date(parseDate(recurrence, zone)).toISOString()
        : undefined,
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
// A PUT replays the entire calendar object, including components outside
// the reviewed guest list. Never silently preserve other notification routes.
// Some servers add a reminder addressed only to the authenticated owner.
function verifyDavRecipients(doc: ICAL.Component, login: string) {
  const reason = "Hidden calendar recipients. Edit in your calendar app.";
  function check(component: ICAL.Component, parent?: ICAL.Component) {
    const event = parent === doc && component.name === "vevent";
    const alarm = parent?.name === "vevent" && component.name === "valarm";
    const organizers = component.getAllProperties("organizer");
    requireValid(organizers.length <= (event ? 1 : 0), reason);
    for (
      const property of [
        ...organizers,
        ...component.getAllProperties("attendee"),
      ]
    ) {
      const value = property.getFirstValue();
      const alternate = property.getParameter("email");
      requireValid(
        typeof value === "string" && value.length &&
          (event ||
            (alarm && /^mailto:/i.test(value) &&
              mail(value) === login.toLowerCase())) &&
          (alternate === undefined ||
            (typeof alternate === "string" &&
              mail(alternate) === mail(value))) &&
          ["sent-by", "delegated-to", "delegated-from", "member"].every(
            (name) => property.getParameter(name) === undefined,
          ),
        reason,
      );
    }
    for (const child of component.getAllSubcomponents()) {
      check(child, component);
    }
  }
  check(doc);
}

function calendarTime(
  event: ICAL.Component,
  key: string,
  value: string,
  zone: string,
) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    event.addPropertyWithValue(
      key,
      ICAL.Time.fromString(plain(value).toString(), null),
    );
    return;
  }
  const local = zoned(value, zone).toPlainDateTime().toString({
    smallestUnit: "second",
  });
  const p = event.addPropertyWithValue(
    key,
    ICAL.Time.fromString(local + (zone === "UTC" ? "Z" : ""), null),
  );
  if (zone !== "UTC") p.setParameter("tzid", zone);
}

function masterEvent(doc: ICAL.Component) {
  const masters = doc.getAllSubcomponents("vevent").filter((e) =>
    !e.hasProperty("recurrence-id")
  );
  requireValid(masters.length === 1, "Missing or ambiguous series master.");
  return masters[0];
}

function seriesZone(master: ICAL.Component) {
  const dt = master.getFirstProperty("dtstart")!;
  const t = dt.getFirstValue() as ICAL.Time;
  if (t.isDate) return "UTC";
  const zone = t.toString().endsWith("Z") ? "UTC" : dt.getParameter("tzid");
  requireValid(
    typeof zone === "string",
    "Edit floating occurrences in the provider app.",
  );
  return zone;
}

// RFC 5545 exceptions share the master's UID and always retain their ORIGINAL
// recurrence-id, even when a previous edit moved this occurrence across DST.
function exceptionTarget(
  doc: ICAL.Component,
  master: ICAL.Component,
  action: string,
  prior: Entry,
  occurrence: string,
) {
  const zone = seriesZone(master);
  requireValid(
    prior.occurrence_id === occurrence &&
      prior.uid === master.getFirstPropertyValue("uid"),
    "Occurrence changed. Read the series again.",
  );
  const existing = doc.getAllSubcomponents("vevent").find((e) => {
    const p = e.getFirstProperty("recurrence-id");
    return p && Date.parse(parseDate(p, zone)) === Date.parse(occurrence);
  });
  if (action === "cancel") {
    if (existing) doc.removeSubcomponent(existing);
    calendarTime(master, "exdate", occurrence, zone);
    return master;
  }
  if (existing) return existing;
  const target = new ICAL.Component(structuredClone(master.toJSON()));
  for (
    const key of [
      "rrule",
      "rdate",
      "exrule",
      "exdate",
      "dtstart",
      "dtend",
      "duration",
    ]
  ) target.removeAllProperties(key);
  calendarTime(target, "recurrence-id", occurrence, zone);
  calendarTime(
    target,
    "dtstart",
    prior.all_day ? prior.start.slice(0, 10) : prior.start,
    zone,
  );
  calendarTime(
    target,
    "dtend",
    prior.all_day ? prior.end.slice(0, 10) : prior.end,
    zone,
  );
  doc.addSubcomponent(target);
  return target;
}

// Limit bulk edits to rules we can reproduce deterministically. Every override
// is part of the same resource and is committed in one conditional PUT.
export function futureSlots(
  master: ICAL.Component,
  base: Entry,
  occurrence: string,
) {
  const reason =
    "Use a finite simple CalDAV series without existing overrides.";
  requireValid(
    master.getAllProperties("rrule").length === 1 &&
      !master.hasProperty("rdate") && !master.hasProperty("exrule") &&
      !master.hasProperty("duration"),
    reason,
  );
  const zone = seriesZone(master);
  const local = (v: string) => zoned(v, zone);
  const date = (v: string) => local(v).toPlainDate().toString();
  const parts = String(master.getFirstPropertyValue("rrule")).split(";").map(
    (k) => k.split("="),
  );
  requireValid(
    parts.every(([k]) =>
      ["FREQ", "BYDAY", "COUNT", "UNTIL", "INTERVAL", "WKST"].includes(k)
    ),
    reason,
  );
  const fields = Object.fromEntries(parts);
  requireValid(!fields.WKST || fields.WKST === "MO", reason);
  const input: Input = {
    calendar_id: "",
    all_day: base.all_day,
    time_zone: zone,
    start: base.all_day ? date(base.start) : base.start,
    end: base.all_day ? date(base.end) : base.end,
    frequency: fields.FREQ?.toLowerCase() as Input["frequency"],
    interval: Number(fields.INTERVAL ?? 1),
    weekdays: fields.BYDAY?.split(","),
    count: fields.COUNT ? Number(fields.COUNT) : undefined,
  };
  if (fields.UNTIL) {
    const until = (master.getFirstPropertyValue("rrule") as ICAL.Recur).until!;
    if (base.all_day) {
      requireValid(until.isDate, reason);
      input.until = until.toString();
    } else {
      requireValid(until.toString().endsWith("Z"), reason);
      const through = local(until.toString());
      const earlier = Temporal.PlainTime.compare(
        through.toPlainTime(),
        local(base.start).toPlainTime(),
      ) < 0;
      input.until = through.toPlainDate().subtract({ days: earlier ? 1 : 0 })
        .toString();
    }
  }
  normalizeEvent(input);
  const excluded = new Set<number>();
  for (const p of master.getAllProperties("exdate")) {
    for (const v of p.getValues() as ICAL.Time[]) {
      const skipZone = String(p.getParameter("tzid") || zone);
      const iso = v.toString();
      requireValid(v.isDate === !!base.all_day, reason);
      const stamp = iso.endsWith("Z")
        ? Date.parse(iso)
        : Temporal.PlainDateTime.from(iso).toZonedDateTime(skipZone, {
          disambiguation: "reject",
        }).epochMilliseconds;
      excluded.add(stamp);
    }
  }
  const slots = expandEvent(input).filter((s) =>
    !excluded.delete(Date.parse(s.start))
  );
  requireValid(!excluded.size, reason);
  const index = slots.findIndex((s) =>
    Date.parse(s.start) === Date.parse(occurrence)
  );
  requireValid(
    index >= 0 && slots.length - index <= 32,
    "Choose a valid occurrence with at most 32 remaining instances.",
  );
  const first = local(slots[index].start).toPlainDate();
  return slots.slice(index).map((s) => ({
    ...s,
    day_offset: first.until(local(s.start).toPlainDate()).days,
  }));
}

export function davBody(
  user: string,
  action: string,
  a: Input,
  doc = new ICAL.Component("vcalendar"),
  prior?: Entry,
  createUid?: string,
) {
  checkProviderEvent("caldav", action, a, prior);
  if (a.future) {
    const moved = action === "reschedule" ? expandEvent(a, prior) : undefined;
    const asInput = (iso: string) =>
      a.all_day ? zoned(iso, a.time_zone).toPlainDate().toString() : iso;
    for (const [i, slot] of prior!.future_instances!.entries()) {
      const occurrence_id = prior!.all_day
        ? slot.start.slice(0, 10)
        : new Date(slot.start).toISOString();
      const next = { ...a, future: false, occurrence_id };
      if (moved) {
        next.start = asInput(moved[i].start);
        next.end = asInput(moved[i].end);
      }
      mutate(user, action, next, doc, {
        ...prior!,
        occurrence_id,
        start: slot.start,
        end: slot.end,
      });
    }
  } else mutate(user, action, a, doc, prior, createUid);
  const body = doc.toString() + "\r\n";
  requireValid(
    new TextEncoder().encode(body).length <= 3000000,
    "Too much calendar data. Edit fewer occurrences.",
  );
  return body;
}

function mutate(
  user: string,
  action: string,
  a: Input,
  doc: ICAL.Component,
  prior?: Entry,
  createUid?: string,
) {
  const create = action === "create";
  if (create) {
    doc.addPropertyWithValue("version", "2.0");
    doc.addPropertyWithValue("prodid", "-//MCPEmails//Calendar//EN");
    doc.addSubcomponent(new ICAL.Component("vevent"));
  }
  const master = masterEvent(doc);
  const event = a.occurrence_id
    ? exceptionTarget(doc, master, action, prior!, a.occurrence_id)
    : master;
  if (create) {
    event.addPropertyWithValue("uid", createUid ?? crypto.randomUUID());
  }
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
        calendarTime(event, key, value, a.time_zone ?? "UTC");
      }
    }
    if (a.frequency) {
      event.addPropertyWithValue(
        "rrule",
        ICAL.Recur.fromString(rule(a)),
      );
      for (const skip of skips(a)) {
        calendarTime(event, "exdate", skip, a.time_zone ?? "UTC");
      }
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
}
export function dav(
  host: string,
  user: string,
  password: string,
  path?: string,
  email = user,
): Provider {
  const { root, builtIn } = davRoot(host, path);
  const zoho = host === "calendar.zoho.eu";
  requireValid(
    /^[^:@\s]+@[^:@\s]+$/.test(email),
    "Supply the calendar's scheduling address.",
  );
  // Calendar ids stay path-only for compatibility with existing grants.
  // Resolve iCloud's shard at discovery on every call, never from MCP input.
  const homes = new Map<string, URL>();
  const resolve = (cal: string) => homes.get(cal) ?? davUrl(cal, root, root);
  const auth = "Basic " +
    btoa(
      String.fromCharCode(...new TextEncoder().encode(user + ":" + password)),
    );
  const call = async (
    url: URL,
    method: string,
    headers: Record<string, string> = {},
    body?: string,
  ) => {
    let effective = url;
    const result = await request(url.href, {
      method,
      headers: { Authorization: auth, ...headers },
      body,
    }, async (_url, init) => {
      const { response, dest } = await sendDav(
        root,
        url,
        init,
        builtIn ? fetch : pinnedDav,
      );
      effective = dest;
      if (zoho && headers["If-Match"] && response.status === 409) {
        await response.body?.cancel();
        requireValid(
          false,
          "Zoho calendar conflict. Read again and request fresh approval.",
        );
      }
      if (method === "PROPFIND" || method === "REPORT") {
        if (response.ok && response.status !== 207) {
          await response.body?.cancel();
          requireValid(false, "Incomplete CalDAV response.");
        }
      }
      return response;
    });
    return { ...result, effective };
  };
  async function xml(url: URL, depth: number, body: string, report = false) {
    const { text, effective } = await call(
      url,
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
    const parsed = new DOMParser({
      onError: () => {
        requireValid(false, "Invalid CalDAV XML.");
      },
    }).parseFromString(text, "application/xml");
    requireValid(
      parsed.documentElement?.localName === "multistatus",
      "Incomplete CalDAV response.",
    );
    return Array.from(parsed.getElementsByTagNameNS("*", "response")).flatMap(
      (node) => {
        const special = report && zoho &&
            parsed.documentElement?.namespaceURI === "DAV:" &&
            node.parentNode === parsed.documentElement
          ? zohoReportRow(node, effective)
          : undefined;
        if (special === "collection") return [];
        const tag = (name: string) =>
          node.getElementsByTagNameNS("*", name).item(0);
        const get = (name: string) => tag(name)?.textContent?.trim() ?? "";
        requireValid(
          get("href") &&
            (!report || get("calendar-data") || special === "member"),
          "Incomplete CalDAV response.",
        );
        const href = davUrl(get("href"), root, effective);
        return {
          url: href,
          fetchMember: special === "member",
          get,
          tag,
          reference: (name: string) => davUrl(get(name), root, effective),
        };
      },
    );
  }
  async function load(cal: string, id: string) {
    requireValid(
      id.startsWith(cal) && davPath(id, resolve(cal).origin) === id &&
        !id.slice(cal.length).includes("/") && id !== cal,
      "Invalid event id.",
    );
    const { text, headers } = await call(davUrl(id, root, resolve(cal)), "GET");
    requireValid(
      !zoho || zohoTag(headers.get("etag") ?? ""),
      "Missing or invalid Zoho version.",
    );
    const resource = parseDav(
      text,
      id,
      email,
      "UTC",
      headers.get("etag") ?? undefined,
    );
    verifyDavRecipients(resource.doc, user);
    const master = masterEvent(resource.doc);
    const base = resource.entries.find((e) => !e.occurrence_id)!;
    requireValid(
      base.uid &&
        resource.entries.every((e) =>
          e.uid === base.uid && e.organizer === base.organizer
        ),
      "Inconsistent series organizer or UID.",
    );
    requireValid(
      !resource.doc.getAllSubcomponents("vevent").some((e) =>
        e.getFirstProperty("recurrence-id")?.getParameter("range")
      ),
      "Edit cascading exceptions in your calendar app.",
    );
    return { ...resource, master, base };
  }
  return {
    async list() {
      const [start] = await xml(root, 0, "<d:current-user-principal/>");
      requireValid(
        start?.get("current-user-principal"),
        "Cannot discover CalDAV principal.",
      );
      const [account] = await xml(
        start.reference("current-user-principal"),
        0,
        "<c:calendar-home-set/>",
      );
      requireValid(
        account?.get("calendar-home-set"),
        "Cannot discover calendar home.",
      );
      const rows = await xml(
        account.reference("calendar-home-set"),
        1,
        "<d:displayname/><d:resourcetype/><d:current-user-privilege-set/>",
      );
      homes.clear();
      return rows.filter((x) => x.tag("calendar")).map((x) => {
        const id = x.url.pathname.replace(/\/?$/, "/");
        requireValid(!homes.has(id), "Duplicate CalDAV collection.");
        homes.set(id, davUrl(id, root, x.url));
        const privileges = x.tag("current-user-privilege-set");
        const writable = !privileges?.childNodes.length ||
          ["all", "write", "write-content", "bind"].some((name) => x.tag(name));
        return { id, name: x.get("displayname") || id, writable };
      });
    },
    async events(cal, a) {
      const window = 'start="' + stamp(a.start!) + '" end="' + stamp(a.end!) +
        '"';
      const rows = await xml(
        resolve(cal),
        1,
        "<c:calendar-query " + ns +
          "><d:prop><d:getetag/><c:calendar-data><c:expand " + window +
          '/></c:calendar-data></d:prop><c:filter><c:comp-filter name="VCALENDAR"><c:comp-filter name="VEVENT"><c:time-range ' +
          window +
          "/></c:comp-filter></c:comp-filter></c:filter></c:calendar-query>",
        true,
      );
      // Validate the entire REPORT before starting any fallback requests.
      const missing = rows.filter((row) => row.fetchMember);
      requireValid(
        missing.length <= 24,
        "Too many Zoho events. Narrow the window.",
      );
      requireValid(
        !missing.length ||
          new Set(rows.map((row) => row.url.href)).size === rows.length,
        "Duplicate Zoho resource.",
      );
      const readRow = async (row: typeof rows[number]) => {
        let data = row.get("calendar-data");
        if (row.fetchMember) {
          const result = await call(row.url, "GET");
          requireValid(
            result.effective.href === row.url.href &&
              result.headers.get("etag") === row.get("getetag"),
            "Zoho event changed. Refresh the calendar.",
          );
          data = result.text;
        }
        const { entries, doc } = parseDav(
          data,
          row.url.pathname,
          email,
          a.time_zone,
          row.get("getetag"),
        );
        requireValid(
          !doc.getAllSubcomponents("vevent").some((e) =>
            e.hasProperty("rrule") || e.hasProperty("rdate")
          ),
          "Server did not expand recurrence. Availability is unknown.",
        );
        requireValid(
          !row.fetchMember || (entries.length === 1 && entries[0].uid &&
            !entries[0].occurrence_id &&
            Date.parse(entries[0].start) < Date.parse(a.end!) &&
            Date.parse(entries[0].end) > Date.parse(a.start!) &&
            Date.parse(entries[0].start) < Date.parse(entries[0].end)),
          "Incomplete Zoho resource.",
        );
        return entries;
      };
      const result: Entry[] = [];
      for (let i = 0; i < rows.length; i += 4) {
        result.push(
          ...(await Promise.all(rows.slice(i, i + 4).map(readRow))).flat(),
        );
      }
      return result;
    },
    async get(cal, id, occurrence, future = false) {
      const { base, entries, master } = await load(cal, id);
      // A DAV PUT or DELETE submits a whole resource. Include every guest
      // from every override in the review and the outbound recipient check.
      const attendees = [...new Set(entries.flatMap((e) => e.attendees))];
      if (!occurrence) return { ...base, attendees };
      requireValid(
        master.hasProperty("rrule") || master.hasProperty("rdate"),
        "This event is not a series.",
      );
      seriesZone(master);
      let target: Entry | undefined = entries.find((e) =>
        e.occurrence_id === occurrence
      );
      if (!target) {
        // Let the calendar server expand recurrence rules. This also checks
        // that this instant exists and was not excluded by an EXDATE.
        const start = base.all_day
          ? plain(occurrence).toZonedDateTime("UTC").toInstant()
          : zoned(occurrence).toInstant();
        const candidates = await this.events(cal, {
          calendar_id: cal,
          start: start.toString(),
          end: start.add({ seconds: 1 }).toString(),
        });
        target = candidates.find((e) =>
          e.event_id === id && e.occurrence_id === occurrence &&
          e.uid === base.uid
        );
      }
      requireValid(
        target && target.organizer === base.organizer,
        "Occurrence missing or changed. Refresh calendar_events.",
      );
      if (future) {
        requireValid(
          entries.length === 1,
          "Future edits require a series without existing overrides.",
        );
      }
      const suffix = future ? futureSlots(master, base, occurrence) : undefined;
      if (suffix) {
        requireValid(
          Date.parse(suffix[0].start) === Date.parse(target.start) &&
            Date.parse(suffix[0].end) === Date.parse(target.end),
          "Calendar expansion changed. Edit a single instance instead.",
        );
      }
      return {
        ...target,
        ...(suffix ? { future_instances: suffix } : {}),
        attendees: [...new Set([...attendees, ...target.attendees])],
        version: base.version,
      };
    },
    async write(cal, action, a, prior) {
      checkProviderEvent("caldav", action, a, prior);
      // Zoho serves a new event at UID.ics even if the PUT used another name.
      const createUid = zoho && action === "create"
        ? crypto.randomUUID()
        : undefined;
      const id = a.event_id ??
        cal + (createUid ?? crypto.randomUUID()) + ".ics";
      const current = prior ? await load(cal, id) : undefined;
      const resource = davUrl(id, root, resolve(cal));
      requireValid(
        !prior || (current && current.base.version === prior.version &&
          current.base.uid === prior.uid &&
          current.base.organizer === prior.organizer &&
          current.entries.every((e) =>
            e.attendees.every((address) => prior.attendees.includes(address))
          )),
        "Event changed. Read again and request fresh approval.",
      );
      const condition: Record<string, string> = prior
        ? { "If-Match": prior.version! }
        : { "If-None-Match": "*" };
      if (action === "cancel" && !a.occurrence_id) {
        await call(resource, "DELETE", condition);
      } else {
        await call(resource, "PUT", {
          ...condition,
          "Content-Type": "text/calendar; charset=utf-8",
        }, davBody(email, action, a, current?.doc, prior, createUid));
      }
      const result = { event_id: id, occurrence_id: a.occurrence_id };
      if (action === "rsvp") {
        // A successful PUT acknowledges storage only. The organizer's
        // SCHEDULE-STATUS can independently report a scheduling failure.
        let status: string | undefined;
        try {
          const saved = await load(cal, id);
          status = saved.entries.find((e) =>
            e.occurrence_id === a.occurrence_id
          )?.schedule_status;
        } catch {
          // The mutation succeeded. Never suggest retrying an uncertain reply.
        }
        const failed = status && /^[3-9]\./.test(status);
        return {
          ...result,
          schedule_status: status,
          notification: failed ? "failed" : "unconfirmed",
          message: failed
            ? "Response saved, but the server reported a scheduling failure. Check the invitation before taking further action."
            : "Response saved. Delivery to the organizer is unconfirmed.",
        };
      }
      if (a.attendees?.length || prior?.attendees.length) {
        let failed = false;
        // CalDAV may report per-attendee scheduling failures on a saved resource.
        if (action !== "cancel") {
          try {
            const { doc } = await load(cal, id);
            failed = doc.getAllSubcomponents("vevent").some((e) =>
              e.getAllProperties("attendee")
                .some((p) =>
                  /^[3-9]\./.test(String(p.getParameter("schedule-status")))
                )
            );
          } catch {
            /* A read-back failure must never replay a successful mutation. */
          }
        }
        return {
          ...result,
          notification: failed ? "failed" : "unconfirmed",
          message: failed
            ? "Event saved. The server reports a participant scheduling failure. Check the invitation before taking further action."
            : "Calendar updated. Delivery to participants is unconfirmed.",
        };
      }
      return result;
    },
  };
}
