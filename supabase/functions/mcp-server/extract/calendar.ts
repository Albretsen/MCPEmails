// ---------------------------------------------------------------------------
// iCalendar (.ics) and vCard (.vcf) to readable text. Lines are unfolded and
// unescaped; each VEVENT/VTODO/VCARD becomes a short labelled block.
// ---------------------------------------------------------------------------

import { TextSink, tidyText } from "./types.ts";

interface Prop {
  name: string;
  params: string;
  value: string;
}

function unfold(text: string): string[] {
  return text.replace(/\r\n|\r/g, "\n").replace(/\n[ \t]/g, "").split("\n");
}

function parseLine(line: string): Prop | null {
  // NAME;PARAM=..;PARAM="a:b":value  (colon inside a quoted param is not the separator)
  let inQuote = false;
  let colon = -1;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') inQuote = !inQuote;
    else if (c === ":" && !inQuote) {
      colon = i;
      break;
    }
  }
  if (colon < 0) return null;
  const head = line.slice(0, colon);
  const semi = head.indexOf(";");
  let name = (semi < 0 ? head : head.slice(0, semi)).toUpperCase();
  // vCard grouping: "item1.EMAIL"
  if (name.includes(".")) name = name.slice(name.lastIndexOf(".") + 1);
  return { name, params: semi < 0 ? "" : head.slice(semi + 1), value: line.slice(colon + 1) };
}

function unescape(v: string): string {
  return v.replace(/\\([nN,;\\])/g, (_m, c: string) => (c === "n" || c === "N" ? "\n" : c));
}

function param(params: string, key: string): string | null {
  const m = params.match(new RegExp(`(?:^|;)${key}=("([^"]*)"|[^;:]*)`, "i"));
  return m ? (m[2] ?? m[1]) : null;
}

function formatIcsDate(value: string, params: string): string {
  const m = value.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/);
  if (!m) return value;
  const date = `${m[1]}-${m[2]}-${m[3]}`;
  if (!m[4]) return date;
  const tz = m[7] ? " UTC" : (param(params, "TZID") ? ` (${param(params, "TZID")})` : "");
  return `${date} ${m[4]}:${m[5]}${tz}`;
}

function person(p: Prop): string {
  const cn = param(p.params, "CN");
  const addr = p.value.replace(/^mailto:/i, "");
  return cn ? `${cn} <${addr}>` : addr;
}

const EVENT_LABELS: Record<string, string> = {
  SUMMARY: "Title", LOCATION: "Location", DESCRIPTION: "Description", STATUS: "Status",
  URL: "Link", RRULE: "Repeats", CATEGORIES: "Categories", PRIORITY: "Priority",
  "RECURRENCE-ID": "Occurrence", EXDATE: "Except", RDATE: "Also on", SEQUENCE: "Revision", UID: "UID",
  ATTACH: "Attachment", CONFERENCE: "Conference",
};

export function icsToText(src: string, maxChars: number): { text: string; truncated: boolean; units: number } {
  const sink = new TextSink(maxChars);
  let block: string | null = null;
  let units = 0;
  let method = "";
  // A VALARM (or other component) nested in an event: its DESCRIPTION is the
  // reminder text, not the event's, so its lines are skipped.
  let nested = 0;
  for (const line of unfold(src)) {
    const p = parseLine(line);
    if (!p) continue;
    if (p.name === "METHOD" && !block) method = p.value.trim();
    if (block && p.name === "BEGIN") {
      nested++;
      continue;
    }
    if (block && nested > 0) {
      if (p.name === "END") nested--;
      continue;
    }
    if (p.name === "BEGIN" && ["VEVENT", "VTODO", "VJOURNAL"].includes(p.value.toUpperCase())) {
      block = p.value.toUpperCase();
      units++;
      if (!sink.push(`## ${block === "VEVENT" ? "Event" : block === "VTODO" ? "Task" : "Journal"} ${units}${method ? ` (${method.toLowerCase()})` : ""}\n`)) break;
      continue;
    }
    if (p.name === "END" && block && p.value.toUpperCase() === block) {
      block = null;
      sink.push("\n");
      continue;
    }
    if (!block) continue;
    if (p.name === "DTSTART" || p.name === "DTEND" || p.name === "DUE") {
      sink.push(`${p.name === "DTSTART" ? "Start" : p.name === "DTEND" ? "End" : "Due"}: ${formatIcsDate(p.value, p.params)}\n`);
    } else if (p.name === "ORGANIZER") {
      sink.push(`Organizer: ${person(p)}\n`);
    } else if (p.name === "ATTENDEE") {
      const st = param(p.params, "PARTSTAT");
      sink.push(`Attendee: ${person(p)}${st ? ` (${st.toLowerCase()})` : ""}\n`);
    } else if (EVENT_LABELS[p.name]) {
      sink.push(`${EVENT_LABELS[p.name]}: ${unescape(p.value)}\n`);
    }
  }
  return { text: tidyText(sink.toString()), truncated: sink.truncated, units };
}

const CARD_LABELS: Record<string, string> = {
  FN: "Name", ORG: "Organization", TITLE: "Title", ROLE: "Role", TEL: "Phone", EMAIL: "Email",
  ADR: "Address", URL: "Website", NOTE: "Note", BDAY: "Birthday", NICKNAME: "Nickname",
  IMPP: "Messaging", "X-SOCIALPROFILE": "Profile", ANNIVERSARY: "Anniversary",
};

export function vcfToText(src: string, maxChars: number): { text: string; truncated: boolean; units: number } {
  const sink = new TextSink(maxChars);
  let inCard = false;
  let units = 0;
  // Asked once, not once per N line: the scan covers the whole file.
  const hasFn = /\nFN[;:]/i.test(src);
  for (const line of unfold(src)) {
    const p = parseLine(line);
    if (!p) continue;
    if (p.name === "BEGIN" && p.value.toUpperCase() === "VCARD") {
      inCard = true;
      units++;
      if (!sink.push(`## Contact ${units}\n`)) break;
      continue;
    }
    if (p.name === "END" && p.value.toUpperCase() === "VCARD") {
      inCard = false;
      sink.push("\n");
      continue;
    }
    if (!inCard) continue;
    // N only when there is no FN (vCard 2.1 files may carry N alone).
    if (p.name === "N" && !hasFn) {
      const name = unescape(p.value).split(";").map((x) => x.trim()).filter(Boolean);
      if (name.length) sink.push(`Name: ${[...name.slice(1), name[0]].join(" ")}\n`);
      continue;
    }
    const label = CARD_LABELS[p.name];
    if (!label) continue;
    let value = unescape(p.value);
    if (p.name === "ADR" || p.name === "ORG") value = value.split(";").map((s) => s.trim()).filter(Boolean).join(", ");
    const type = param(p.params, "TYPE");
    sink.push(`${label}${type ? ` (${type.toLowerCase()})` : ""}: ${value}\n`);
  }
  return { text: tidyText(sink.toString()), truncated: sink.truncated, units };
}
