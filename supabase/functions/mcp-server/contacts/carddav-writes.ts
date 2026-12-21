import ICAL from "npm:ical.js@2.2.1";
import { parseCard, prepareCardDav as prepare } from "./carddav-core.ts";
import { openCardDav } from "./carddav.ts";
import type { CardDavCredentials } from "./carddav-shared.ts";
import { type Change, type Prepared, type Transport } from "./write-model.ts";

export async function prepareCardDav(
  credentials: CardDavCredentials,
  change: Change,
  reviewId: string,
  transport: Transport = fetch,
): Promise<Prepared> {
  const client = await openCardDav(credentials, transport);
  return prepare(client, change, reviewId, (data) => parseCard(ICAL, data));
}
