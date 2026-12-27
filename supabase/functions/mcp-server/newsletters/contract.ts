/**
 * Newsletters: the shapes every part agrees on.
 *
 * The customer connects the newsletter platform they already pay for. Their AI
 * app writes a draft there, an owner or admin approves it in the browser, and
 * THE PLATFORM sends it. Nothing here ever sends a newsletter from our servers
 * or through a customer's mailbox, and nothing here reads the people on a list.
 *
 * This folder is shared by the MCP server (Deno) and the web app (Node). Files
 * the web app imports must stay pure: no `Deno.*`, no Node builtins, relative
 * imports with the `.ts` extension, and every side effect passed in.
 */

// ── Platforms ───────────────────────────────────────────────────────────────

export const PLATFORM_IDS = ["mailchimp", "brevo", "mailerlite", "mailjet", "practice"] as const;
/** `practice` is a pretend platform for staging and tests. It never exists in production. */
export type PlatformId = (typeof PLATFORM_IDS)[number];

export function isPlatformId(value: unknown): value is PlatformId {
  return typeof value === "string" && (PLATFORM_IDS as readonly string[]).includes(value);
}

/** What the connected account is and can do. Never who is on its lists. */
export interface AccountInfo {
  /** The platform's own account id. Stable: used to tell two accounts apart. */
  id: string;
  name: string;
  /** IANA name, for example `Europe/Oslo`. Null when the platform does not say. */
  timeZone: string | null;
  /** The postal address on the platform account, on one line. */
  postalAddress: string | null;
  /** Whether the platform's plan includes scheduling. Null: the platform does not say. */
  canSchedule: boolean | null;
  planName: string | null;
}

/** A tag or segment: a named part of one list. */
export interface ListPart {
  id: string;
  kind: "segment" | "tag";
  name: string;
  people: number | null;
}

export interface ListInfo {
  id: string;
  name: string;
  people: number | null;
  /** "You get this email because …", when the platform stores one for the list. */
  reason: string | null;
  /** The sender the platform suggests for this list. */
  defaultFrom: { name: string; email: string } | null;
  parts: ListPart[];
  /** True when the platform has more parts than were read. */
  partsCut: boolean;
}

export interface Sender {
  email: string;
  name: string;
  /** Null: the platform does not say, so it is not held against the sender. */
  verified: boolean | null;
}

export interface Audience {
  listId: string;
  /** A tag or segment of that list. Null: everyone on it. */
  partId: string | null;
}

/** Everything the platform needs to store a draft. All strings are final. */
export interface DraftInput {
  /** The internal name shown in the platform's own overview. */
  title: string;
  subject: string;
  previewText: string;
  html: string;
  text: string;
  audience: Audience;
  fromName: string;
  fromEmail: string;
  replyTo: string;
}

/**
 * `paused`: stopped by somebody or by the platform itself. Before its send time
 * nobody has it. After that, some people may: Brevo stops a newsletter halfway
 * when the day's allowance is used up.
 */
export type CampaignState = "draft" | "scheduled" | "sending" | "sent" | "paused" | "unknown";

/** One newsletter as the platform holds it right now. */
export interface Campaign {
  id: string;
  state: CampaignState;
  subject: string;
  /** Null when the platform does not say. */
  previewText: string | null;
  /** Null when the caller did not ask for the content. */
  html: string | null;
  text: string | null;
  /**
   * Null when it is not exactly one list, or one part of one list: several
   * lists, exclusions, or conditions somebody set in the platform. Such a
   * newsletter cannot be approved here, because we could not say who gets it.
   */
  audience: Audience | null;
  audienceName: string | null;
  fromName: string;
  fromEmail: string;
  replyTo: string;
  /** ISO, UTC. */
  sendAt: string | null;
  sentAt: string | null;
  /** How many the platform says it will send to, or sent to. */
  people: number | null;
  /** Opens the newsletter in the platform. */
  editUrl: string | null;
}

export interface CampaignSummary {
  id: string;
  state: CampaignState;
  subject: string;
  audienceName: string | null;
  sendAt: string | null;
  sentAt: string | null;
  people: number | null;
  editUrl: string | null;
}

/**
 * Results as totals. A number the platform did not give is ABSENT, never 0:
 * a made-up zero becomes made-up advice. No opens: we do not track them.
 */
export interface Totals {
  recipients?: number;
  delivered?: number;
  clicked?: number;
  unsubscribed?: number;
  bounced?: number;
  complaints?: number;
  /** The most clicked links, as totals. */
  links?: { url: string; clicked: number }[];
  /** ISO, when the platform was asked. */
  asOf: string;
}

/**
 * One connected account on one platform.
 *
 * NOT HERE, ON PURPOSE: anything that returns the people on a list, adds or
 * imports contacts, sends now, or deletes. `no-addresses.test.ts` fails if a
 * platform file starts to call an endpoint that returns contacts.
 */
export interface PlatformClient {
  account(): Promise<AccountInfo>;
  lists(): Promise<ListInfo[]>;
  /** One list or part, counted now. One cheap call: used right before an approval. */
  count(audience: Audience): Promise<{ listName: string; partName: string | null; people: number | null }>;
  senders(): Promise<Sender[]>;
  /**
   * `made` is called as soon as the platform has given the draft an id, before
   * anything else is asked of it. From then on a failure is `unknown_outcome`:
   * the draft exists, and we do not know how much of it was saved.
   *
   * Neither this nor `updateDraft` reads the draft back. The caller does that,
   * so a read that fails is never taken for a write that failed.
   */
  createDraft(draft: DraftInput, made: (id: string) => Promise<void>): Promise<void>;
  /** Replaces the whole draft. The caller has already checked it was not edited elsewhere. */
  updateDraft(id: string, draft: DraftInput): Promise<void>;
  /** `content: true` also reads the HTML and text. */
  read(id: string, options?: { content?: boolean }): Promise<Campaign>;
  /** Newest first, made here or in the platform. No content. */
  recent(limit: number): Promise<CampaignSummary[]>;
  /** One address, always one of the customer's own. */
  sendTest(id: string, email: string): Promise<void>;
  /** `at` is on a quarter hour. Resolves only when the platform accepted it. */
  schedule(id: string, at: Date): Promise<void>;
  /** Back to a draft. */
  unschedule(id: string): Promise<void>;
  results(id: string): Promise<Totals>;
  /** Takes one address off one list. The answer is thrown away: it holds the contact. */
  unsubscribe(listId: string, email: string): Promise<void>;
  /** Stores a picture at the platform and returns its public https address. */
  uploadPicture?(file: { name: string; type: string; bytes: Uint8Array }): Promise<string>;
}

/** What the customer's sign-in or key looks like once decrypted. Stored as JSON, encrypted. */
export type PlatformSecret =
  | { kind: "oauth"; accessToken: string; refreshToken?: string; /** ISO */ expiresAt?: string; /** Mailchimp: the account's own API host. */ apiUrl?: string }
  | { kind: "key"; key: string; secret?: string };

// ── When a platform says no ────────────────────────────────────────────────

/**
 * - `reconnect`: the sign-in or key no longer works.
 * - `plan`: the platform's plan does not include this.
 * - `not_found`: the draft or list is gone.
 * - `too_late`: sending has started, or it is no longer a draft.
 * - `refused`: the platform refused what we sent; `detail` says why.
 * - `no_people`: the platform found no recipients for this audience.
 * - `busy`: rate limited; nothing was changed.
 * - `unavailable`: no answer to a question that changes nothing.
 * - `unknown_outcome`: no clear answer to a call that MAY have worked. Look
 *   the state up before anything is tried again.
 */
export type PlatformErrorKind =
  | "reconnect" | "plan" | "not_found" | "too_late"
  | "refused" | "no_people" | "busy" | "unavailable" | "unknown_outcome";

export class PlatformError extends Error {
  readonly kind: PlatformErrorKind;
  readonly platform: PlatformId;
  /** The platform's own words, cut short and safe to show. Never an address of a contact. */
  readonly detail: string | null;
  constructor(platform: PlatformId, kind: PlatformErrorKind, detail: string | null = null) {
    super(`${platform}: ${kind}`);
    this.name = "PlatformError";
    this.platform = platform;
    this.kind = kind;
    this.detail = detail;
  }
}

// ── Stored states ──────────────────────────────────────────────────────────

/** `newsletters.status`. What is true at the platform, as far as we know. */
export type NewsletterStatus =
  | "draft" | "waiting"
  /** An approval is being carried out at this moment. Also the lock that lets only one in. */
  | "scheduling"
  | "scheduled" | "sending" | "sent" | "unknown" | "gone";

/** `newsletter_requests.status`. */
export type RequestStatus =
  | "waiting"
  /** Claimed by an approval; the platform is being asked. */
  | "scheduling"
  /** The platform confirmed the time (or, for `unsubscribe`, `done`). */
  | "scheduled" | "done"
  | "rejected" | "expired"
  /** The draft was changed or the request was taken back before a decision. */
  | "withdrawn"
  /** Scheduled, then called off before it was sent. */
  | "cancelled"
  /** The platform said no. Nothing is scheduled. */
  | "failed"
  /** No clear answer. Being looked up. */
  | "unknown";

/**
 * The one word a tool answer, the card and the pages use. A fixed set, and
 * none but `sent` contains "sent": a model reads "test_sent" as sent.
 */
export type PublicStatus =
  | "draft" | "waiting_for_approval" | "scheduled" | "sending" | "sent"
  | "rejected" | "expired" | "cancelled" | "unknown" | "gone";

// ── Limits ─────────────────────────────────────────────────────────────────

export const LIMITS = {
  subject: 150,
  previewText: 200,
  /** Characters of Markdown. */
  body: 40_000,
  /** Bytes of final HTML. Gmail cuts a message off at 102 KB. */
  html: 100_000,
  note: 500,
  /** What an app marks as not told to it: how many statements, and characters in each. */
  unconfirmed: 20,
  statement: 300,
  /** Lists read per account, and parts per list. */
  lists: 100,
  parts: 100,
  recent: 10,
  /** People one removal request can hold. */
  removals: 20,
  pictureBytes: 5_000_000,
} as const;

/** Mailchimp only sends on the quarter hour, so every platform does here. */
export const QUARTER_MS = 15 * 60_000;
/** The earliest time a newsletter can be asked for or approved. */
export const EARLIEST_MS = 15 * 60_000;
/** A request closes this long before the send time. A late approval sends nothing. */
export const DECIDE_BEFORE_MS = 10 * 60_000;
/** A scheduled newsletter can be cancelled until this long before the send time. */
export const CANCEL_BEFORE_MS = 5 * 60_000;
/** A list that changed by at least this share AND this many people is shown again. */
export const LIST_CHANGE = { share: 0.1, people: 20 } as const;

export function listChanged(before: number | null, now: number | null): boolean {
  if (before === null || now === null) return false;
  const difference = Math.abs(now - before);
  return difference >= LIST_CHANGE.people && difference >= before * LIST_CHANGE.share;
}
