/** Opens a connected account on its platform. */
import type { PlatformClient, PlatformId, PlatformSecret } from "../contract.ts";
import { brevo } from "./brevo.ts";
import { mailchimp } from "./mailchimp.ts";
import { mailerlite } from "./mailerlite.ts";
import { mailjet } from "./mailjet.ts";
import { renew } from "./oauth.ts";
import { practice } from "./practice.ts";

export interface PlatformDeps {
  fetch: typeof fetch;
  now(): Date;
  env(name: string): string | undefined;
  /**
   * Called when a sign-in was renewed. Answers with the secret to use from now
   * on: the new one, or the one another process stored first.
   */
  renewed?(secret: PlatformSecret, old: PlatformSecret): Promise<PlatformSecret>;
  /** The practice platform's memory. */
  practice?: { read(account: string): Promise<unknown>; write(account: string, data: unknown): Promise<void> };
}

/** A sign-in that ends this soon is renewed before it is used. */
const RENEW_EARLY_MS = 2 * 60_000;

export function openPlatform(platform: PlatformId, secret: PlatformSecret, deps: PlatformDeps): PlatformClient {
  switch (platform) {
    case "mailchimp":
      return mailchimp(secret, deps);
    case "brevo":
      return brevo(fresh(secret, deps), deps);
    case "mailerlite":
      return mailerlite(secret, deps);
    case "mailjet":
      return mailjet(secret, deps);
    case "practice":
      return practice(secret, deps);
  }
}

/** The secret to use for the next Brevo call. One renewal at a time: a refresh token may work only once. */
function fresh(first: PlatformSecret, deps: PlatformDeps): () => Promise<PlatformSecret> {
  let secret = first;
  let renewing: Promise<void> | null = null;
  return async () => {
    if (secret.kind !== "oauth" || !secret.expiresAt) return secret;
    if (Date.parse(secret.expiresAt) - deps.now().getTime() > RENEW_EARLY_MS) return secret;
    renewing ??= (async () => {
      const old = secret;
      const next = await renew("brevo", old, {
        fetch: deps.fetch,
        now: deps.now,
        clientId: deps.env("NEWSLETTER_BREVO_CLIENT_ID") ?? "",
      });
      secret = deps.renewed ? await deps.renewed(next, old) : next;
    })().finally(() => renewing = null);
    await renewing;
    return secret;
  };
}
