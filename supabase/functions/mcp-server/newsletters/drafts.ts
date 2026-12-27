/** What an AI app can do: save a draft, change it, test it, ask for approval, call it off. */
import { LIMITS, PlatformError } from "./contract.ts";
import type { DraftInput, ListInfo, ListPart, Sender } from "./contract.ts";
import { renew } from "./accounts.ts";
import { badLinks, findLinks, findPlaceholders, stillSaid } from "./checks.ts";
import type { Actor, Answer, Deps, DraftChange, NewDraft } from "./core.ts";
import { finishOwnHtml, htmlToText, renderNewsletter } from "./layout.ts";
import { PLATFORM_INFO } from "./platforms/info.ts";
import type { NewsletterPolicy } from "./rollout.ts";
import { decideBy, parseSendTime } from "./schedule-time.ts";
import { save, settle, withCurrentLook } from "./saving.ts";
import {
  askedOf, find, type Found, guarded, inFlight, look, lookHash, lookOf, no, type Now, problemsOf, readNow, schedulingBlock, type Seen, stateOf,
  viewOf, wasStopped,
} from "./state.ts";
import {
  audit, beingWritten, type ConnectionRow, connectionsOf, isMark, lastRequest, many, moveNewsletter, moveRequest, type NewsletterDbRow, one,
  type RequestRow, StoreError, writingMark,
} from "./store.ts";
import type { NewsletterView, ProblemCode, Refusal, RefusalCode } from "./views.ts";

type Here = Extract<Found, { made: "here" }>;

/** Finds a newsletter that may be changed here. */
async function mine(deps: Deps, workspaceId: string, access: string[] | null, id: string): Promise<Here | Refusal> {
  const found = await find(deps, workspaceId, access, id);
  if (!found) return no("not_found");
  return found.made === "here" ? found : no("made_on_platform", PLATFORM_INFO[found.connection.platform].name);
}

const refused = (value: Here | Refusal): value is Refusal => "ok" in value;

// ── Text, list and sender ───────────────────────────────────────────────────

interface Written {
  subject: string;
  previewText: string;
  /** Markdown, or the customer's own HTML. */
  body: string;
  ownHtml: boolean;
  language: string;
}

/** Checks what was written and puts it into the layout. */
function write(connection: ConnectionRow, w: Written): { ok: true; html: string; text: string } | Refusal {
  if (!w.subject) return no("empty", "subject");
  if (w.subject.length > LIMITS.subject) return no("too_long", "subject");
  if (w.previewText.length > LIMITS.previewText) return no("too_long", "preview_text");
  if (!w.body.trim()) return no("empty", "body");
  if (w.body.length > (w.ownHtml ? LIMITS.html * 2 : LIMITS.body)) return no("too_long", "body");
  const common = { platform: connection.platform, subject: w.subject, previewText: w.previewText, look: lookOf(connection), language: w.language };
  const made = w.ownHtml ? finishOwnHtml({ ...common, html: w.body }) : renderNewsletter({ ...common, body: w.body });
  const gaps = findPlaceholders([w.subject, w.previewText, w.ownHtml ? htmlToText(made.html) : w.body].join("\n"));
  if (gaps.length) return no("placeholder", gaps.slice(0, 3).join(", "));
  const bad = badLinks(findLinks(made.html, connection.platform));
  if (bad.length) return no("bad_link", bad.slice(0, 3).join(", "));
  if (new TextEncoder().encode(made.html).length > LIMITS.html) return no("too_large");
  return { ok: true, html: made.html, text: made.text };
}

const oneLine = (value: string | undefined) => (value ?? "").replace(/\s+/g, " ").trim();

function pickList(connection: ConnectionRow, listId: string, partId: string | null): { list: ListInfo; part: ListPart | null } | Refusal {
  const lists = connection.overview?.lists ?? [];
  const list = lists.find((l) => l.id === listId);
  if (!list) return no("unknown_list", lists.slice(0, 20).map((l) => `${l.name} (${l.id})`).join(", ") || null);
  if (partId === null) return { list, part: null };
  const part = list.parts.find((p) => p.id === partId);
  // Never the whole list instead: that is how a note to 40 people reaches 4,000.
  return part ? { list, part } : no("unknown_part", list.parts.slice(0, 20).map((p) => `${p.name} (${p.id})`).join(", ") || null);
}

async function pickSender(deps: Deps, connection: ConnectionRow, list: ListInfo, wanted: string | undefined): Promise<Sender | Refusal> {
  const senders = connection.overview?.senders ?? [];
  const same = (email: string) => senders.find((s) => s.email.toLowerCase() === email.trim().toLowerCase());
  if (wanted) {
    const address = /<([^>]+)>/.exec(wanted)?.[1] ?? wanted;
    return same(address) ?? no("unknown_sender", senders.map((s) => s.email).join(", ") || null);
  }
  if (list.defaultFrom?.email) {
    const known = same(list.defaultFrom.email);
    if (known || !senders.length) return { name: list.defaultFrom.name || known?.name || connection.account_name, email: list.defaultFrom.email, verified: known?.verified ?? null };
  }
  const last = await many<{ from_email: string }>(deps.db.from("newsletters").select("from_email")
    .eq("connection_id", connection.id).order("created_at", { ascending: false }).limit(1));
  const used = last[0] && same(last[0].from_email);
  if (used) return used;
  const usable = senders.filter((s) => s.verified !== false);
  if (usable.length === 1) return usable[0];
  if (senders.length === 1) return senders[0];
  // Several, and nothing says which: a wrong sender is worse than one question.
  return senders.length ? no("unknown_sender", senders.map((s) => s.email).join(", ")) : no("no_sender");
}

// ── Create ──────────────────────────────────────────────────────────────────

/** The account a list belongs to, with sizes that are not old. */
async function accountFor(deps: Deps, workspaceId: string, access: string[], draft: NewDraft): Promise<ConnectionRow | Refusal> {
  const rows = (await connectionsOf(deps, workspaceId)).filter((c) => access.includes(c.id) && (!draft.accountId || c.id === draft.accountId));
  if (!rows.length) return no("not_connected");
  const knows = (row: ConnectionRow) => (row.overview?.lists ?? []).some((l) => l.id === draft.listId);
  let matches = rows.filter(knows);
  if (!matches.length) {
    // Made a minute ago in the platform? Look once more before saying it does not exist.
    for (const candidate of rows) {
      const answer = await guarded(deps, candidate, async (client) => {
        await renew(deps, candidate, client);
        return { ok: true };
      });
      if (!answer.ok && rows.length === 1) return answer;
    }
    matches = rows.filter(knows);
  }
  if (matches.length > 1) return no("ambiguous_list");
  const row = matches[0] ?? rows[0];
  return row.status === "expired" ? no("reconnect", PLATFORM_INFO[row.platform].name) : row;
}

export async function createNewsletter(
  deps: Deps, policy: NewsletterPolicy, actor: Actor, access: string[], draft: NewDraft,
): Promise<Answer<{ view: NewsletterView; existed: boolean }>> {
  const connection = await accountFor(deps, actor.workspaceId, access, draft);
  if ("ok" in connection) return connection;
  const audience = pickList(connection, draft.listId, draft.partId ?? null);
  if ("ok" in audience) return audience;
  const { list, part } = audience;
  const sender = await pickSender(deps, connection, list, draft.from);
  if ("ok" in sender) return sender;
  const written: Written = {
    subject: oneLine(draft.subject), previewText: oneLine(draft.previewText), body: draft.html ?? draft.body ?? "",
    ownHtml: draft.html !== undefined, language: draft.language ?? "en",
  };
  const made = write(connection, written);
  if (!made.ok) return made;

  return await guarded<{ view: NewsletterView; existed: boolean }>(deps, connection, async (client) => {
    const work = { deps, connection, client };
    const draftInput: DraftInput = {
      title: written.subject, subject: written.subject, previewText: written.previewText, html: made.html, text: made.text,
      audience: { listId: list.id, partId: part?.id ?? null }, fromName: sender.name || connection.account_name, fromEmail: sender.email, replyTo: sender.email,
    };
    const fields = {
      subject: written.subject, preview_text: written.previewText, body: written.ownHtml ? htmlToText(made.html) : written.body,
      own_html: written.ownHtml, unconfirmed: draft.unconfirmed ?? [], language: written.language, list_id: list.id, list_name: list.name, part_id: part?.id ?? null,
      part_name: part?.name ?? null, from_name: draftInput.fromName, from_email: sender.email, reply_to: sender.email,
      look_hash: await lookHash(lookOf(connection)),
    };
    const answer = async (seen: Seen, existed: boolean) =>
      ({ ok: true as const, existed, view: await viewOf(deps, policy, connection, seen.row, seen.request, seen.now, { tryLinks: !existed }) });

    // An app that did not get our answer asks again. One newsletter, not two.
    const since = new Date(deps.now().getTime() - 24 * 3_600_000).toISOString();
    const twins = await many<NewsletterDbRow>(deps.db.from("newsletters").select("*")
      .eq("connection_id", connection.id).eq("list_id", list.id).eq("subject", written.subject).in("status", ["draft", "waiting"])
      .gt("created_at", since).order("created_at", { ascending: false }).limit(5));
    const twin = twins.find((t) => t.body === fields.body && t.part_id === fields.part_id && t.preview_text === written.previewText);
    if (twin) {
      // The first call is still at work on it.
      if (beingWritten(deps, twin)) return no("being_changed");
      const seen = await look(deps, connection, client, twin, await lastRequest(deps, twin.id));
      if (seen.now.campaign && seen.now.hash === seen.row.platform_hash) return await answer(seen, true);
      if (seen.now.campaign && isMark(seen.row.platform_hash) && !closedBecause(deps, seen)) {
        // It stopped half-way the first time. Finish that one.
        const finished = await save(work, seen, draftInput, fields, "withdraw");
        return finished.ok ? await answer(finished.seen, false) : finished;
      }
    }

    let row: NewsletterDbRow | null = null;
    let unclear: PlatformError | null = null;
    try {
      // Written down as soon as the platform has it. If we stop here, the next call finds this one.
      await client.createDraft(draftInput, async (id) => {
        row = await one<NewsletterDbRow>(deps.db.from("newsletters").insert({
          ...fields, workspace_id: actor.workspaceId, connection_id: connection.id, platform_id: id, edit_url: null, status: "draft",
          people: part ? part.people : list.people, platform_hash: writingMark(""),
          created_by: actor.userId, created_by_key: actor.app?.keyId ?? null, app_name: actor.app?.name ?? null,
        }).select("*").single());
      });
    } catch (error) {
      if (!row || !(error instanceof PlatformError)) throw error;
      unclear = error;
    }
    const done = await settle(work, row!, null, draftInput, null, unclear);
    return done.ok ? await answer(done.seen, false) : done;
  });
}

// ── Change ──────────────────────────────────────────────────────────────────

/** Why a newsletter in this state cannot be changed, tested or asked about. */
function closedBecause(deps: Deps, { row, request }: Seen): Refusal | null {
  if (row.status === "gone") return no("gone");
  if (row.status === "sent") return no("is_sent");
  if (row.status === "sending") return no("is_sending");
  if (row.status === "scheduled") return no("is_scheduled", row.send_at);
  if (wasStopped(row)) return no("stopped", row.edit_url);
  if (row.status === "unknown" || row.status === "scheduling" || request?.status === "scheduling" || request?.status === "unknown") {
    return no("unknown_outcome", row.edit_url);
  }
  return beingWritten(deps, row) ? no("being_changed") : null;
}

export async function updateNewsletter(
  deps: Deps, policy: NewsletterPolicy, _actor: Actor, access: string[], id: string, change: DraftChange,
): Promise<Answer<{ view: NewsletterView; changed: string[]; withdrawn: boolean }>> {
  const found = await mine(deps, _actor.workspaceId, access, id);
  if (refused(found)) return found;
  const { connection } = found;
  return await guarded(deps, connection, async (client) => {
    const seen = await look(deps, connection, client, found.row, found.request);
    const closed = closedBecause(deps, seen);
    if (closed) return closed;
    const { row, now: before } = seen;
    const same = before.hash === row.platform_hash;
    // An unfinished write of ours is no edit of somebody else.
    if (!same && !isMark(row.platform_hash) && !change.replacePlatformEdits) return no("edited_on_platform", PLATFORM_INFO[connection.platform].name);

    let list = connection.overview?.lists.find((l) => l.id === row.list_id);
    let audience = { listId: row.list_id, listName: row.list_name, partId: row.part_id, partName: row.part_name };
    if (change.listId !== undefined || change.partId !== undefined) {
      const listId = change.listId ?? row.list_id;
      // Another list has other parts. An old part never moves along.
      const partId = change.partId !== undefined ? change.partId : listId === row.list_id ? row.part_id : null;
      let picked = pickList(connection, listId, partId);
      if ("ok" in picked) {
        await renew(deps, connection, client);
        picked = pickList(connection, listId, partId);
      }
      if ("ok" in picked) return picked;
      list = picked.list;
      audience = { listId, listName: list.name, partId, partName: picked.part?.name ?? null };
    }
    let from = { name: row.from_name, email: row.from_email };
    if (change.from !== undefined && list) {
      const sender = await pickSender(deps, connection, list, change.from);
      if ("ok" in sender) return sender;
      from = { name: sender.name || row.from_name, email: sender.email };
    }
    const ownHtml = change.html !== undefined || (row.own_html && change.body === undefined);
    // The text of a newsletter with its own HTML is only at the platform.
    const kept = ownHtml ? before.campaign?.html ?? "" : row.body;
    const written: Written = {
      subject: change.subject !== undefined ? oneLine(change.subject) : row.subject,
      previewText: change.previewText !== undefined ? oneLine(change.previewText) : row.preview_text,
      body: change.html ?? change.body ?? kept, ownHtml, language: change.language ?? row.language,
    };
    const made = write(connection, written);
    if (!made.ok) return made;

    const stored = ownHtml ? htmlToText(made.html) : written.body;
    const changed = [
      written.subject !== row.subject && "subject", written.previewText !== row.preview_text && "preview_text",
      (stored !== row.body || ownHtml !== row.own_html || written.language !== row.language) && "body",
      (audience.listId !== row.list_id || audience.partId !== row.part_id) && "list", from.email !== row.from_email && "from",
    ].filter((x): x is string => !!x);
    const unconfirmed = change.unconfirmed ?? stillSaid(row.unconfirmed, [written.subject, written.previewText, stored].join("\n"));
    if (!changed.length) {
      if (same) {
        // Only what is marked. The newsletter itself is the same, so a request for approval stands.
        if (unconfirmed.join("\n") !== row.unconfirmed.join("\n")) {
          await many(deps.db.from("newsletters").update({ unconfirmed }).eq("id", row.id).select("id"));
          changed.push("unconfirmed");
        }
        return { ok: true, changed, withdrawn: false, view: await viewOf(deps, policy, connection, { ...row, unconfirmed }, seen.request, before) };
      }
      // Nothing new from us, but the platform holds something else than our words.
      changed.push("body");
    }

    const done = await save({ deps, connection, client }, seen, {
      title: written.subject, subject: written.subject, previewText: written.previewText, html: made.html, text: made.text,
      audience: { listId: audience.listId, partId: audience.partId }, fromName: from.name, fromEmail: from.email, replyTo: from.email,
    }, {
      subject: written.subject, preview_text: written.previewText, body: stored, own_html: ownHtml, unconfirmed, language: written.language,
      list_id: audience.listId, list_name: audience.listName, part_id: audience.partId, part_name: audience.partName,
      from_name: from.name, from_email: from.email, reply_to: from.email, look_hash: await lookHash(lookOf(connection)),
    }, "withdraw");
    if (!done.ok) return done;
    const after = done.seen;
    return {
      ok: true, changed, withdrawn: done.withdrawn,
      view: await viewOf(deps, policy, connection, after.row, after.request, after.now, { tryLinks: true }),
    };
  });
}

// ── Test ────────────────────────────────────────────────────────────────────

/** `email` is one of the workspace's own inboxes or the signed-in person's address; the caller has checked that. */
export async function testNewsletter(
  deps: Deps, policy: NewsletterPolicy, actor: Actor, access: string[] | null, id: string, email: string,
): Promise<Answer<{ view: NewsletterView }>> {
  const found = await mine(deps, actor.workspaceId, access, id);
  if (refused(found)) return found;
  const { connection } = found;
  if (!PLATFORM_INFO[connection.platform].tests) return no("test_not_available", found.row.edit_url);
  return await guarded(deps, connection, async (client) => {
    const seen = await look(deps, connection, client, found.row, found.request);
    const closed = closedBecause(deps, seen);
    if (closed) return closed;
    if (isMark(seen.row.platform_hash)) return no("half_saved");
    const current = await withCurrentLook({ deps, connection, client }, seen);
    if (!current.ok) return current;
    const { row, request, now } = current.seen;
    await client.sendTest(row.platform_id, email);
    const change = { test_to: email, test_at: deps.now().toISOString(), test_hash: now.hash };
    await many(deps.db.from("newsletters").update(change).eq("id", row.id).select("id"));
    return { ok: true, view: await viewOf(deps, policy, connection, { ...row, ...change }, request, now) };
  });
}

// ── Ask ─────────────────────────────────────────────────────────────────────

/** What an AI app is told when a newsletter cannot be approved as it is. */
export const REFUSED_BECAUSE: Record<Exclude<ProblemCode, "dead_link" | "weekday_mismatch" | "date_passed" | "repeat" | "too_large" | "unconfirmed">, RefusalCode> = {
  missing_address: "missing_address", missing_unsubscribe: "missing_unsubscribe", unverified_sender: "unverified_sender",
  missing_pictures: "missing_pictures", placeholder: "placeholder", no_people: "no_people", list_gone: "unknown_list",
  list_unclear: "changed", stopped: "stopped", reconnect: "reconnect", platform_plan: "platform_plan", drafts_only: "drafts_only", bad_link: "bad_link",
};

/** Asks a person. Never schedules. The same text, list and time again gives the same request. */
export async function askToSchedule(
  deps: Deps, policy: NewsletterPolicy, actor: Actor, access: string[], id: string, sendAt: unknown,
): Promise<Answer<{ view: NewsletterView; again: boolean; notAskedBecause: "drafts_only" | "platform_plan" | null }>> {
  const found = await mine(deps, actor.workspaceId, access, id);
  if (refused(found)) return found;
  const { connection } = found;
  const time = parseSendTime(sendAt, deps.now(), connection.time_zone);
  if (!time.ok) return no(time.code, null, { suggestions: time.suggestions });
  return await guarded(deps, connection, async (client) => {
    const seen = await look(deps, connection, client, found.row, found.request);
    const closed = closedBecause(deps, seen);
    if (closed) return closed;
    const block = schedulingBlock(policy, connection);
    if (block) {
      return { ok: true, again: false, notAskedBecause: block, view: await viewOf(deps, policy, connection, seen.row, seen.request, seen.now) };
    }
    // What stands there may be older than what the app last wrote. Nobody should be asked about that.
    if (isMark(seen.row.platform_hash)) return no("half_saved");
    const current = await withCurrentLook({ deps, connection, client }, seen);
    if (!current.ok) return current;
    const { request, now } = current.seen;
    let { row } = current.seen;
    if (!now.campaign || !now.hash) return no("gone");
    const problem = problemsOf(deps, policy, connection, row, now, time.at).find((p) => p.blocks);
    if (problem) return no(REFUSED_BECAUSE[problem.code as keyof typeof REFUSED_BECAUSE], problem.detail);

    const same = request?.status === "waiting" && request.asked_hash === now.hash && request.send_at !== null &&
      Date.parse(request.send_at) === time.at.getTime() && Date.parse(request.expires_at) > deps.now().getTime();
    if (same) return { ok: true, again: true, notAskedBecause: null, view: await viewOf(deps, policy, connection, row, request, now) };

    // Null: a person decided at this very moment.
    if (request?.status === "waiting" && !await moveRequest(deps, request.id, ["waiting"], { status: "withdrawn" })) return no("being_changed");
    const asked = await newRequest(deps, connection, row, {
      status: "waiting", asked_hash: now.hash, asked: await askedOf(now.campaign), people: now.audience?.people ?? null,
      send_at: time.at.toISOString(), expires_at: decideBy(time.at).toISOString(),
      asked_by: actor.userId, asked_by_key: actor.app?.keyId ?? null, app_name: actor.app?.name ?? null,
    });
    if (!asked) return no("being_changed");
    const moved = await moveNewsletter(deps, row.id, ["draft", "waiting"], { status: "waiting", send_at: asked.send_at }, row.platform_hash);
    if (!moved) {
      // Somebody approves it or writes to it since we looked. The question is about something that no longer stands.
      await moveRequest(deps, asked.id, ["waiting"], { status: "withdrawn" });
      return no("being_changed");
    }
    row = moved;
    return { ok: true, again: false, notAskedBecause: null, view: await viewOf(deps, policy, connection, row, asked, now, { tryLinks: true }) };
  });
}

/** Null: another request for the same newsletter is open. The database allows one. */
export async function newRequest(
  deps: Deps, connection: ConnectionRow, row: NewsletterDbRow, values: Record<string, unknown>,
): Promise<RequestRow | null> {
  try {
    return await one<RequestRow>(deps.db.from("newsletter_requests").insert({
      workspace_id: row.workspace_id, connection_id: connection.id, kind: "send", newsletter_id: row.id,
      list_id: row.list_id, list_name: row.list_name, part_id: row.part_id, part_name: row.part_name, ...values,
    }).select("*").single());
  } catch (error) {
    if (error instanceof StoreError && error.code === "23505") return null;
    throw error;
  }
}

// ── Call off ────────────────────────────────────────────────────────────────

/**
 * Takes a request back, or calls a scheduled newsletter off. The draft stays.
 *
 * The platform is always asked, also after a request was taken back: somebody
 * may have scheduled the newsletter there. `checked` false: it did not answer,
 * so nobody may say that nothing will be sent.
 */
export async function cancelNewsletter(
  deps: Deps, policy: NewsletterPolicy, actor: Actor, access: string[] | null, id: string,
): Promise<Answer<{ view: NewsletterView; was: "waiting_for_approval" | "scheduled"; checked: boolean }>> {
  const found = await mine(deps, actor.workspaceId, access, id);
  if (refused(found)) return found;
  const { connection } = found;
  let { row, request } = found;
  const line = (was: "waiting" | "scheduled") =>
    audit(deps, actor.workspaceId, actor.userId, "newsletter_cancelled", row.subject, { app: actor.app?.name ?? null, list: row.list_name, was });

  // Our own question first. That works without the platform, and from here on nobody can approve it.
  let withdrawn = false;
  if (request?.status === "waiting") {
    const taken = await moveRequest(deps, request.id, ["waiting"], { status: "cancelled" });
    withdrawn = !!taken;
    request = taken ?? await lastRequest(deps, row.id);
    if (taken) {
      row = await moveNewsletter(deps, row.id, ["waiting"], { status: "draft", send_at: null }) ?? row;
      await line("waiting");
    }
  }

  let there = false;
  const answer = await guarded<{ view: NewsletterView; was: "waiting_for_approval" | "scheduled"; checked: boolean }>(deps, connection, async (client) => {
    const seen = await look(deps, connection, client, row, request);
    ({ row, request } = seen);
    const state = seen.now.campaign && stateOf(deps, seen.now.campaign, row);
    if (row.status === "sent" || state === "sent") return no("is_sent");
    if (row.status === "sending" || state === "sending") return no("is_sending");
    if (wasStopped(row) || state === "stopped") return no("stopped", row.edit_url);
    if (state !== "scheduled") {
      if (state === "unknown") return no("unknown_outcome", row.edit_url);
      // Somebody approves it right now, and it is not the question we just took back.
      const open = request?.status === "scheduling" || request?.status === "unknown";
      if (open || (!withdrawn && inFlight(deps, row))) return no("unknown_outcome", row.edit_url);
      if (!withdrawn) return no(state ? "nothing_to_cancel" : "gone");
      return { ok: true, was: "waiting_for_approval", checked: true, view: await viewOf(deps, policy, connection, row, request, seen.now) };
    }

    there = true;
    let unclear = false;
    try {
      await client.unschedule(row.platform_id);
    } catch (error) {
      if (!(error instanceof PlatformError) || error.kind !== "unknown_outcome") throw error;
      unclear = true;
    }
    // "Cancelled" only when the platform shows that it is not going out.
    let now: Now;
    try {
      now = await readNow(deps, client, row);
    } catch (error) {
      if (!(error instanceof PlatformError)) throw error;
      return no("unknown_outcome", row.edit_url);
    }
    const after = now.campaign && stateOf(deps, now.campaign, row);
    if (after === "sent") return no("is_sent");
    if (after === "sending") return no("is_sending");
    if (after === "stopped") return no("stopped", row.edit_url);
    if (after === "unknown" || (after === "scheduled" && unclear)) return no("unknown_outcome", row.edit_url);
    if (after === "scheduled") return no("platform_refused");
    if (request && ["scheduled", "scheduling", "unknown", "cancelled"].includes(request.status)) {
      // Cancelled here, so nobody has to be told that it dropped out.
      request = await moveRequest(deps, request.id, ["scheduled", "scheduling", "unknown", "cancelled"], { status: "cancelled", dropped_at: null }) ?? request;
    }
    row = await moveNewsletter(deps, row.id, ["scheduled", "scheduling", "unknown", "draft", "waiting"], {
      status: after ? "draft" : "gone", send_at: null, next_check_at: null,
    }) ?? row;
    await line("scheduled");
    return { ok: true, was: "scheduled", checked: true, view: await viewOf(deps, policy, connection, row, request, now) };
  });
  if (answer.ok || !withdrawn || there || !UNREADABLE.has(answer.code)) return answer;
  const nothing: Now = { campaign: null, hash: null, audience: null, listGone: false, at: deps.now().toISOString() };
  const view = await viewOf(deps, policy, connection, row, request, nothing);
  return { ok: true, was: "waiting_for_approval", checked: false, view: { ...view, status: "unknown" } };
}

/** The platform could not be asked at all. */
const UNREADABLE = new Set<RefusalCode>(["reconnect", "platform_busy", "platform_unavailable", "platform_refused", "platform_plan"]);
