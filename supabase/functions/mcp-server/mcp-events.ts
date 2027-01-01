// Staging only. The dispatcher gates both discovery and requests on the
// credential's permissions. Re-check the selected mailbox on every refresh.
import { parseWebhookUrl } from "../client-api/webhooks/url-guard.ts";
import { isEmailWatchFilters } from "./email-watch-scan.ts";
import { validSecret, verifyCallback } from "./mcp-events-transport.ts";

type Fields = Record<string, unknown>;
interface Dependencies {
  authorize(args: Fields): Promise<void>;
  save(input: { id: string; args: Fields; url: string; secret: string; expires: string }): Promise<void>;
  remove(id: string): Promise<void>;
  verify?: typeof verifyCallback;
}
type Reply = { result: Fields } | { error: { code: number; message: string; data?: Fields } };

const inbox = { type: "string", format: "uuid", description: "Mailbox ID from inbox_list." };
const received = {
  name: "email.received",
  description: "A new message arrives in the selected INBOX and matches all supplied filters. Use email_read for the message. No replay.",
  delivery: ["webhook"],
  inputSchema: {
    type: "object",
    properties: {
      inbox_id: inbox,
      from: { type: "string", format: "email", minLength: 1, maxLength: 200, description: "Exact sender address." },
      subject: { type: "string", minLength: 1, maxLength: 200, description: "Literal subject substring, ignoring case." },
      has_attachment: { type: "boolean", description: "Filter by attachment presence." },
    },
    required: ["inbox_id"],
    additionalProperties: false,
  },
  payloadSchema: {
    type: "object",
    properties: { inbox_id: inbox, message_id: { type: "string", description: "Message ID for email_read." } },
    required: ["inbox_id", "message_id"],
    additionalProperties: false,
  },
};

const invalid = { error: { code: -32602, message: "Invalid event parameters" } };
const unavailable = { error: { code: -32603, message: "Could not update the event subscription" } };
const isObject = (v: unknown): v is Fields => !!v && typeof v === "object" && !Array.isArray(v);
const day = 86_400_000;
function validUrl(url: unknown): url is string {
  if (typeof url !== "string" || url.length > 4096 || !/^https:\/\//i.test(url) || /[\s#\\]/.test(url)) return false;
  return parseWebhookUrl(url).ok;
}

async function digest(parts: unknown[]) {
  const bytes = new TextEncoder().encode(JSON.stringify(parts));
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join("");
}

// Bound verification caching to this isolate. Store only digests. A signing
// key rotation requires fresh proof even if the destination stays the same.
const verified = new Map<string, number>();
async function challenge(actor: string, url: string, secret: string, id: string, verify: typeof verifyCallback) {
  const key = await digest([actor, url, secret]);
  if ((verified.get(key) ?? 0) > Date.now()) return true;
  if (!await verify(url, secret, id)) return false;
  if (verified.size >= 256) verified.delete(verified.keys().next().value!);
  verified.set(key, Date.now() + 300_000);
  return true;
}

export async function handleEvents(method: string, params: unknown, actorId: string, deps: Dependencies): Promise<Reply> {
  if (method === "events/list") {
    if (params != null && (!isObject(params) || params.cursor != null)) return invalid;
    return { result: { events: [received] } };
  }
  if (method !== "events/subscribe" && method !== "events/unsubscribe") {
    return { error: { code: -32601, message: "Method not found" } };
  }
  if (!isObject(params) || params.name !== received.name || !isObject(params.arguments) || !isObject(params.delivery)) return invalid;
  const { inbox_id, ...filters } = params.arguments;
  const { mode, url, secret } = params.delivery;
  if (typeof inbox_id !== "string" || !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(inbox_id) ||
    !isEmailWatchFilters(filters) || mode !== "webhook" || !validUrl(url)) return invalid;

  // Flat primitive-only arguments. Exclude TTL, secret, metadata and cursor
  // from identity so renewals never replace the mailbox scan checkpoint.
  const args = { inbox_id: inbox_id.toLowerCase(), ...filters };
  const entries = Object.entries(args).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
  const id = "sub_" + await digest([actorId, url, received.name, entries]);
  if (method === "events/unsubscribe") {
    // The credential can stop its own subscription even after losing the mailbox.
    try {
      await deps.remove(id);
      return { result: {} };
    } catch {
      return unavailable;
    }
  }

  const ttl = params.ttlMs ?? day;
  if (!validSecret(secret) || !Number.isSafeInteger(ttl) || typeof ttl !== "number" || ttl <= 0 ||
    params.cursor != null) return invalid;
  try {
    await deps.authorize(args);
  } catch {
    return { error: { code: -32602, message: "Mailbox unavailable for event subscriptions" } };
  }
  const ok = await challenge(actorId, url, secret, id, deps.verify ?? verifyCallback).catch(() => false);
  if (!ok) {
    return { error: { code: -32015, message: "CallbackEndpointError", data: { reason: "challenge_failed" } } };
  }
  // Grant finite leases, with a minimum of one minute to prevent refresh loops.
  const expires = new Date(Date.now() + Math.min(day, Math.max(60_000, ttl))).toISOString();
  try {
    await deps.save({ id, args, url, secret, expires });
  } catch {
    return unavailable;
  }
  return { result: { id, refreshBefore: expires, cursor: null, truncated: false } };
}
