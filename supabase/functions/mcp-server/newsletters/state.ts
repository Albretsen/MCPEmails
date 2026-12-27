/** What the platform says right now, how our own rows follow it, and what is shown of it. */
import { CANCEL_BEFORE_MS, LIMITS, listChanged, PlatformError } from "./contract.ts";
import type { Campaign, CampaignState, ListInfo, PlatformClient, PublicStatus } from "./contract.ts";
import type { Answer, Deps, Look } from "./core.ts";
import { badLinks, dateProblems, findFacts, findLinks, findPlaceholders, missingPictures, requiredParts, stillSaid } from "./checks.ts";
import { htmlToText } from "./layout.ts";
import { deadLinks } from "./links.ts";
import { PLATFORM_INFO } from "./platforms/info.ts";
import type { NewsletterPolicy } from "./rollout.ts";
import {
  audienceOf, audit, beingWritten, connectionById, type ConnectionRow, hashBefore, isMark, lastRequest, many, moveNewsletter, moveRequest,
  type NewsletterDbRow, one, openConnection, type RequestRow, sameWrite,
} from "./store.ts";
import type { NewsletterView, Problem, ProblemCode, Refusal, RefusalCode } from "./views.ts";

export function no(code: RefusalCode, detail: string | null = null, more: Partial<Refusal> = {}): Refusal {
  return { ok: false, code, detail, ...more };
}

const REFUSAL_FOR = {
  reconnect: "reconnect", plan: "platform_plan", not_found: "gone", too_late: "is_sending", refused: "platform_refused",
  no_people: "no_people", busy: "platform_busy", unavailable: "platform_unavailable", unknown_outcome: "unknown_outcome",
} as const;

/** Opens the account and runs calls on it. The platform's "no" becomes a refusal, and a dead sign-in is remembered. */
export async function guarded<T>(
  deps: Deps, connection: ConnectionRow, run: (client: PlatformClient) => Promise<Answer<T>>,
): Promise<Answer<T>> {
  try {
    return await run(await openConnection(deps, connection));
  } catch (error) {
    if (!(error instanceof PlatformError)) throw error;
    if (error.kind === "reconnect") {
      connection.status = "expired";
      await many(deps.db.from("newsletter_connections").update({ status: "expired" }).eq("id", connection.id).select("id"));
    }
    return no(REFUSAL_FOR[error.kind], error.detail);
  }
}

// ── Fingerprints ────────────────────────────────────────────────────────────

async function sha256(value: unknown): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(value)));
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");
}

export const tidy = (html: string | null) => (html ?? "").replace(/\r\n?/g, "\n").trim();

/** Of everything a person approves except the number of people and the time: text, subject, sender and list. */
export async function fingerprint(c: Campaign): Promise<string> {
  return await sha256([
    c.subject.trim(), c.previewText?.trim() ?? null, c.fromName.trim(), c.fromEmail.toLowerCase(), c.replyTo.toLowerCase(),
    c.audience?.listId ?? null, c.audience?.partId ?? null, tidy(c.html),
  ]);
}

/** Kept with a request, so the page can say WHAT changed since it was asked for. */
export async function askedOf(c: Campaign): Promise<Record<string, string>> {
  return { subject: c.subject.trim(), previewText: c.previewText?.trim() ?? "", from: `${c.fromName.trim()} <${c.fromEmail.toLowerCase()}>`, text: await sha256(tidy(c.html)) };
}

export function lookOf(row: ConnectionRow): Look {
  return {
    businessName: row.business_name ?? row.account_name, postalAddress: row.postal_address ?? "",
    reason: row.reason ?? "", logoUrl: row.logo_url, color: row.brand_color,
  };
}

export const lookHash = (look: Look) =>
  sha256([look.businessName, look.postalAddress, look.reason, look.logoUrl, look.color]);

/** Why this account can only save drafts, or null. */
export function schedulingBlock(policy: NewsletterPolicy, row: ConnectionRow): "drafts_only" | "platform_plan" | null {
  // Switching on this account cannot override a provider restriction.
  if (row.platform_can_schedule === false) return "platform_plan";
  return !policy.scheduling || !row.can_schedule || !PLATFORM_INFO[row.platform].schedules ? "drafts_only" : null;
}

// ── Finding a newsletter ────────────────────────────────────────────────────

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A newsletter made in the platform has no row here. Its id names the account and the platform's own id. */
export const externalId = (connection: string, platformId: string) => `ext-${connection.slice(0, 8)}-${platformId}`;

export type Found =
  | { made: "here"; connection: ConnectionRow; row: NewsletterDbRow; request: RequestRow | null }
  | { made: "platform"; connection: ConnectionRow; platformId: string };

/** `access` null: a person in the browser, who may see every account of the workspace. */
export async function find(deps: Deps, workspaceId: string, access: string[] | null, id: unknown): Promise<Found | null> {
  if (typeof id !== "string") return null;
  if (UUID.test(id)) {
    const row = await one<NewsletterDbRow>(deps.db.from("newsletters").select("*").eq("workspace_id", workspaceId).eq("id", id).maybeSingle());
    if (!row || (access && !access.includes(row.connection_id))) return null;
    const [connection, request] = await Promise.all([connectionById(deps, workspaceId, row.connection_id), lastRequest(deps, row.id)]);
    return connection && { made: "here", connection, row, request };
  }
  const parts = /^ext-([0-9a-f]{8})-([\w.-]{1,200})$/.exec(id);
  if (!parts) return null;
  const connections = await many<ConnectionRow>(deps.db.from("newsletter_connections").select("*").eq("workspace_id", workspaceId));
  const matches = connections.filter((c) => c.id.startsWith(parts[1]) && (!access || access.includes(c.id)));
  if (matches.length !== 1) return null;
  // Saved here after all: use our own row, which knows more.
  const row = await one<{ id: string }>(deps.db.from("newsletters").select("id")
    .eq("connection_id", matches[0].id).eq("platform_id", parts[2]).maybeSingle());
  return row ? await find(deps, workspaceId, access, row.id) : { made: "platform", connection: matches[0], platformId: parts[2] };
}

// ── What the platform says now ──────────────────────────────────────────────

export interface Now {
  /** Null: the platform no longer has it. */
  campaign: Campaign | null;
  hash: string | null;
  /** Null: not counted. */
  audience: { listName: string; partName: string | null; people: number | null } | null;
  listGone: boolean;
  /** ISO. */
  at: string;
}

const gone = (error: unknown): null => {
  if (error instanceof PlatformError && error.kind === "not_found") return null;
  throw error;
};

export async function readNow(deps: Deps, client: PlatformClient, row: NewsletterDbRow): Promise<Now> {
  const asked = audienceOf(row);
  const over = row.status === "sent";
  const [campaign, counted] = await Promise.all([
    client.read(row.platform_id, { content: true }).catch(gone),
    over ? null : client.count(asked).catch(gone),
  ]);
  let audience = counted;
  const actual = campaign?.audience ?? null;
  if (campaign && !over && (actual?.listId !== asked.listId || actual?.partId !== asked.partId)) {
    // Somebody chose other people in the platform. Count those, never the old ones.
    audience = actual ? await client.count(actual).catch(gone) : null;
  }
  return {
    campaign, audience, at: deps.now().toISOString(),
    hash: campaign ? await fingerprint(campaign) : null,
    listGone: !!campaign && !over && !!actual && !audience,
  };
}

/** How long an approval may take, and how long a platform may take to show a new state. */
const SETTLE_MS = 2 * 60_000;
const age = (deps: Deps, iso: string | null): number => iso ? deps.now().getTime() - Date.parse(iso) : Infinity;
const inMinutes = (deps: Deps, minutes: number): string => new Date(deps.now().getTime() + minutes * 60_000).toISOString();
const sameTime = (a: string | null, b: string | null): boolean => (a ? Date.parse(a) : 0) === (b ? Date.parse(b) : 0);
const near = (a: string, b: string): boolean => Math.abs(Date.parse(a) - Date.parse(b)) < 60_000;

/** An approval is being carried out at this very moment. How it ends is its own to write down. */
export const inFlight = (deps: Deps, row: NewsletterDbRow): boolean => row.status === "scheduling" && age(deps, row.updated_at) < SETTLE_MS;

/**
 * Paused before its time, nobody has it: a draft like any other. Paused after
 * that, or at a time nobody knows, some people may already have it: "stopped".
 */
export function seenAs(
  c: { state: CampaignState; sendAt: string | null }, planned: string | null, now: Date,
): Exclude<CampaignState, "paused"> | "stopped" {
  if (c.state !== "paused") return c.state;
  const at = c.sendAt ?? planned;
  return at && Date.parse(at) > now.getTime() ? "draft" : "stopped";
}

/** The same for a newsletter with a row here. One that never had a time, there or here, has not gone out. */
export function stateOf(deps: Deps, c: Campaign, row: NewsletterDbRow): ReturnType<typeof seenAs> {
  const state = seenAs(c, row.send_at, deps.now());
  return state === "stopped" && !c.sendAt && !c.sentAt && !row.send_at && !row.sent_at ? "draft" : state;
}

/** It was on its way and is no longer. Some people may have it, so it is never a draft for us again. */
export const wasStopped = (row: NewsletterDbRow): boolean => row.status === "unknown" && !!row.sent_at;

/** Whether what the platform holds is what the person approved: the same newsletter, at the same time. */
export function standsAsApproved(request: RequestRow, now: Now, row: NewsletterDbRow): boolean {
  const c = now.campaign;
  if (!c || !request.approved_hash || request.approved_hash !== now.hash || !request.send_at) return false;
  // Somebody moved it in the platform, and we saw it.
  if (row.status !== "scheduling" && row.send_at && !near(row.send_at, request.send_at)) return false;
  const at = c.sendAt ?? c.sentAt;
  if (!at) return true;
  // Under way, some platforms say when it really left. Later is fine, earlier was not approved.
  return c.state === "scheduled" ? near(at, request.send_at) : Date.parse(at) > Date.parse(request.send_at) - 60_000;
}

/** The platform confirmed what a person approved. Whoever gets to write that down also tells the audit log, so it is there once. */
export async function confirmApproval(deps: Deps, row: NewsletterDbRow, request: RequestRow): Promise<RequestRow | null> {
  const won = await moveRequest(deps, request.id, ["scheduling", "unknown"], { status: "scheduled", failure: null });
  if (won) {
    await audit(deps, row.workspace_id, won.decided_by, "newsletter_approved", row.subject, {
      list: won.list_name, part: won.part_name, people: won.people, send_at: won.send_at,
    });
  }
  return won;
}

/** Some platforms take a moment before they show a new state. */
export const pause = async (deps: Deps, ms: number): Promise<void> => {
  if (ms) await (deps.wait?.(ms) ?? new Promise((done) => setTimeout(done, ms)));
};

/** Takes a scheduled newsletter back. True only when the platform, asked afterwards, shows that it is not going out. */
export async function takenBack(deps: Deps, client: PlatformClient, id: string, planned: string | null): Promise<boolean> {
  try {
    await client.unschedule(id);
  } catch (error) {
    // Its "no" is not the answer. What it shows is.
    if (!(error instanceof PlatformError)) throw error;
  }
  for (const wait of [0, 700, 1500]) {
    await pause(deps, wait);
    try {
      const state = seenAs(await client.read(id), planned, deps.now());
      if (state === "draft") return true;
      if (state === "sending" || state === "sent" || state === "stopped") return false;
    } catch (error) {
      if (!(error instanceof PlatformError)) throw error;
      if (error.kind === "not_found") return true;
    }
  }
  return false;
}

/** One newsletter as it stands: our rows, and what the platform just said. */
export interface Seen {
  row: NewsletterDbRow;
  request: RequestRow | null;
  now: Now;
}

/** Asks the platform, and lets our own rows follow it. Every answer about a newsletter starts here. */
export async function look(
  deps: Deps, connection: ConnectionRow, client: PlatformClient, row: NewsletterDbRow, request: RequestRow | null,
): Promise<Seen> {
  return await bringInStep(deps, connection, client, { row, request, now: await readNow(deps, client, row) });
}

/** Our rows follow the platform, never the other way round. */
async function bringInStep(deps: Deps, connection: ConnectionRow, client: PlatformClient, seen: Seen): Promise<Seen> {
  let { row, request } = seen;
  const { now } = seen;
  const c = now.campaign;
  // Somebody approves it or writes to it at this moment, and writes down how that ended.
  if (inFlight(deps, row) || beingWritten(deps, row)) return seen;

  /** Only while the row is as we read it. If not, somebody was faster, and theirs is newer. */
  const move = async (change: Partial<NewsletterDbRow>) => {
    row = await moveNewsletter(deps, row.id, [row.status], change, row.platform_hash)
      ?? await one<NewsletterDbRow>(deps.db.from("newsletters").select("*").eq("id", row.id).single()) ?? row;
  };
  const close = async (from: RequestRow["status"][], change: Partial<RequestRow>) => {
    if (request && from.includes(request.status)) request = await moveRequest(deps, request.id, from, change) ?? await lastRequest(deps, row.id);
  };
  const undecided = () => request?.status === "scheduling" || request?.status === "unknown";
  /** A person approved it, and it is not going out after all. Without a word nobody would notice. */
  const dropped = { dropped_at: now.at };

  if (!c) {
    if (row.status === "gone") return { row, request, now };
    await close(["waiting"], { status: "withdrawn" });
    await close(["scheduling", "unknown"], { status: "failed", failure: "not_found", ...dropped });
    if (row.status !== "sent") await close(["scheduled"], { status: "cancelled", ...dropped });
    await move({ status: "gone", next_check_at: null });
    return { row, request, now };
  }

  // Subject, sender and list as they are now, for the overview.
  const facts: Partial<NewsletterDbRow> = {
    subject: c.subject || row.subject, preview_text: c.previewText ?? row.preview_text, from_name: c.fromName || row.from_name,
    from_email: c.fromEmail || row.from_email, edit_url: c.editUrl ?? row.edit_url,
    ...(c.audience && now.audience ? {
      list_id: c.audience.listId, part_id: c.audience.partId, list_name: now.audience.listName, part_name: now.audience.partName,
      people: now.audience.people,
    } : {}),
  };
  let state = stateOf(deps, c, row);
  // It was going out, and now it calls itself a draft: somebody stopped it on the way.
  if (state === "draft" && row.sent_at && (row.status === "sending" || row.status === "unknown")) state = "stopped";

  if (state === "scheduled" || state === "sending" || state === "sent" || state === "stopped") {
    // Somebody did it in the platform: the open question is moot.
    await close(["waiting"], { status: "withdrawn" });
    if (request && undecided()) {
      if (standsAsApproved(request, now, row)) {
        request = await confirmApproval(deps, row, request) ?? await lastRequest(deps, row.id);
      } else if (state === "scheduled") {
        // Nobody approved what stands there now, so it must not go out. Tried again at every look until it is off.
        const off = await takenBack(deps, client, row.platform_id, c.sendAt ?? row.send_at);
        if (!off) {
          await close(["scheduling"], { status: "unknown" });
          await move({ status: "unknown", next_check_at: inMinutes(deps, 2) });
          return { row, request, now };
        }
        await close(["scheduling", "unknown"], { status: "failed", failure: "changed", ...dropped });
        await move({ ...facts, status: "draft", send_at: null, next_check_at: null });
        return { row, request, now: await readNow(deps, client, row) };
      } else {
        await close(["scheduling", "unknown"], { status: "failed", failure: "changed" });
      }
    }
    if (state === "stopped") {
      if (!wasStopped(row)) {
        await close(["scheduled"], dropped);
        await move({
          ...facts, status: "unknown", sent_at: row.sent_at ?? c.sentAt ?? c.sendAt ?? row.send_at ?? now.at, next_check_at: inMinutes(deps, 5),
        });
      }
      return { row, request, now };
    }
    // Once it is under way the planned time stays: some platforms then say when it really left.
    const sendAt = state === "scheduled" ? c.sendAt ?? row.send_at : row.send_at ?? c.sendAt;
    if (row.status !== state || !sameTime(row.send_at, sendAt)) {
      await move({
        ...facts, status: state, send_at: sendAt,
        sent_at: state === "scheduled" ? null : c.sentAt ?? row.sent_at ?? c.sendAt ?? row.send_at ?? now.at,
        ...(state === "sent" ? { people: c.people ?? row.people } : {}),
        next_check_at: state === "scheduled" && sendAt ? new Date(Date.parse(sendAt) + 2 * 60_000).toISOString() : now.at,
      });
      return { row, request, now };
    }
  } else if (state === "draft") {
    if (undecided()) {
      if (age(deps, request!.decided_at) < SETTLE_MS) return { row, request, now };
      await close(["scheduling", "unknown"], { status: "failed", failure: "unavailable", ...dropped });
    }
    if (row.status !== "sent") {
      await close(["scheduled"], { status: "cancelled", ...dropped });
      const waits = request?.status === "waiting";
      if (row.status !== (waits ? "waiting" : "draft")) {
        await move({ ...facts, status: waits ? "waiting" : "draft", send_at: waits ? request!.send_at : null, next_check_at: null });
      }
    }
  } else if (row.status !== "unknown" && row.status !== "sent") {
    // A word we do not know. Not a draft we may touch, and nothing we may promise.
    await close(["scheduling"], { status: "unknown" });
    await move({ ...facts, status: "unknown", next_check_at: inMinutes(deps, 5) });
  }

  if (isMark(row.platform_hash) && now.hash && now.hash !== hashBefore(row.platform_hash) &&
      requiredParts(c.html ?? "", connection.platform, "").unsubscribeLink) {
    // Our last write was never read back. A whole newsletter that is not the old one: that is it.
    const mark = row.platform_hash;
    await move({ platform_hash: now.hash });
    if (row.platform_hash === now.hash && request?.status === "waiting" && sameWrite(request.asked_hash, mark)) {
      await close(["waiting"], { asked_hash: now.hash, asked: await askedOf(c) });
    }
  }
  if (Object.entries(facts).some(([key, value]) => row[key as keyof NewsletterDbRow] !== value)) await move(facts);
  return { row, request, now };
}

// ── What is shown ───────────────────────────────────────────────────────────

export function publicStatus(row: NewsletterDbRow, request: RequestRow | null, now: Date): PublicStatus {
  if (row.status === "scheduling") return "unknown";
  if (row.status !== "draft" && row.status !== "waiting") return row.status;
  if (request?.status === "waiting") return Date.parse(request.expires_at) <= now.getTime() ? "expired" : "waiting_for_approval";
  // "Rejected" stays true until the draft is changed. Then it is a draft like any other.
  if (request && request.asked_hash === row.platform_hash &&
      (request.status === "rejected" || request.status === "expired" || request.status === "cancelled")) return request.status;
  return "draft";
}

/** Anything that is neither on its way nor over. */
export const isOpen = (status: PublicStatus) =>
  status === "draft" || status === "waiting_for_approval" || status === "rejected" || status === "expired" || status === "cancelled";

/** What stands in the way, and what a person should look at twice. */
export function problemsOf(
  deps: Deps, policy: NewsletterPolicy, connection: ConnectionRow, row: NewsletterDbRow, now: Now, sendAt: Date | null,
): Problem[] {
  const found: Problem[] = [];
  const add = (code: ProblemCode, blocks: boolean, detail: string | null = null) => found.push({ code, blocks, detail });
  const c = now.campaign;
  if (connection.status === "expired") add("reconnect", true);
  const block = schedulingBlock(policy, connection);
  if (block) add(block, true);
  if (!c) return found;
  if (!c.audience) add("list_unclear", true, c.audienceName);
  else if (now.listGone) add("list_gone", true, row.part_name ?? row.list_name);
  else if (now.audience?.people === 0) add("no_people", true, now.audience.partName ?? now.audience.listName);

  const html = c.html ?? "";
  const words = ownWords(connection, c);
  const parts = requiredParts(html, connection.platform, connection.postal_address ?? "");
  if (!parts.unsubscribeLink) add("missing_unsubscribe", true);
  if (!parts.postalAddress) add("missing_address", true);
  if (senderVerified(connection, c.fromEmail) === false) add("unverified_sender", true, c.fromEmail);
  const pictures = missingPictures(html);
  if (pictures.length) add("missing_pictures", true, String(pictures.length));
  for (const gap of findPlaceholders(words).slice(0, 5)) add("placeholder", true, gap);
  for (const link of badLinks(findLinks(html, connection.platform, { readback: true })).slice(0, 5)) add("bad_link", true, link);
  if (new TextEncoder().encode(html).length > LIMITS.html) add("too_large", false);
  // Edited in the platform since: only what the text still says.
  const unconfirmed = now.hash === row.platform_hash ? row.unconfirmed : stillSaid(row.unconfirmed, words);
  if (unconfirmed.length) add("unconfirmed", false, unconfirmed.join("\n"));
  found.push(...dateProblems(words, row.language, { sendAt, now: deps.now(), timeZone: connection.time_zone }));
  return found;
}

export const textOf = (c: Campaign) => c.text?.trim() ? c.text : htmlToText(c.html ?? "");

/** What somebody wrote, without the footer: a house number is not a fact to check. */
function ownWords(connection: ConnectionRow, c: Campaign): string {
  const address = connection.postal_address?.trim();
  const text = htmlToText(c.html ?? "", connection.platform) || textOf(c);
  return [c.subject, c.previewText ?? "", address ? text.replaceAll(address, "") : text].join("\n");
}

/** Null: the platform does not say. It refuses an unverified sender itself when it is asked to schedule. */
function senderVerified(connection: ConnectionRow, email: string): boolean | null {
  return connection.overview?.senders.find((s) => s.email.toLowerCase() === email.toLowerCase())?.verified ?? null;
}

async function nameOf(deps: Deps, userId: string | null): Promise<string | null> {
  if (!userId) return null;
  const user = await one<{ display_name: string | null; email: string }>(
    deps.db.from("users").select("display_name,email").eq("id", userId).maybeSingle());
  return user?.display_name || user?.email || null;
}

export async function hasConsent(deps: Deps, connectionId: string, listId: string): Promise<boolean> {
  return !!await one(deps.db.from("newsletter_list_consents").select("list_id")
    .eq("connection_id", connectionId).eq("list_id", listId).maybeSingle());
}

/** The same subject to the same people in the last month: maybe on purpose, maybe the same newsletter twice. */
async function repeated(deps: Deps, row: NewsletterDbRow): Promise<string | null> {
  const since = new Date(deps.now().getTime() - 30 * 86_400_000).toISOString();
  const other = await many<{ sent_at: string | null; send_at: string | null }>(deps.db.from("newsletters").select("sent_at,send_at")
    .eq("connection_id", row.connection_id).eq("list_id", row.list_id).eq("subject", row.subject)
    .in("status", ["scheduled", "sending", "sent"]).neq("id", row.id).gt("send_at", since).limit(1));
  return other[0] ? other[0].sent_at ?? other[0].send_at : null;
}

export async function viewOf(
  deps: Deps, policy: NewsletterPolicy, connection: ConnectionRow, row: NewsletterDbRow, request: RequestRow | null, now: Now,
  options: { tryLinks?: boolean } = {},
): Promise<NewsletterView> {
  const info = PLATFORM_INFO[connection.platform];
  const c = now.campaign;
  const status = publicStatus(row, request, deps.now());
  const open = isOpen(status);
  const live = request && (request.status === "waiting" || request.status === "scheduling" || request.status === "unknown" || request.status === "scheduled");
  const sendAt = c?.sendAt ?? row.send_at ?? (live ? request.send_at : null);
  const html = c?.html ?? "";
  const links = findLinks(html, connection.platform, { readback: true });
  const [consent, askedBy, decidedBy, twin, dead] = await Promise.all([
    open ? hasConsent(deps, connection.id, row.list_id) : true,
    nameOf(deps, request?.asked_by ?? null),
    nameOf(deps, request?.decided_by ?? null),
    open ? repeated(deps, row) : null,
    open && options.tryLinks && deps.hostAllowed ? deadLinks(links, { fetch: deps.fetch, hostAllowed: deps.hostAllowed }) : [],
  ]);

  const problems = open ? problemsOf(deps, policy, connection, row, now, sendAt ? new Date(sendAt) : null) : [];
  if (wasStopped(row)) problems.push({ code: "stopped", blocks: true, detail: null });
  if (twin) problems.push({ code: "repeat", blocks: false, detail: twin });
  for (const link of dead) problems.push({ code: "dead_link", blocks: false, detail: link });

  const people = now.audience ? now.audience.people : row.people;
  const changed: NewsletterView["changed"] = [];
  if (c && request?.status === "waiting" && request.asked_hash !== now.hash) {
    const [then, today] = [request.asked, await askedOf(c)];
    if (then.text !== today.text) changed.push("text");
    if (then.subject !== today.subject || then.previewText !== today.previewText) changed.push("subject");
    if (then.from !== today.from) changed.push("sender");
    if (c.audience?.listId !== request.list_id || c.audience?.partId !== request.part_id) changed.push("list");
  }
  if (request?.status === "waiting" && !changed.includes("list") && listChanged(request.people, people)) changed.push("people");

  const active = connection.status === "active" && !!c;
  const editedThere = !!now.hash && row.platform_hash !== now.hash && !isMark(row.platform_hash);
  const editBlockedBy = !open ? "status"
    : !active || !now.hash || request?.status === "unknown" ? "unknown"
    : request?.status === "scheduling" || beingWritten(deps, row) ? "busy"
    : editedThere ? "platform_edit" : undefined;
  // "Approved by" is only said of exactly what that person approved.
  const decided = request && (status === "rejected" ? request.status === "rejected"
    : !open && request.status === "scheduled" && standsAsApproved(request, now, row));
  return {
    id: row.id, requestId: request?.id ?? null, status,
    platform: { key: info.id, name: info.name }, accountName: connection.account_name,
    subject: c?.subject ?? row.subject, previewText: c?.previewText ?? row.preview_text,
    list: {
      audienceUnknown: !!c && !c.audience,
      name: c && !c.audience ? c.audienceName ?? "" : row.list_name, partName: c && !c.audience ? null : row.part_name,
      people: c && !c.audience ? null : people, asked: request?.people ?? null, countedAt: now.audience ? now.at : null,
    },
    from: { name: c?.fromName ?? row.from_name, email: c?.fromEmail ?? row.from_email, replyTo: c?.replyTo ?? row.reply_to },
    timeZone: connection.time_zone, sendAt,
    decideBy: request?.status === "waiting" ? request.expires_at : null,
    cancelUntil: status === "scheduled" && sendAt ? new Date(Date.parse(sendAt) - CANCEL_BEFORE_MS).toISOString() : null,
    sentAt: status === "sent" ? row.sent_at : null,
    content: c && now.hash ? { html, text: textOf(c), hash: now.hash } : null,
    // Only while the platform holds exactly this. Somebody may have edited it there, or our last write is not confirmed.
    body: row.own_html || row.platform_hash !== now.hash ? null : row.body,
    editedThere, editBlockedBy,
    changed, links, facts: c ? findFacts(ownWords(connection, c), row.language) : [],
    picturesToAdd: missingPictures(html),
    checks: {
      ...requiredParts(html, connection.platform, connection.postal_address ?? ""),
      verifiedSender: senderVerified(connection, c?.fromEmail ?? row.from_email),
    },
    problems, tickNeeded: !consent,
    test: row.test_to && row.test_at ? { to: row.test_to, at: row.test_at, current: row.test_hash === now.hash } : null,
    asked: request ? { app: request.app_name, person: askedBy, at: request.created_at } : null,
    decided: decided && request.decided_at ? { by: decidedBy, at: request.decided_at, note: request.note } : null,
    totals: row.totals, editUrl: c?.editUrl ?? row.edit_url,
    can: {
      edit: !editBlockedBy,
      test: active && open && info.tests,
      schedule: active && open && !schedulingBlock(policy, connection) && request?.status !== "scheduling",
      cancel: status === "waiting_for_approval" || status === "scheduled",
      addPictures: false,
    },
  };
}

/** A newsletter somebody made in the platform: to read and to learn from, nothing else. */
export function externalView(deps: Deps, connection: ConnectionRow, c: Campaign, totals: NewsletterView["totals"]): NewsletterView {
  const info = PLATFORM_INFO[connection.platform];
  const list: ListInfo | undefined = connection.overview?.lists.find((l) => l.id === c.audience?.listId);
  const state = seenAs(c, null, deps.now());
  return {
    id: externalId(connection.id, c.id), requestId: null, status: state === "stopped" ? "unknown" : state,
    platform: { key: info.id, name: info.name }, accountName: connection.account_name, subject: c.subject, previewText: c.previewText ?? "",
    list: {
      audienceUnknown: !c.audience || !(c.audienceName || list?.name) || (!!c.audience.partId && !list?.parts.some((p) => p.id === c.audience?.partId)),
      name: c.audienceName ?? list?.name ?? "", partName: list?.parts.find((p) => p.id === c.audience?.partId)?.name ?? null,
      people: c.people, asked: null, countedAt: c.people === null ? null : deps.now().toISOString(),
    },
    from: { name: c.fromName, email: c.fromEmail, replyTo: c.replyTo }, timeZone: connection.time_zone, sendAt: c.sendAt,
    decideBy: null, cancelUntil: null, sentAt: c.sentAt, content: { html: c.html ?? "", text: textOf(c), hash: c.id }, body: null, editedThere: false, changed: [],
    links: findLinks(c.html ?? "", connection.platform, { readback: true }), facts: [], picturesToAdd: [],
    checks: { unsubscribeLink: true, postalAddress: true, verifiedSender: true },
    problems: state === "stopped" ? [{ code: "stopped", blocks: true, detail: null }] : [], tickNeeded: false, test: null, asked: null,
    decided: null, totals, editUrl: c.editUrl, editBlockedBy: "external", can: { edit: false, test: false, schedule: false, cancel: false, addPictures: false },
  };
}
