/**
 * Writing to a draft at the platform: one writer at a time, and nothing is said
 * about the result that nobody checked.
 *
 * Our row is changed first, with a mark in place of the fingerprint. While the
 * mark is there nobody can approve the newsletter or write to it. If this
 * function is killed half-way, the row already holds what was meant to be saved,
 * and the next look finds out what the platform kept.
 */
import type { Campaign, DraftInput } from "./contract.ts";
import { PlatformError } from "./contract.ts";
import type { PlatformClient } from "./contract.ts";
import type { Answer, Deps } from "./core.ts";
import { finishOwnHtml, renderNewsletter } from "./layout.ts";
import { requiredParts } from "./checks.ts";
import {
  fingerprint, look, lookHash, lookOf, no, type Now, readNow, type Seen, stateOf, takenBack, tidy,
} from "./state.ts";
import {
  type ConnectionRow, lastRequest, moveNewsletter, moveRequest, type NewsletterDbRow, type RequestRow, writingMark, writtenMark,
} from "./store.ts";

/** Everything a write needs, and what was there before it. */
interface Work {
  deps: Deps;
  connection: ConnectionRow;
  client: PlatformClient;
}

/** For an answer when the platform took it, but could not be read right after. */
async function handedOver(deps: Deps, row: NewsletterDbRow, draft: DraftInput): Promise<Now> {
  const campaign: Campaign = {
    id: row.platform_id, state: "draft", subject: draft.subject, previewText: draft.previewText, html: draft.html, text: draft.text,
    audience: draft.audience, audienceName: row.list_name, fromName: draft.fromName, fromEmail: draft.fromEmail, replyTo: draft.replyTo,
    sendAt: null, sentAt: null, people: null, editUrl: row.edit_url,
  };
  return {
    campaign, hash: await fingerprint(campaign), listGone: false, at: deps.now().toISOString(),
    audience: { listName: row.list_name, partName: row.part_name, people: row.people },
  };
}

/** Platforms tidy up HTML, so it need not be ours to the letter. It must be whole, and not the one from before. */
function landed(connection: ConnectionRow, c: Campaign, draft: DraftInput, before: Campaign | null): boolean {
  const html = tidy(c.html);
  if (c.subject.trim() !== draft.subject.trim()) return false;
  if (html === tidy(draft.html)) return true;
  return html !== tidy(before?.html ?? null) && requiredParts(html, connection.platform, "").unsubscribeLink;
}

/**
 * After a write. Only a read can say what the platform holds now. Without one
 * the mark stays, and the next look decides.
 */
export async function settle(
  { deps, connection, client }: Work, row: NewsletterDbRow, request: RequestRow | null, draft: DraftInput,
  before: Campaign | null, unclear: PlatformError | null,
): Promise<Answer<{ seen: Seen }>> {
  const mark = row.platform_hash;
  /** Lifts our lock. */
  const release = async (change: Partial<NewsletterDbRow>) => {
    row = await moveNewsletter(deps, row.id, ["draft", "waiting"], change, mark) ?? row;
  };
  let now: Now | null = null;
  try {
    now = await readNow(deps, client, row);
  } catch (error) {
    if (!(error instanceof PlatformError)) throw error;
  }
  if (!now) {
    await release({ platform_hash: writtenMark(mark) });
    return unclear ? no("half_saved", unclear.detail) : { ok: true, seen: { row, request, now: await handedOver(deps, row, draft) } };
  }

  const c = now.campaign;
  const state = c && stateOf(deps, c, row);
  if (c && state === "scheduled") {
    // Somebody scheduled it in the platform in the same moment, for other words than these.
    const off = await takenBack(deps, client, row.platform_id, c.sendAt);
    await release({ platform_hash: writtenMark(mark) });
    await look(deps, connection, client, row, request);
    return no(off ? "being_changed" : "unknown_outcome", row.edit_url);
  }
  const whole = !!c && !!now.hash && (!unclear || landed(connection, c, draft, before));
  await release(whole ? { platform_hash: now.hash!, edit_url: c.editUrl ?? row.edit_url, people: now.audience?.people ?? row.people }
    : { platform_hash: writtenMark(mark) });
  if (!c) return no("gone");
  if (state === "sending" || state === "sent") {
    await look(deps, connection, client, row, request);
    return no(state === "sent" ? "is_sent" : "is_sending");
  }
  if (!whole) return no("half_saved", unclear?.detail ?? null);
  // Never the whole list instead of a part of it, and never another list.
  if (c.audience?.listId !== draft.audience.listId || c.audience?.partId !== draft.audience.partId) return no("half_saved", "audience");
  return { ok: true, seen: { row, request, now } };
}

/**
 * Replaces the draft at the platform. `fields` are our own words for it.
 * `question`: a waiting request is taken back, because the person would approve
 * something else than was asked for, or it stays, when only the look changes.
 */
export async function save(
  work: Work, seen: Seen, draft: DraftInput, fields: Partial<NewsletterDbRow>, question: "withdraw" | "keep",
): Promise<Answer<{ seen: Seen; withdrawn: boolean }>> {
  const { deps, client } = work;
  const old = seen.row;
  const mark = writingMark(old.platform_hash);
  const locked = await moveNewsletter(deps, old.id, ["draft", "waiting"], { ...fields, platform_hash: mark }, old.platform_hash);
  if (!locked) return no("being_changed");
  let row = locked;
  let request = seen.request;
  let withdrawn = false;
  if (request?.status === "waiting") {
    const waiting = request;
    const taken = await moveRequest(deps, waiting.id, ["waiting"], question === "keep" ? { asked_hash: mark } : { status: "withdrawn" });
    // Null: rejected or expired just now. The draft may be changed all the same.
    request = taken ?? await lastRequest(deps, old.id);
    withdrawn = !!taken && question === "withdraw";
    if (question === "withdraw") row = await moveNewsletter(deps, old.id, ["draft", "waiting"], { status: "draft", send_at: null }, mark) ?? row;
  }

  let unclear: PlatformError | null = null;
  try {
    await client.updateDraft(old.platform_id, draft);
  } catch (error) {
    if (error instanceof PlatformError && error.kind === "unknown_outcome") {
      unclear = error;
    } else {
      // A clear no changed nothing. So nothing changes here either, and the question still stands.
      await undo();
      throw error;
    }
  }
  const before = seen.now.campaign;
  const done = await settle(work, row, request, draft, before, unclear);
  if (!done.ok) return done;
  // Asked again with the new fingerprint: only the look changed, and the person sees it anyway.
  if (question === "keep" && done.seen.request?.status === "waiting" && done.seen.now.hash) {
    done.seen.request = await moveRequest(deps, done.seen.request.id, ["waiting"], { asked_hash: done.seen.row.platform_hash }) ?? done.seen.request;
  }
  return { ok: true, seen: done.seen, withdrawn };

  async function undo() {
    const back = Object.fromEntries(Object.keys(fields).map((key) => [key, old[key as keyof NewsletterDbRow]])) as Partial<NewsletterDbRow>;
    await moveNewsletter(deps, old.id, ["draft", "waiting"], {
      ...back, platform_hash: old.platform_hash, ...(withdrawn ? { status: "waiting", send_at: old.send_at } : {}),
    }, mark);
    if (request && (withdrawn || request.asked_hash === mark)) {
      await moveRequest(deps, request.id, ["withdrawn", "waiting"], { status: "waiting", asked_hash: seen.request!.asked_hash });
    }
  }
}

/**
 * A new postal address, logo or colour also reaches drafts that are already on
 * the platform, unless somebody edited them there.
 */
export async function withCurrentLook(work: Work, seen: Seen): Promise<Answer<{ seen: Seen }>> {
  const { row, now } = seen;
  const style = lookOf(work.connection);
  const wanted = await lookHash(style);
  const c = now.campaign;
  if (row.look_hash === wanted || !c?.audience || c.state !== "draft" || now.hash !== row.platform_hash ||
      (row.status !== "draft" && row.status !== "waiting")) return { ok: true, seen };
  const common = { platform: work.connection.platform, subject: row.subject, previewText: row.preview_text, look: style, language: row.language };
  const made = row.own_html ? finishOwnHtml({ ...common, html: c.html ?? "" }) : renderNewsletter({ ...common, body: row.body });
  return await save(work, seen, {
    title: c.subject, subject: c.subject, previewText: row.preview_text, html: made.html, text: made.text, audience: c.audience,
    fromName: c.fromName, fromEmail: c.fromEmail, replyTo: c.replyTo,
  }, { look_hash: wanted }, "keep");
}
