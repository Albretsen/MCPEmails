/**
 * The one way a platform is called, so that timeouts, redirects and errors mean
 * the same everywhere. Error messages never carry a URL, a secret or a body:
 * URLs can hold an address and bodies can hold a contact.
 */
import { PlatformError, QUARTER_MS, type CampaignState, type PlatformId, type Totals } from "../contract.ts";

const TIMEOUT_MS = 15_000;
const MAX_BYTES = 5_000_000;

export interface Call {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  url: string;
  headers?: Record<string, string>;
  json?: unknown;
  form?: URLSearchParams;
  /** Whether no clear answer means "it may have happened". Default: every method but GET. */
  changes?: boolean;
  /** The answer is not wanted (or holds a contact): a 2xx is enough and the body is never read. */
  discard?: boolean;
  /**
   * Set by `account()` only. Everywhere else a 403 means "you may not do this",
   * not that the sign-in is dead.
   */
  account?: boolean;
}

// deno-lint-ignore no-explicit-any
export async function request(platform: PlatformId, fetcher: typeof fetch, call: Call): Promise<any> {
  const changes = call.changes ?? call.method !== "GET";
  const lost = () => new PlatformError(platform, changes ? "unknown_outcome" : "unavailable");
  // Only a GET is ever tried twice.
  const tries = call.method === "GET" ? 2 : 1;
  for (let attempt = 1;; attempt++) {
    const headers: Record<string, string> = { accept: "application/json", ...call.headers };
    if (call.json !== undefined) headers["content-type"] = "application/json";
    if (call.form) headers["content-type"] = "application/x-www-form-urlencoded";
    let status: number;
    let text: string;
    try {
      const response = await fetcher(call.url, {
        method: call.method,
        headers,
        body: call.form ? call.form.toString() : call.json === undefined ? undefined : JSON.stringify(call.json),
        redirect: "error",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      status = response.status;
      if (status < 300 && call.discard) {
        await response.body?.cancel().catch(() => {});
        return null;
      }
      text = await readCapped(response);
    } catch {
      if (attempt < tries) continue;
      throw lost();
    }
    if (status >= 500) {
      if (attempt < tries) continue;
      throw lost();
    }
    let body: unknown = null;
    let unreadable = false;
    if (text) {
      try {
        body = JSON.parse(text);
      } catch {
        unreadable = true;
      }
    }
    if (status >= 300) throw refusal(platform, status, body, call.account === true);
    if (unreadable) throw lost();
    return body;
  }
}

async function readCapped(response: Response): Promise<string> {
  if (!response.body) return "";
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = "";
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    size += value.byteLength;
    if (size > MAX_BYTES) {
      await reader.cancel().catch(() => {});
      throw new Error("answer too large");
    }
    text += decoder.decode(value, { stream: true });
  }
}

const PLAN_WORDS =
  /upgrade|billing|payment required|not_enough_credits|(your|paid|pricing|current|advanced|higher) plan|plans? (does not|doesn't) (include|support|allow)|not available on (every|all|this) plan/i;

function refusal(platform: PlatformId, status: number, body: unknown, account: boolean): PlatformError {
  if (status === 429) return new PlatformError(platform, "busy");
  if (status === 404) return new PlatformError(platform, "not_found");
  const words = platformWords(body);
  // Brevo checks recipients even when saving a draft. Other invalid_parameter
  // errors (for example a bad sender) must keep their own explanation.
  if (platform === "brevo" && status === 400 &&
    /^There are no contacts associated with the given recipients info[.]? invalid_parameter$/i.test(words)) {
    return new PlatformError(platform, "no_people");
  }
  if (platform === "brevo" && status === 400 &&
    /^Test emails cannot be sent to non-existent\/blacklisted\/without-contact-list users[.]? invalid_parameter$/i.test(words)) {
    return new PlatformError(platform, "refused", "Choose a connected inbox that is already a contact on a Brevo list and can receive email.");
  }
  if (status === 402 || (status !== 401 && PLAN_WORDS.test(words))) {
    return new PlatformError(platform, "plan", clean(words));
  }
  if (status === 401 || (status === 403 && account)) return new PlatformError(platform, "reconnect");
  return new PlatformError(platform, "refused", clean(words));
}

/** The platform's own explanation, wherever this platform puts it. */
function platformWords(body: unknown): string {
  if (!body || typeof body !== "object") return "";
  // deno-lint-ignore no-explicit-any
  const b = body as any;
  const parts: unknown[] = [b.detail, b.message, b.ErrorMessage, b.error_description, b.code];
  if (b.errors && typeof b.errors === "object") {
    for (const error of Object.values(b.errors).slice(0, 3)) {
      // deno-lint-ignore no-explicit-any
      const e = error as any;
      parts.push(Array.isArray(e) ? e[0] : e?.message);
    }
  }
  if (!parts.some((part) => typeof part === "string")) parts.push(b.title, b.error);
  return parts.filter((part) => typeof part === "string" && part).join(" ");
}

/** Cut short, and with anything that looks like an address taken out BEFORE cutting. */
export function clean(words: string): string | null {
  const text = words
    .replace(/[^\s<>()"',;:=/?&]+(@|%40)[^\s<>()"',;:=/?&]+/gi, "[address]")
    // deno-lint-ignore no-control-regex
    .replace(/[\u0000-\u001f\s]+/g, " ")
    .trim()
    .slice(0, 200);
  return text || null;
}

/** An id that goes into a path. Anything else could walk to another endpoint. */
export function seg(platform: PlatformId, id: string): string {
  if (!/^[A-Za-z0-9_-]+$/.test(id)) throw new PlatformError(platform, "not_found");
  return id;
}

export function onQuarter(platform: PlatformId, at: Date): string {
  if (!(at.getTime() % QUARTER_MS === 0)) {
    throw new PlatformError(platform, "refused", "The time is not on a quarter hour.");
  }
  return at.toISOString().replace(".000Z", "Z");
}

/**
 * A refused change to a campaign that has moved on is `too_late`, whatever words
 * the platform used for it: its state is asked instead of its text being parsed.
 */
export async function orTooLate<T>(
  platform: PlatformId,
  change: () => Promise<T>,
  state: () => Promise<CampaignState>,
  late: CampaignState[],
): Promise<T> {
  try {
    return await change();
  } catch (error) {
    if (error instanceof PlatformError && error.kind === "refused") {
      const now = await state().catch(() => null);
      if (now && late.includes(now)) throw new PlatformError(platform, "too_late");
    }
    throw error;
  }
}

/**
 * For what is asked after something was already saved or changed. Whatever goes
 * wrong now, we do not know how much of it is in place.
 */
export async function afterChange<T>(platform: PlatformId, step: () => Promise<T>): Promise<T> {
  try {
    return await step();
  } catch (error) {
    if (error instanceof PlatformError) throw new PlatformError(platform, "unknown_outcome", error.detail);
    throw error;
  }
}

export function num(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

export function iso(value: unknown): string | null {
  if (typeof value !== "string" || !value) return null;
  const time = new Date(value);
  return Number.isNaN(time.getTime()) ? null : time.toISOString();
}

/** Leaves out every number the platform did not give. */
export function totals(asOf: Date, values: Omit<Totals, "asOf">): Totals {
  const known = Object.entries(values).filter(([, value]) => value !== undefined);
  return { ...Object.fromEntries(known), asOf: asOf.toISOString() };
}

export function base64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}
