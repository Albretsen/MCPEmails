import type { Person } from "./providers.ts";
import type { OAuthCredentials } from "./oauth-core.ts";
import { outlookTokenUrl } from "../outlook-graph.ts";
import * as core from "./oauth-core.ts";
export type { OAuthCredentials } from "./oauth-core.ts";

function config() {
  return {
    env: (key: string) => Deno.env.get(key),
    endpoint: outlookTokenUrl(Deno.env.get("OUTLOOK_TENANT_ID")),
  };
}
type Provider = "graph" | "google";
type Transport = (url: string, init: RequestInit) => Promise<Response>;
type Directory = { rows: Person[]; partial: boolean };
export async function oauthToken(
  provider: Provider,
  credentials: OAuthCredentials,
  save: (value: string) => Promise<void>,
  transport: Transport = fetch,
): Promise<string> {
  return core.oauthToken(provider, credentials, save, transport, config());
}

export async function readOAuthDirectory(
  provider: Provider,
  credentials: OAuthCredentials,
  save: (value: string) => Promise<void>,
  transport: Transport,
  query?: string,
): Promise<Directory> {
  return core.readOAuthDirectory(
    provider,
    credentials,
    save,
    transport,
    query,
    config(),
  );
}
