import { request, requireValid } from "../calendar/request.ts";
import type { discoverBooks } from "./carddav-shared.ts";

import {
  type Change,
  type Prepared,
  submit,
  uniqueRecord,
} from "./write-model.ts";

type ParseCard = (data: string) => { name: string; emails: string[] };
export function parseCard<T>(ICAL: {
  Component: new (data: T) => {
    name: string;
    getFirstPropertyValue(key: string): unknown;
    getAllProperties(key: string): { getFirstValue(): unknown }[];
  };
  parse(data: string): T;
}, data: string) {
  requireValid(data && !data.includes("\ufffd"), "Incomplete vCard.");
  const card = new ICAL.Component(ICAL.parse(data));
  requireValid(card.name === "vcard", "Invalid vCard.");
  return {
    name: String(card.getFirstPropertyValue("fn") ?? ""),
    emails: card.getAllProperties("email").map((p) =>
      String(p.getFirstValue() ?? "").replace(/^mailto:/i, "")
    ),
  };
}

function escape(value: string) {
  return value.replace(/[\\;,]/g, "\\$&");
}

function fold(line: string) {
  const encoder = new TextEncoder();
  let bytes = 0, result = "";
  for (const character of line) {
    const size = encoder.encode(character).length;
    if (bytes + size > 75) {
      result += "\r\n ";
      bytes = 1;
    }
    result += character;
    bytes += size;
  }
  return result;
}

// Preserve photos, notes, custom fields and parameters verbatim. Do not
// reserialize the partial vCard returned by an addressbook-query REPORT.
function edit(text: string, name: string, email: string, cardData: ParseCard) {
  const lines = text.trimEnd().split(/\r?\n(?![ \t])/);
  requireValid(
    /^BEGIN:VCARD$/i.test(lines[0]) && /^END:VCARD$/i.test(lines.at(-1)!) &&
      lines.filter((l) => /^(BEGIN|END):/i.test(l)).length === 2 &&
      lines.some((l) => /^VERSION:(3|4)\.0$/i.test(l)) &&
      !lines.some((l) =>
        /^(KIND:group|X-ADDRESSBOOKSERVER-KIND:group)/i.test(l)
      ),
    "Unsupported vCard. Edit it in the provider app.",
  );
  const original = cardData(text);
  function set(field: string, value: string) {
    const match = new RegExp(
      "^([a-z0-9-]+\\.)?" + field + "(;[a-z0-9=,._-]+)*:",
      "i",
    );
    const indexes = lines.flatMap((l, i) => match.test(l) ? [i] : []);
    requireValid(
      indexes.length === 1,
      "Unsupported contact field. Use the provider app.",
    );
    const i = indexes[0], prefix = lines[i].match(match)![0];
    requireValid(
      !/encoding=|charset=/i.test(prefix),
      "Encoded vCard. Use the provider app.",
    );
    lines[i] = fold(prefix + value);
  }
  if (original.name !== name) set("FN", escape(name));
  if (original.emails[0] !== email) set("EMAIL", email);
  const result = lines.join("\r\n") + "\r\n";
  const checked = cardData(result);
  requireValid(
    checked.name === name && checked.emails.length === 1 &&
      checked.emails[0] === email,
    "Unable to preserve vCard.",
  );
  return result;
}

export async function prepareCardDav(
  client: Awaited<ReturnType<typeof discoverBooks>>,
  change: Change,
  reviewId: string,
  cardData: ParseCard,
): Promise<Prepared> {
  requireValid(
    !client.partial &&
      (change.action !== "create" || client.books.length === 1),
    "Select a single address book for creation or edit in the provider app.",
  );
  const rows = [];
  for (const book of client.books) {
    for (const item of await client.report(book)) {
      requireValid(item.data, "Missing contact.");
      rows.push({ book, href: item.href, ...cardData(item.data) });
    }
  }
  const row = uniqueRecord(rows, change, (r) => r.emails);
  const book = row?.book ?? client.books[0];
  const parent = new URL(book.href.replace(/\/?$/, "/"));
  const { after } = change;
  if (!row) {
    const url = new URL(reviewId + ".vcf", parent);
    const name = escape(after!.name);
    const body = [
      "BEGIN:VCARD",
      "VERSION:3.0",
      "UID:" + reviewId,
      fold("FN:" + name),
      fold("N:;" + name + ";;;"),
      fold("EMAIL:" + after!.email),
      "END:VCARD",
      "",
    ].join("\r\n");
    return {
      target: { id: url.href, version: "" },
      apply: () =>
        submit(() =>
          client.send(url, {
            method: "PUT",
            headers: {
              "If-None-Match": "*",
              "Content-Type": "text/vcard; charset=utf-8",
            },
            body,
          })
        ),
    };
  }
  const url = new URL(row.href, parent);
  requireValid(
    url.href.startsWith(parent.href) && !url.username && !url.password &&
      /^[^/?#]+$/.test(url.href.slice(parent.href.length)),
    "Unexpected contact path.",
  );
  const { text, headers } = await request(
    url.href,
    { method: "GET" },
    async (_, init) => {
      const response = await client.send(url, init);
      if (response.status !== 200 || response.headers.has("content-range")) {
        await response.body?.cancel();
        requireValid(false, "Cannot read the complete contact.");
      }
      return response;
    },
  );
  const version = headers.get("etag");
  const card = cardData(text);
  requireValid(
    version && /^"[^"\r\n]+"$/.test(version) && card.emails.length === 1 &&
      card.emails[0] === row.emails[0] && card.name === row.name &&
      !/^(KIND:group|X-ADDRESSBOOKSERVER-KIND:group)/im.test(text),
    "Contact changed, group, or missing strong ETag. Use the provider app.",
  );
  const body = after
    ? edit(text, after.name, after.email, cardData)
    : undefined;
  return {
    before: { name: card.name, email: card.emails[0] },
    target: { id: url.href, version },
    apply: () =>
      submit(() =>
        client.send(url, {
          method: after ? "PUT" : "DELETE",
          headers: {
            "If-Match": version,
            ...(after ? { "Content-Type": "text/vcard; charset=utf-8" } : {}),
          },
          body,
        })
      ),
  };
}
