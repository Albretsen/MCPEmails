import ICAL from "npm:ical.js@2.2.1";
import { DOMParser } from "npm:@xmldom/xmldom@0.9.12";
import { request, requireValid } from "../calendar/model.ts";
import { outlookTokenUrl } from "../outlook-graph.ts";

export type Credentials = { user: string; password: string; host: string } | {
  refresh: string;
};
export type ProviderName = "google" | "graph" | "carddav";
export type Person = { name: string; email: string };
type Transport = (url: string, init: RequestInit) => Promise<Response>;
type Directory = { rows: Person[]; partial: boolean };
const googleScope = "https://www.googleapis.com/auth/contacts.readonly";
const graphScope = "Contacts.Read";

async function oauth(
  provider: "graph" | "google",
  refresh: string,
  save: (value: string) => Promise<void>,
  transport: Transport,
): Promise<Directory> {
  const google = provider === "google";
  const prefix = google ? "GMAIL" : "OUTLOOK";
  const client_id = Deno.env.get(prefix + "_CLIENT_ID"),
    client_secret = Deno.env.get(prefix + "_CLIENT_SECRET");
  requireValid(
    refresh && client_id && client_secret,
    "Missing provider configuration.",
  );
  const params = new URLSearchParams({
    client_id,
    client_secret,
    refresh_token: refresh,
    grant_type: "refresh_token",
  });
  if (!google) params.set("scope", "offline_access " + graphScope);
  const data = JSON.parse(
    (await request(
      google
        ? "https://oauth2.googleapis.com/token"
        : outlookTokenUrl(Deno.env.get("OUTLOOK_TENANT_ID")),
      { method: "POST", body: params },
      transport,
    )).text,
  );
  requireValid(
    data.access_token &&
      (!data.scope ||
        data.scope.split(" ").includes(google ? googleScope : graphScope)),
    "Missing contact permissions.",
  );
  if (data.refresh_token && data.refresh_token !== refresh) {
    await save(data.refresh_token);
  }
  const base = new URL(
    google
      ? "https://people.googleapis.com/v1/people/me/connections?personFields=names,emailAddresses&pageSize=200"
      : "https://graph.microsoft.com/v1.0/me/contacts?$select=displayName,emailAddresses&$top=100",
  );
  let url = new URL(base);
  const rows: Person[] = [];
  for (let page = 0; page < 5; page++) {
    requireValid(
      url.origin === base.origin && url.pathname === base.pathname &&
        !url.username && !url.password,
      "Invalid next page.",
    );
    const content = JSON.parse(
      (await request(url.href, {
        headers: { authorization: "Bearer " + data.access_token },
      }, transport)).text,
    );
    const people = google ? content.connections ?? [] : content.value;
    requireValid(Array.isArray(people), "Invalid contacts.");
    for (const person of people) {
      const name = google ? person.names?.[0]?.displayName : person.displayName;
      for (const email of person.emailAddresses ?? []) {
        rows.push({
          name: name ?? email.name ?? "",
          email: google ? email.value : email.address,
        });
      }
    }
    const next = google ? content.nextPageToken : content["@odata.nextLink"];
    if (!next) return { rows, partial: false };
    if (google) url.searchParams.set("pageToken", next);
    else url = new URL(next);
  }
  return { rows, partial: true };
}

const ns = 'xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:carddav"';
const report = "<c:addressbook-query " + ns +
  '><d:prop><c:address-data><c:prop name="FN"/><c:prop name="EMAIL"/></c:address-data></d:prop><c:filter><c:prop-filter name="EMAIL"/></c:filter></c:addressbook-query>';
const hosts = ["cdav.migadu.com", "carddav.fastmail.com", "dav.mailbox.org"];
async function cardDav(
  host: string,
  user: string,
  password: string,
  transport: Transport,
): Promise<Directory> {
  requireValid(
    hosts.includes(host) && user && !user.includes(":") && password,
    "Unsupported CardDAV connection.",
  );
  const root = new URL("https://" + host + "/");
  const authorization = "Basic " +
    btoa(
      String.fromCharCode(...new TextEncoder().encode(user + ":" + password)),
    );
  async function query(href: string, prop: string, depth = "0") {
    requireValid(href, "Missing address book path.");
    const url = new URL(href, root);
    requireValid(
      url.origin === root.origin && !url.username && !url.password &&
        !url.search && !url.hash,
      "Unsafe address book path.",
    );
    const { text } = await request(url.href, {
      method: prop ? "PROPFIND" : "REPORT",
      headers: {
        authorization,
        depth,
        "Content-Type": "application/xml; charset=utf-8",
      },
      body: prop
        ? "<d:propfind " + ns + "><d:prop>" + prop + "</d:prop></d:propfind>"
        : report,
    }, transport);
    requireValid(!/<!DOCTYPE|<!ENTITY/i.test(text), "Unsafe XML.");
    const doc = new DOMParser({
      onError: () => {
        throw new Error("Invalid XML");
      },
    }).parseFromString(text, "application/xml");
    requireValid(
      doc.documentElement?.localName === "multistatus",
      "Incomplete CardDAV response.",
    );
    return Array.from(doc.getElementsByTagNameNS("*", "response")).map(
      (node) => {
        const first = (name: string) =>
          node.getElementsByTagNameNS("*", name).item(0);
        return {
          href: first("href")?.textContent?.trim() ?? "",
          principal: first("current-user-principal")?.textContent?.trim() ?? "",
          home: first("addressbook-home-set")?.textContent?.trim() ?? "",
          book: !!first("addressbook"),
          data: first("address-data")?.textContent?.trim(),
        };
      },
    );
  }
  const [principal] = await query("/", "<d:current-user-principal/>");
  const [address] = await query(
    principal.principal,
    "<c:addressbook-home-set/>",
  );
  const books = (await query(address.home, "<d:resourcetype/>", "1")).filter(
    (x) => x.book,
  );
  requireValid(books.length, "No address books.");
  const rows: Person[] = [];
  let partial = books.length > 5;
  for (const book of books.slice(0, 5)) {
    for (const item of await query(book.href, "", "1")) {
      if (!item.data) {
        partial = true;
        continue;
      }
      try {
        const card = new ICAL.Component(ICAL.parse(item.data));
        requireValid(card.name === "vcard", "Expected vCard.");
        const name = String(card.getFirstPropertyValue("fn") ?? "");
        for (const email of card.getAllProperties("email")) {
          rows.push({ name, email: String(email.getFirstValue() ?? "") });
        }
      } catch {
        partial = true;
      }
    }
  }
  return { rows, partial };
}
export function readDirectory(
  provider: ProviderName,
  credentials: Credentials,
  save: (refresh: string) => Promise<void>,
  transport: Transport = fetch,
) {
  if (provider === "carddav" && "host" in credentials) {
    return cardDav(
      credentials.host,
      credentials.user,
      credentials.password,
      transport,
    );
  }
  requireValid(
    (provider === "google" || provider === "graph") && "refresh" in credentials,
    "Invalid contact provider.",
  );
  return oauth(provider, credentials.refresh, save, transport);
}
