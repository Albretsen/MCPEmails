import { BookReadError, classifyReadError } from "./search-audit.ts";
import ICAL from "npm:ical.js@2.2.1";
import { DOMParser } from "npm:@xmldom/xmldom@0.9.12";
import { pinnedDav } from "../calendar/dav-transport.ts";
import {
  type CardDavCredentials,
  discoverBooks,
  hosts,
} from "./carddav-shared.ts";

type Transport = (url: string, init: RequestInit) => Promise<Response>;

export function openCardDav(
  credentials: CardDavCredentials,
  transport: Transport = fetch,
) {
  // Unlisted origins must use pinned TLS for every request, including hops.
  const send = !hosts.includes(credentials.host)
    ? pinnedDav
    : (url: URL, init: RequestInit) => transport(url.href, init);
  return discoverBooks(credentials, send, (text) =>
    new DOMParser({
      onError: () => {
        throw new Error("Invalid CardDAV XML.");
      },
    }).parseFromString(text, "application/xml"));
}

export async function cardDav(
  credentials: CardDavCredentials,
  transport: Transport,
) {
  const client = await openCardDav(credentials, transport).catch((error) => {
    if (classifyReadError(error) !== "provider") throw error;
    throw new BookReadError("dav_discovery");
  });
  let failure: unknown;
  const rows: { name: string; email: string }[] = [];
  let partial = client.partial;
  let success = false;
  for (const book of client.books) {
    try {
      const items = await client.report(book);
      success = true;
      for (const item of items) {
        if (!item.data) {
          partial = true;
          continue;
        }
        try {
          const card = new ICAL.Component(ICAL.parse(item.data));
          if (card.name !== "vcard") throw new Error("Expected vCard.");
          const name = String(card.getFirstPropertyValue("fn") ?? "");
          for (const email of card.getAllProperties("email")) {
            rows.push({
              name,
              email: String(email.getFirstValue() ?? "").replace(
                /^mailto:/i,
                "",
              ),
            });
          }
        } catch {
          partial = true;
        }
      }
    } catch (error) {
      failure ??= error;
      partial = true;
    }
  }
  if (!success) {
    if (classifyReadError(failure) !== "provider") throw failure;
    throw new BookReadError("dav_report");
  }
  return { rows, partial };
}
