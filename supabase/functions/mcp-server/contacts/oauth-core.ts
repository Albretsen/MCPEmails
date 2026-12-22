import { request, requireValid } from "../calendar/request.ts";

import { googleConnectionsClient } from "../google-connections-client.ts";
import type { Person } from "./person.ts";

export type OAuthCredentials = {
  refresh: string;
  directory?: boolean;
  orgContacts?: boolean;
  other?: boolean;
  folders?: boolean;
  write?: boolean;
};
type Config = {
  markReadOnly?: boolean;
  env: (key: string) => string | undefined;
  endpoint: string;
};
type Provider = "graph" | "google";
type Transport = (url: string, init: RequestInit) => Promise<Response>;
type Directory = { rows: Person[]; partial: boolean };
type Get = (url: URL) => Promise<Record<string, unknown>>;

const people = "https://people.googleapis.com/v1/";
const graph = "https://graph.microsoft.com/v1.0/";
const googleAuth = "https://www.googleapis.com/auth/";
const fields = "displayName,emailAddresses";

export async function oauthToken(
  provider: Provider,
  credentials: OAuthCredentials,
  save: (value: string) => Promise<void>,
  transport: Transport,
  config: Config,
): Promise<string> {
  const google = provider === "google";
  const { refresh, write, directory, other } = credentials;
  const scopes = google
    ? [googleAuth + (write === true ? "contacts" : "contacts.readonly")]
    : [write === true ? "Contacts.ReadWrite" : "Contacts.Read"];
  if (directory === true) {
    scopes.push(
      google ? googleAuth + "directory.readonly" : "User.ReadBasic.All",
    );
  }
  if (!google && credentials.orgContacts === true) {
    scopes.push("OrgContact.Read.All");
  }
  if (google && other === true) {
    scopes.push(googleAuth + "contacts.other.readonly");
  }
  const client = google ? googleConnectionsClient(config.env) : {
    id: config.env("OUTLOOK_CLIENT_ID"),
    secret: config.env("OUTLOOK_CLIENT_SECRET"),
  };
  const client_id = client?.id, client_secret = client?.secret;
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
  if (!google) params.set("scope", "offline_access " + scopes.join(" "));
  const data = JSON.parse(
    (await request(
      google ? "https://oauth2.googleapis.com/token" : config.endpoint,
      { method: "POST", body: params },
      transport,
    )).text,
  );
  const granted = typeof data.scope === "string" ? data.scope.split(/\s+/) : [];
  requireValid(
    typeof data.access_token === "string" && data.access_token &&
      (data.scope === undefined ||
        scopes.every((scope) => granted.includes(scope))),
    "Missing contact permissions.",
  );
  if (data.refresh_token && data.refresh_token !== refresh) {
    await save(data.refresh_token);
  }
  return data.access_token;
}

async function googleContacts(
  get: Get,
  source: "connections" | "people" | "otherContacts",
  query?: string,
  markReadOnly = false,
): Promise<Directory> {
  const saved = source === "connections";
  const path = saved
    ? "people/me/connections"
    : source === "people"
    ? "people:searchDirectoryPeople"
    : source;
  const url = new URL(people + path);
  url.searchParams.set(
    saved ? "personFields" : "readMask",
    "names,emailAddresses",
  );
  url.searchParams.set("pageSize", "200");
  if (saved) url.searchParams.set("sources", "READ_SOURCE_TYPE_CONTACT");
  if (source === "people") {
    requireValid(query?.trim(), "Directory search needs a query.");
    url.searchParams.set("query", query!.trim());
    url.searchParams.append("sources", "DIRECTORY_SOURCE_TYPE_DOMAIN_PROFILE");
    url.searchParams.append("sources", "DIRECTORY_SOURCE_TYPE_DOMAIN_CONTACT");
  }
  const rows: Person[] = [];
  for (let page = 0; page < 5; page++) {
    const data = await get(url);
    const contacts = data[source] ?? [];
    requireValid(Array.isArray(contacts), "Invalid contacts.");
    for (const person of contacts) {
      for (const email of person.emailAddresses ?? []) {
        rows.push({
          name: person.names?.[0]?.displayName ?? "",
          email: email.value,
          ...(saved && !(markReadOnly && person.emailAddresses.length !== 1)
            ? {}
            : { saved: false }),
        });
      }
    }
    if (!data.nextPageToken) return { rows, partial: false };
    requireValid(typeof data.nextPageToken === "string", "Invalid next page.");
    url.searchParams.set("pageToken", data.nextPageToken);
  }
  return { rows, partial: true };
}

type GraphRecord = {
  id?: string;
  displayName?: string;
  mail?: string;
  emailAddresses?: { name?: string; address: string }[];
};

// Check every opaque nextLink before forwarding the delegated bearer token.
async function graphPages(
  get: Get,
  base: URL,
  maxPages: number,
  visit: (item: GraphRecord) => void,
): Promise<boolean> {
  const expected = base.pathname.split("/").map(decodeURIComponent);
  let url = base;
  for (let page = 0; page < maxPages; page++) {
    const segments = url.pathname.split("/");
    requireValid(
      url.origin === base.origin && segments.length === expected.length &&
        segments.every((segment, i) =>
          decodeURIComponent(segment) === expected[i]
        ) &&
        !url.username && !url.password && !url.hash,
      "Invalid next page.",
    );
    const content = await get(url);
    requireValid(Array.isArray(content.value), "Invalid contacts.");
    for (const item of content.value) visit(item);
    const next = content["@odata.nextLink"];
    if (!next) return false;
    requireValid(typeof next === "string", "Invalid next page.");
    url = new URL(next);
  }
  return true;
}

async function graphContacts(
  get: Get,
  path = "me/contacts",
  maxPages = 5,
  markReadOnly = false,
): Promise<Directory> {
  const rows: Person[] = [];
  const url = new URL(path + "?$select=" + fields + "&$top=100", graph);
  const partial = await graphPages(get, url, maxPages, (person) => {
    for (const email of person.emailAddresses ?? []) {
      rows.push({
        name: person.displayName ?? email.name ?? "",
        email: email.address,
        ...(markReadOnly && person.emailAddresses?.length !== 1
          ? { saved: false }
          : {}),
      });
    }
  });
  return { rows, partial };
}

async function graphDirectory(
  get: Get,
  source: "users" | "contacts",
  query?: string,
): Promise<Directory> {
  requireValid(query?.trim(), "Directory search needs a query.");
  const url = new URL(source + "?$select=displayName,mail&$top=100", graph);
  const value = query!.trim().replaceAll("'", "''");
  url.searchParams.set(
    "$filter",
    "startswith(displayName,'" + value + "') or startswith(mail,'" + value +
      "')",
  );
  const rows: Person[] = [];
  const partial = await graphPages(get, url, 5, (user) => {
    if (user.mail) {
      rows.push({
        name: user.displayName ?? "",
        email: user.mail,
        saved: false,
      });
    }
  });
  return { rows, partial };
}

async function graphFolders(get: Get): Promise<Directory> {
  const rows: Person[] = [];
  const folders = new Set<string>();
  let partial = false;
  async function discover(path: string) {
    const url = new URL(path + "?$select=id&$top=100", graph);
    const truncated = await graphPages(get, url, 1, ({ id }) => {
      requireValid(
        typeof id === "string" && /^[a-zA-Z0-9_+=/-]{1,1024}$/.test(id),
        "Invalid contact folder.",
      );
      if (folders.size < 5) folders.add(id);
      else if (!folders.has(id)) partial = true;
    });
    partial ||= truncated;
  }
  await discover("me/contactFolders");
  // Set iteration includes newly discovered children while breaking cycles.
  for (const id of folders) {
    const path = "me/contactFolders/" + encodeURIComponent(id);
    const [book, children] = await Promise.allSettled([
      graphContacts(get, path + "/contacts", 2),
      discover(path + "/childFolders"),
    ]);
    if (book.status === "fulfilled") {
      for (const row of book.value.rows) rows.push(row);
      partial ||= book.value.partial;
    }
    if (book.status === "rejected" || children.status === "rejected") {
      partial = true;
    }
  }
  return { rows, partial };
}

export async function readOAuthDirectory(
  provider: Provider,
  credentials: OAuthCredentials,
  save: (value: string) => Promise<void>,
  transport: Transport,
  query: string | undefined,
  config: Config,
): Promise<Directory> {
  const token = await oauthToken(
    provider,
    credentials,
    save,
    transport,
    config,
  );
  const get: Get = async (url) =>
    JSON.parse(
      (await request(url.href, {
        headers: { authorization: "Bearer " + token },
      }, transport)).text,
    );
  const google = provider === "google";
  const sources = [
    google
      ? googleContacts(get, "connections", undefined, config.markReadOnly)
      : graphContacts(get, "me/contacts", 5, config.markReadOnly),
  ];
  if (credentials.directory === true) {
    sources.push(
      google
        ? googleContacts(get, "people", query)
        : graphDirectory(get, "users", query),
    );
  }
  if (!google && credentials.orgContacts === true) {
    sources.push(graphDirectory(get, "contacts", query));
  }
  if (google && credentials.other === true) {
    sources.push(googleContacts(get, "otherContacts"));
  }
  if (!google && credentials.folders === true) {
    sources.push(
      graphFolders(get).then((book) => ({
        ...book,
        rows: !config.markReadOnly
          ? book.rows
          : book.rows.map((row) => ({ ...row, saved: false })),
      })),
    );
  }
  const results = await Promise.allSettled(sources);
  if (results.every((result) => result.status === "rejected")) {
    throw results[0].reason;
  }
  return {
    rows: results.flatMap((result) =>
      result.status === "fulfilled" ? result.value.rows : []
    ),
    partial: results.some((result) =>
      result.status === "rejected" || result.value.partial
    ),
  };
}
