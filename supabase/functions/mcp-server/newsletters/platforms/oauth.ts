/** Sign-in on the platform's own page: Mailchimp and Brevo. */
import { PlatformError, type PlatformId, type PlatformSecret } from "../contract.ts";
import { request } from "./http.ts";
import { MAILCHIMP_API_HOST } from "./mailchimp.ts";

const MAILCHIMP = "https://login.mailchimp.com/oauth2";
const BREVO = "https://oauth.brevo.com/realms/partner/oauth";
/** contacts: list names and sizes, and taking one person off a list. */
const BREVO_SCOPES = "account:read campaigns.email:read campaigns.email:write contacts:read contacts:write";

interface Net {
  fetch: typeof fetch;
  now(): Date;
}

const noSignIn = (platform: PlatformId) => new PlatformError(platform, "refused", "This platform has no sign-in.");

export function signInUrl(
  platform: PlatformId,
  o: { clientId: string; redirectUri: string; state: string; codeChallenge: string },
): string {
  const query = new URLSearchParams({
    response_type: "code",
    client_id: o.clientId,
    redirect_uri: o.redirectUri,
    state: o.state,
  });
  if (platform === "mailchimp") return `${MAILCHIMP}/authorize?${query}`;
  if (platform !== "brevo") throw noSignIn(platform);
  query.set("scope", BREVO_SCOPES);
  query.set("code_challenge", o.codeChallenge);
  query.set("code_challenge_method", "S256");
  return `${BREVO}/authorize?${query}`;
}

export async function exchangeCode(
  platform: PlatformId,
  o: Net & { code: string; clientId: string; redirectUri: string; clientSecret?: string; codeVerifier?: string },
): Promise<PlatformSecret> {
  const form = new URLSearchParams({
    grant_type: "authorization_code",
    client_id: o.clientId,
    redirect_uri: o.redirectUri,
    code: o.code,
  });
  if (platform === "mailchimp") {
    form.set("client_secret", o.clientSecret ?? "");
    const token = await tokenCall(platform, o, `${MAILCHIMP}/token`, form);
    const meta = await request(platform, o.fetch, {
      method: "GET",
      url: `${MAILCHIMP}/metadata`,
      headers: { authorization: `OAuth ${token.access_token}` },
    });
    if (!MAILCHIMP_API_HOST.test(meta?.api_endpoint ?? "")) throw new PlatformError(platform, "reconnect");
    return { kind: "oauth", accessToken: token.access_token, apiUrl: meta.api_endpoint };
  }
  if (platform !== "brevo") throw noSignIn(platform);
  form.set("code_verifier", o.codeVerifier ?? "");
  return brevoSecret(await tokenCall(platform, o, `${BREVO}/token`, form), o.now());
}

/** Brevo access tokens live an hour. */
export async function renew(
  platform: PlatformId,
  secret: PlatformSecret,
  o: Net & { clientId: string },
): Promise<PlatformSecret> {
  if (platform !== "brevo" || secret.kind !== "oauth" || !secret.refreshToken) {
    throw new PlatformError(platform, "reconnect");
  }
  const form = new URLSearchParams({
    grant_type: "refresh_token",
    client_id: o.clientId,
    refresh_token: secret.refreshToken,
  });
  return brevoSecret(await tokenCall(platform, o, `${BREVO}/token`, form), o.now(), secret.refreshToken);
}

/** Mailchimp has no such endpoint: the customer removes the app there. */
export async function revoke(
  platform: PlatformId,
  secret: PlatformSecret,
  o: { fetch: typeof fetch; env(name: string): string | undefined },
): Promise<void> {
  if (platform !== "brevo" || secret.kind !== "oauth") return;
  await request(platform, o.fetch, {
    method: "POST",
    url: `${BREVO}/revoke`,
    form: new URLSearchParams({ client_id: o.env("NEWSLETTER_BREVO_CLIENT_ID") ?? "", token: secret.refreshToken ?? secret.accessToken }),
    discard: true,
  });
}

async function tokenCall(platform: PlatformId, o: Net, url: string, form: URLSearchParams) {
  let token;
  try {
    // No newsletter can change here, so no answer is just "unavailable".
    token = await request(platform, o.fetch, { method: "POST", url, form, changes: false });
  } catch (error) {
    // A code or refresh token that is refused means signing in again.
    if (error instanceof PlatformError && error.kind === "refused") throw new PlatformError(platform, "reconnect");
    throw error;
  }
  if (!token?.access_token) throw new PlatformError(platform, "reconnect");
  return token;
}

function brevoSecret(
  token: { access_token: string; refresh_token?: string; expires_in?: number },
  now: Date,
  oldRefresh?: string,
): PlatformSecret {
  return {
    kind: "oauth",
    accessToken: token.access_token,
    refreshToken: token.refresh_token ?? oldRefresh,
    expiresAt: new Date(now.getTime() + (token.expires_in ?? 3600) * 1000).toISOString(),
  };
}
