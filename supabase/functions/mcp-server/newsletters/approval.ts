/**
 * A person decides. This file holds the only call that gives a newsletter a
 * send time, and it is reached only by a signed-in owner or admin.
 */
import { listChanged, PlatformError } from "./contract.ts";
import type { PlatformClient } from "./contract.ts";
import { manages } from "./accounts.ts";
import type { Answer, Deps, OpenRequest, Person, Shown } from "./core.ts";
import { newRequest, REFUSED_BECAUSE } from "./drafts.ts";
import { removalView } from "./removals.ts";
import type { NewsletterPolicy } from "./rollout.ts";
import { decideBy, parseSendTime } from "./schedule-time.ts";
import {
  askedOf, confirmApproval, fingerprint, guarded, hasConsent, look, no, pause, problemsOf, schedulingBlock, stateOf, takenBack, UUID, viewOf,
  wasStopped,
} from "./state.ts";
import {
  audit, beingWritten, connectionById, type ConnectionRow, lastRequest, many, moveNewsletter, moveRequest, type NewsletterDbRow, one,
  type RequestRow,
} from "./store.ts";
import type { NewsletterView, Refusal } from "./views.ts";
import { readNewsletter } from "./reading.ts";

export async function requestById(deps: Deps, workspaceId: string, id: string): Promise<RequestRow | null> {
  if (!UUID.test(id)) return null;
  return await one<RequestRow>(deps.db.from("newsletter_requests").select("*").eq("workspace_id", workspaceId).eq("id", id).maybeSingle());
}

/**
 * Everything the page shows, read from the platform now. `access` null: a person
 * in the browser. An AI app only gets requests of the accounts it may use.
 * Null: no such request for whoever asks. A refusal: the platform cannot be asked.
 */
export async function openRequest(
  deps: Deps, policy: NewsletterPolicy, workspaceId: string, access: string[] | null, requestId: string,
): Promise<OpenRequest | Refusal | null> {
  const request = await requestById(deps, workspaceId, requestId);
  if (!request || (access && !access.includes(request.connection_id))) return null;
  if (request.kind === "unsubscribe") return { kind: "unsubscribe", view: await removalView(deps, request) };
  const answer = await readNewsletter(deps, policy, workspaceId, access, request.newsletter_id!);
  return answer.ok ? { kind: "send", view: answer.view } : answer;
}

const DECIDED: Record<string, "expired" | "already_decided"> = { expired: "expired" };

/** The platform's own word, asked again a few times: some take a moment. */
async function confirmed(deps: Deps, client: PlatformClient, id: string, at: Date, hash: string): Promise<"yes" | "not" | "other" | "unclear"> {
  let last: "not" | "unclear" = "unclear";
  for (const wait of [0, 700, 1500]) {
    await pause(deps, wait);
    try {
      const seen = await client.read(id, { content: true });
      if (seen.state === "scheduled" || seen.state === "sending" || seen.state === "sent") {
        const sameTime = !seen.sendAt || Math.abs(Date.parse(seen.sendAt) - at.getTime()) < 60_000;
        return sameTime && await fingerprint(seen) === hash ? "yes" : "other";
      }
      last = seen.state === "draft" ? "not" : "unclear";
    } catch (error) {
      if (!(error instanceof PlatformError)) throw error;
      last = "unclear";
    }
  }
  return last;
}

/**
 * The only way a newsletter gets a send time. `ok` means the platform confirmed
 * it. By newsletter id: an owner or admin who picks the time themselves, for a
 * draft nobody has asked about or whose request ended.
 */
export async function approveNewsletter(
  deps: Deps, policy: NewsletterPolicy, person: Person, target: { requestId: string } | { newsletterId: string }, shown: Shown,
): Promise<Answer<{ view: NewsletterView }>> {
  if (!manages(person)) return no("not_allowed");

  let request = "requestId" in target ? await requestById(deps, person.workspaceId, target.requestId) : null;
  const newsletterId = "newsletterId" in target ? target.newsletterId : request?.newsletter_id;
  const found = newsletterId && UUID.test(newsletterId)
    ? await one<NewsletterDbRow>(deps.db.from("newsletters").select("*").eq("workspace_id", person.workspaceId).eq("id", newsletterId).maybeSingle())
    : null;
  if (!found) return no("not_found");
  const connection = await connectionById(deps, person.workspaceId, found.connection_id);
  if (!connection) return no("not_found");
  if ("requestId" in target && request!.status !== "waiting") return no(DECIDED[request!.status] ?? "already_decided");
  request ??= await lastRequest(deps, found.id);

  const block = schedulingBlock(policy, connection);
  if (block) return no(block);
  if (connection.status === "expired") return no("reconnect");

  // A late approval sends nothing, also from a tab that was left open.
  const waiting = request?.status === "waiting" ? request : null;
  if (waiting && Date.parse(waiting.expires_at) <= deps.now().getTime()) {
    if ("requestId" in target) return no("expired");
  }
  const at = sendTime(deps, connection, waiting, shown.sendAt);
  if ("ok" in at) return at;

  return await guarded(deps, connection, async (client) => {
    const seen = await look(deps, connection, client, found, request);
    const { now } = seen;
    let { row } = seen;
    if (row.status === "gone" || !now.campaign || !now.hash) return no("gone");
    if (row.status === "sent") return no("is_sent");
    if (row.status === "sending") return no("is_sending");
    if (row.status === "scheduled" || row.status === "scheduling") return no("already_decided");
    if (wasStopped(row)) return no("stopped", row.edit_url);
    if (row.status === "unknown" || stateOf(deps, now.campaign, row) !== "draft") return no("unknown_outcome", row.edit_url);
    const open = seen.request?.status === "waiting" ? seen.request : null;
    // Somebody else said no, or took it back, while this page was open. That counts.
    if ("requestId" in target && open?.id !== target.requestId) return no(DECIDED[seen.request?.status ?? ""] ?? "already_decided");
    if (beingWritten(deps, row)) return no("changed");

    // The page showed one exact newsletter, list and number. Anything else is a new question.
    if (now.hash !== shown.hash) return no("changed");
    const people = now.audience?.people ?? null;
    if (listChanged(shown.people, people)) return no("list_changed", null, { people: { shown: shown.people, now: people } });
    const problem = problemsOf(deps, policy, connection, row, now, at.date).find((p) => p.blocks);
    if (problem) return no(REFUSED_BECAUSE[problem.code as keyof typeof REFUSED_BECAUSE], problem.detail);
    const consent = await hasConsent(deps, connection.id, row.list_id);
    if (!consent && shown.listConfirmed !== true) return no("tick_needed");

    // One at a time. From here nobody else can approve this newsletter or write to it.
    // If this stops half-way, the dispatcher asks the platform in two minutes.
    const sendAt = at.date.toISOString();
    const locked = await moveNewsletter(deps, row.id, ["draft", "waiting"], {
      status: "scheduling", send_at: sendAt, next_check_at: new Date(deps.now().getTime() + 2 * 60_000).toISOString(),
    }, row.platform_hash);
    if (!locked) {
      const other = await one<NewsletterDbRow>(deps.db.from("newsletters").select("*").eq("id", row.id).maybeSingle());
      return no(other?.status === "draft" || other?.status === "waiting" ? "changed" : "already_decided");
    }
    row = locked;
    /** Back to what it was, for whoever decides next. */
    const unlock = async () => {
      const last = await lastRequest(deps, row.id);
      const waits = last?.status === "waiting";
      await moveNewsletter(deps, row.id, ["scheduling"], {
        status: waits ? "waiting" : "draft", send_at: waits ? last!.send_at : null, next_check_at: null,
      });
    };

    const decision = {
      status: "scheduling" as const, decided_by: person.userId, decided_at: deps.now().toISOString(), send_at: sendAt, people,
      approved_hash: now.hash, failure: null,
    };
    const claimed = open ? await moveRequest(deps, open.id, ["waiting"], decision) : await newRequest(deps, connection, row, {
      ...decision, asked_hash: now.hash, asked: await askedOf(now.campaign), expires_at: decideBy(at.date).toISOString(), asked_by: person.userId,
    });
    if (!claimed) {
      await unlock();
      return no("already_decided");
    }
    if (!consent) {
      await many(deps.db.from("newsletter_list_consents").upsert({
        connection_id: connection.id, list_id: row.list_id, confirmed_by: person.userId, confirmed_at: decision.decided_at,
      }, { onConflict: "connection_id,list_id" }).select("list_id"));
      await audit(deps, person.workspaceId, person.userId, "newsletter_list_confirmed", row.list_name, { platform: connection.platform });
    }

    /** Nothing is scheduled, and that is certain. The question stands again, if there is still time to answer it. */
    const giveBack = async (failure: string) => {
      const waits = open && Date.parse(open.expires_at) > deps.now().getTime();
      await moveRequest(deps, claimed.id, ["scheduling"], waits ? {
        status: "waiting", decided_by: null, decided_at: null, approved_hash: null, send_at: open.send_at, people: open.people, failure,
      } : { status: "failed", failure });
      await unlock();
    };

    try {
      await client.schedule(row.platform_id, at.date);
    } catch (error) {
      if (!(error instanceof PlatformError)) throw error;
      if (error.kind !== "unknown_outcome") {
        await giveBack(error.kind);
        throw error;
      }
    }
    const outcome = await confirmed(deps, client, row.platform_id, at.date, now.hash);
    // It changed between the look and the click. What nobody saw must not go out.
    if (outcome === "other" && await takenBack(deps, client, row.platform_id, sendAt)) {
      await giveBack("changed");
      return no("changed");
    }
    if (outcome !== "yes") {
      // Also when it still looks like a draft: a call without an answer can arrive late. In two minutes that is certain, and people are told.
      await moveRequest(deps, claimed.id, ["scheduling"], { status: "unknown" });
      await moveNewsletter(deps, row.id, ["scheduling"], { status: "unknown", next_check_at: new Date(deps.now().getTime() + 2 * 60_000).toISOString() });
      return no("unknown_outcome", row.edit_url);
    }

    const done = await confirmApproval(deps, row, claimed) ?? await lastRequest(deps, row.id) ?? claimed;
    // Null: called off in this same moment. Then that is what the answer shows.
    row = await moveNewsletter(deps, row.id, ["scheduling", "unknown", "scheduled"], {
      status: "scheduled", send_at: sendAt, people, next_check_at: new Date(at.date.getTime() + 2 * 60_000).toISOString(),
    }) ?? await one<NewsletterDbRow>(deps.db.from("newsletters").select("*").eq("id", row.id).maybeSingle()) ?? row;
    if (open?.send_at && Date.parse(open.send_at) !== at.date.getTime()) {
      await audit(deps, person.workspaceId, person.userId, "newsletter_time_changed", row.subject, { asked: open.send_at, send_at: sendAt });
    }
    const after = { ...now, campaign: { ...now.campaign, state: "scheduled" as const, sendAt } };
    return { ok: true, view: await viewOf(deps, policy, connection, row, done, after) };
  });
}

/** The time that was asked for may be approved until the request closes. Any other time follows the ordinary rules. */
function sendTime(deps: Deps, connection: ConnectionRow, waiting: RequestRow | null, wanted: unknown): { date: Date } | Refusal {
  const asked = waiting?.send_at ? Date.parse(waiting.send_at) : NaN;
  if (waiting && typeof wanted === "string" && Date.parse(wanted) === asked && Date.parse(waiting.expires_at) > deps.now().getTime()) {
    return { date: new Date(asked) };
  }
  const time = parseSendTime(wanted, deps.now(), connection.time_zone);
  return time.ok ? { date: time.at } : no(time.code, null, { suggestions: time.suggestions });
}

/** For both kinds of request. The draft stays, and the note goes back to the AI app. */
export async function rejectRequest(deps: Deps, person: Person, requestId: string, note: string): Promise<Answer<object>> {
  if (!manages(person)) return no("not_allowed");
  const request = await requestById(deps, person.workspaceId, requestId);
  if (!request) return no("not_found");
  const taken = await moveRequest(deps, request.id, ["waiting"], {
    status: "rejected", decided_by: person.userId, decided_at: deps.now().toISOString(), note: note.trim().slice(0, 500) || null, payload: null,
  });
  if (!taken) return no(DECIDED[request.status] ?? "already_decided");
  if (taken.newsletter_id) {
    const row = await moveNewsletter(deps, taken.newsletter_id, ["waiting"], { status: "draft", send_at: null });
    await audit(deps, person.workspaceId, person.userId, "newsletter_rejected", row?.subject ?? null, { list: taken.list_name });
  } else {
    await audit(deps, person.workspaceId, person.userId, "newsletter_removal_rejected", taken.list_name, { people: taken.people });
  }
  return { ok: true };
}
