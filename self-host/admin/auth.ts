// Sign-in for the single operator: a login form (so password managers work)
// and an HMAC-signed session cookie. There is no session store: the cookie
// carries its own expiry, and the signing key is derived from ADMIN_PASSWORD,
// so changing the password signs everyone out.

export const SESSION_COOKIE = "mcpe_admin";
export const SESSION_DAYS = 7;
export const ADMIN_USERNAME = "admin";

const encoder = new TextEncoder();

function base64Url(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** Constant-time string comparison (the length still leaks, which is fine here). */
export function timingSafeEqual(a: string, b: string): boolean {
  const x = encoder.encode(a), y = encoder.encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

export function checkCredentials(username: string, password: string, adminPassword: string): boolean {
  // Evaluate both so a wrong username takes as long as a wrong password.
  const userOk = timingSafeEqual(username, ADMIN_USERNAME);
  const passOk = adminPassword !== "" && timingSafeEqual(password, adminPassword);
  return userOk && passOk;
}

export class Sessions {
  #key: Promise<CryptoKey>;

  constructor(adminPassword: string, private now: () => number = Date.now) {
    this.#key = crypto.subtle.importKey(
      "raw",
      encoder.encode("mcpemails-admin-session:" + adminPassword),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign"],
    );
  }

  async #sign(data: string): Promise<string> {
    return base64Url(new Uint8Array(await crypto.subtle.sign("HMAC", await this.#key, encoder.encode(data))));
  }

  /** A new token: "<expiry ms>.<nonce>.<signature>". */
  async issue(): Promise<string> {
    const payload = `${this.now() + SESSION_DAYS * 86_400_000}.${base64Url(crypto.getRandomValues(new Uint8Array(9)))}`;
    return `${payload}.${await this.#sign(payload)}`;
  }

  async verify(token: string | undefined): Promise<boolean> {
    if (!token) return false;
    const parts = token.split(".");
    if (parts.length !== 3) return false;
    const [expiry, nonce, signature] = parts;
    if (!/^\d+$/.test(expiry) || Number(expiry) < this.now()) return false;
    return timingSafeEqual(signature, await this.#sign(`${expiry}.${nonce}`));
  }
}

export function readCookie(req: Request, name: string): string | undefined {
  for (const part of (req.headers.get("cookie") ?? "").split(/;\s*/)) {
    const eq = part.indexOf("=");
    if (eq > 0 && part.slice(0, eq) === name) return part.slice(eq + 1);
  }
  return undefined;
}

export function sessionCookie(value: string, path: string, maxAgeSeconds: number): string {
  return `${SESSION_COOKIE}=${value}; Path=${path || "/"}; Max-Age=${maxAgeSeconds}; HttpOnly; Secure; SameSite=Strict`;
}

/**
 * CSRF guard for state-changing requests: the browser must say the request
 * comes from this origin. Sec-Fetch-Site when sent (every current browser),
 * otherwise Origin against the forwarded or direct Host.
 */
export function isSameOrigin(req: Request): boolean {
  const site = req.headers.get("sec-fetch-site");
  if (site) return site === "same-origin";
  const origin = req.headers.get("origin");
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  if (!origin || !host) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

/** Failed sign-ins per client: 5 failures lock that client out for 15 minutes. */
export class LoginThrottle {
  #failures = new Map<string, { count: number; lockedUntil: number }>();

  constructor(private maxFailures = 5, private lockMs = 15 * 60_000, private now: () => number = Date.now) {}

  isLocked(client: string): boolean {
    const entry = this.#failures.get(client);
    return !!entry && entry.lockedUntil > this.now();
  }

  fail(client: string): void {
    const entry = this.#failures.get(client);
    const expired = entry && entry.lockedUntil !== 0 && entry.lockedUntil <= this.now();
    const count = (entry && !expired ? entry.count : 0) + 1;
    this.#failures.set(client, { count, lockedUntil: count >= this.maxFailures ? this.now() + this.lockMs : 0 });
  }

  succeed(client: string): void {
    this.#failures.delete(client);
  }
}

/** Client address as seen by the reverse proxy in front (first X-Forwarded-For hop). */
export function clientAddress(req: Request): string {
  return (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "unknown";
}
