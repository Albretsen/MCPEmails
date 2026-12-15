import type { Person } from "./person.ts";
import { validateSnapshot } from "./vcf.ts";
import { cardDav } from "./carddav.ts";
import type { CardDavCredentials } from "./carddav-shared.ts";
import { requireValid } from "../calendar/model.ts";
import { type OAuthCredentials, readOAuthDirectory } from "./oauth.ts";

export type Credentials =
  | CardDavCredentials
  | OAuthCredentials
  | { cards: Person[] };
export type ProviderName = "google" | "graph" | "carddav" | "vcf";
export type { Person } from "./person.ts";
type Transport = (url: string, init: RequestInit) => Promise<Response>;

export function readDirectory(
  provider: ProviderName,
  credentials: Credentials,
  save: (refresh: string) => Promise<void>,
  transport: Transport = fetch,
  query?: string,
): Promise<{ rows: Person[]; partial: boolean }> {
  if (provider === "vcf" && "cards" in credentials) {
    return Promise.resolve({
      rows: validateSnapshot(credentials.cards),
      partial: false,
    });
  }
  if (provider === "carddav" && "host" in credentials) {
    return cardDav(credentials, transport);
  }
  requireValid(
    (provider === "google" || provider === "graph") && "refresh" in credentials,
    "Invalid contact provider.",
  );
  return readOAuthDirectory(provider, credentials, save, transport, query);
}
