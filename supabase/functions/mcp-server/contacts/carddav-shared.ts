import { BookReadError } from "./search-audit.ts";
// Shared by the dashboard (Node) and MCP (Deno). Keep runtime-specific XML
// parsers and the pinned public HTTPS transports in their respective callers.
export const servers: Record<string, string> = {
  "contacts.icloud.com": "Apple iCloud",
  "carddav.address.yahoo.com": "Yahoo",
  "carddav.aol.com": "AOL",
  "carddav.fastmail.com": "Fastmail",
  "cdav.migadu.com": "Migadu",
  "dav.mailbox.org": "mailbox.org",
  "carddav.gmx.net": "GMX",
  "carddav.web.de": "WEB.DE",
  "contacts.zoho.com": "Zoho US",
  "contacts.zoho.eu": "Zoho EU",
  "contacts.zoho.in": "Zoho IN",
  "contacts.zoho.jp": "Zoho JP",
  "contacts.zohocloud.ca": "Zoho CA",
  "contacts.zoho.com.au": "Zoho AU",
  "contacts.zoho.com.cn": "Zoho CN",
};
export const hosts = Object.keys(servers);
export type CardDavCredentials = {
  host: string;
  user: string;
  password: string;
  path?: string;
  write?: boolean;
};

function check(value: unknown): asserts value {
  if (!value) throw new Error("Invalid CardDAV connection or response.");
}

function resolve(href: string, base: URL, host: string) {
  check(href && href.length <= 4096 && !/[\\\s?#]/.test(href));
  const url = new URL(href, base);
  // iCloud may return the user's contacts home on a numbered Apple shard.
  const shard = host === "contacts.icloud.com" &&
    /^p\d{1,4}-(?:contacts|carddav)\.icloud\.com$/.test(url.hostname);
  check(
    url.protocol === "https:" && !url.port && !url.username && !url.password &&
      (url.hostname === host || shard) &&
      !/%(2f|5c|25|00|0a|0d)/i.test(url.pathname),
  );
  return url;
}

export function cardRoot({ host, user, password, path }: CardDavCredentials) {
  check(
    user && user.length <= 254 && !/[:\p{Cc}]/u.test(user) && password &&
      password.length <= 512,
  );
  check(
    host.length <= 253 && /^[a-z0-9][a-z0-9.-]*\.[a-z][a-z0-9-]*$/.test(host),
  );
  check(hosts.includes(host) || path?.startsWith("/"));
  const base = new URL("https://" + host);
  // GMX and WEB.DE serve an HTML page at /, even for PROPFIND. Their
  // published current-user-principal URI is the authenticated DAV entry.
  const start = path ??
    (host === "carddav.gmx.net" || host === "carddav.web.de"
      ? "/CardDavProxy/carddav/current-user-principal-uri/"
      : host.startsWith("contacts.zoho") || host === "carddav.fastmail.com"
      ? "/.well-known/carddav"
      : "/");
  const root = resolve(start, base, host);
  check(
    start.startsWith("/") && !start.startsWith("//") &&
      root.origin === base.origin,
  );
  return root;
}

type XmlNode = {
  localName: string | null;
  textContent: string | null;
  getElementsByTagNameNS(ns: string, name: string): ArrayLike<XmlNode>;
};
type Parse = (xml: string) => { documentElement: XmlNode | null };
type Send = (url: URL, init: RequestInit) => Promise<Response>;
const ns = 'xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:carddav"';
const report = "<c:addressbook-query " + ns +
  '><d:prop><c:address-data><c:prop name="FN"/><c:prop name="EMAIL"/></c:address-data></d:prop><c:filter><c:prop-filter name="EMAIL"/></c:filter></c:addressbook-query>';

async function xml(response: Response, parse: Parse) {
  const reader = response.body?.getReader();
  check(reader && response.status === 207);
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let text = "", size = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    if ((size += value.byteLength) > 3_000_000) {
      await reader.cancel();
      throw new BookReadError("dav_size");
    }
    text += decoder.decode(value, { stream: true });
  }
  text += decoder.decode();
  check(!/<!DOCTYPE|<!ENTITY/i.test(text));
  const root = parse(text).documentElement;
  check(root?.localName === "multistatus");
  return Array.from(root.getElementsByTagNameNS("*", "response"), (node) => {
    const first = (name: string) => node.getElementsByTagNameNS("*", name)[0];
    return {
      href: first("href")?.textContent?.trim() ?? "",
      principal: first("current-user-principal")?.textContent?.trim() ?? "",
      home: first("addressbook-home-set")?.textContent?.trim() ?? "",
      book: !!first("addressbook"),
      data: first("address-data")?.textContent?.trim(),
    };
  });
}

export async function discoverBooks(
  credentials: CardDavCredentials,
  transport: Send,
  parse: Parse,
) {
  const root = cardRoot(credentials);
  const { user, password, host } = credentials;
  const auth = "Basic " +
    btoa(
      String.fromCharCode(...new TextEncoder().encode(user + ":" + password)),
    );
  async function send(url: URL, init: RequestInit) {
    const target = resolve(url.href, root, host);
    const headers = new Headers(init.headers);
    headers.set("Authorization", auth);
    // Node's pinned discovery transport spreads the headers into https.request.
    return await transport(target, {
      ...init,
      headers: Object.fromEntries(headers.entries()),
      redirect: init.method === "PROPFIND" ? "manual" : "error",
      signal: init.signal ?? AbortSignal.timeout(8000),
    });
  }
  async function query(url: URL, prop: string, depth = "0") {
    const init = {
      method: prop ? "PROPFIND" : "REPORT",
      headers: { depth, "Content-Type": "application/xml; charset=utf-8" },
      body: prop
        ? "<d:propfind " + ns + "><d:prop>" + prop + "</d:prop></d:propfind>"
        : report,
    };
    for (let hop = 0; hop <= 3; hop++) {
      const response = await send(url, init);
      if (response.status === 207) {
        return { url, rows: await xml(response, parse) };
      }
      await response.body?.cancel();
      if (response.status === 401 || response.status === 403) {
        throw new BookReadError("dav_auth");
      }
      if (response.status === 429) throw new BookReadError("dav_limit");
      check(prop && [301, 302, 307, 308].includes(response.status));
      url = resolve(response.headers.get("location") ?? "", url, host);
    }
    throw new Error("Too many CardDAV redirects.");
  }
  const entry = await query(root, "<d:current-user-principal/>");
  const principal = resolve(entry.rows[0]?.principal, entry.url, host);
  const account = await query(principal, "<c:addressbook-home-set/>");
  const home = resolve(account.rows[0]?.home, account.url, host);
  const listing = await query(home, "<d:resourcetype/>", "1");
  const found = listing.rows.filter((row) => row.book);
  check(found.length);
  const books = found.slice(0, 5).map((row) =>
    resolve(row.href, listing.url, host)
  );
  return {
    books,
    partial: found.length > 5,
    send,
    report: async (url: URL) => (await query(url, "", "1")).rows,
  };
}
