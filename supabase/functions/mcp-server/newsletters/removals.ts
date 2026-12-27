/**
 * Taking people off a list because each of them wrote in and asked. An AI app
 * asks, an owner or admin approves, and the platform does it. The addresses are
 * kept encrypted in that one request and are gone once it is decided.
 */
import { LIMITS, PlatformError } from "./contract.ts";
import { manages } from "./accounts.ts";
import type { Actor, Answer, Deps, Person } from "./core.ts";
import { PLATFORM_INFO } from "./platforms/info.ts";
import type { NewsletterPolicy } from "./rollout.ts";
import { guarded, no, UUID } from "./state.ts";
import { audit, connectionById, connectionsOf, many, moveRequest, one, type RequestRow } from "./store.ts";
import type { RemovalView } from "./views.ts";

type Leaver = { name: string; email: string; quote: string };

const OPEN_FOR_MS = 7 * 86_400_000;

async function leaversOf(deps: Deps, request: RequestRow): Promise<Leaver[]> {
  return request.payload ? JSON.parse(await deps.decrypt(request.payload)) as Leaver[] : [];
}

export async function removalView(deps: Deps, request: RequestRow): Promise<RemovalView> {
  const connection = await connectionById(deps, request.workspace_id, request.connection_id);
  const info = PLATFORM_INFO[connection!.platform];
  const nameOf = async (id: string | null) => {
    const user = id ? await one<{ display_name: string | null; email: string }>(deps.db.from("users").select("display_name,email").eq("id", id).maybeSingle()) : null;
    return user?.display_name || user?.email || null;
  };
  const [people, askedBy, decidedBy] = await Promise.all([leaversOf(deps, request), nameOf(request.asked_by), nameOf(request.decided_by)]);
  const over = request.status === "waiting" && Date.parse(request.expires_at) <= deps.now().getTime();
  const waits = request.status === "waiting" && !over;
  return {
    requestId: request.id,
    status: over || request.status === "expired" ? "expired"
      : request.status === "waiting" ? "waiting_for_approval" : request.status === "done" ? "done" : request.status === "rejected" ? "rejected"
      : request.status === "cancelled" || request.status === "withdrawn" ? "cancelled" : "unknown",
    platform: { key: info.id, name: info.name }, accountName: connection!.account_name, listName: request.list_name,
    people: waits || request.status === "scheduling" ? people : [], count: waits ? people.length : request.people ?? people.length,
    removed: request.removed, notFound: request.not_found, decideBy: request.expires_at,
    asked: { app: request.app_name, person: askedBy, at: request.created_at },
    decided: request.decided_at ? { by: decidedBy, at: request.decided_at, note: request.note } : null,
  };
}

/** Open requests, for the overview: how many people and which list, never who. */
export async function waitingRemovals(deps: Deps, workspaceId: string): Promise<{ requestId: string; listName: string; count: number }[]> {
  const rows = await many<RequestRow>(deps.db.from("newsletter_requests").select("id,list_name,people,removed,not_found").eq("workspace_id", workspaceId)
    .eq("kind", "unsubscribe").eq("status", "waiting").gt("expires_at", deps.now().toISOString()).order("created_at", { ascending: true }).limit(20));
  return rows.map((r) => ({ requestId: r.id, listName: r.list_name, count: (r.people ?? 0) - r.removed - r.not_found }));
}

/** The caller read the names, addresses and words from the emails those people sent. */
export async function askForRemoval(
  deps: Deps, policy: NewsletterPolicy, actor: Actor, access: string[], listId: string, people: Leaver[],
): Promise<Answer<{ view: RemovalView }>> {
  if (!policy.removals) return no("not_enabled");
  const connections = (await connectionsOf(deps, actor.workspaceId)).filter((c) => access.includes(c.id));
  if (!connections.length) return no("not_connected");
  const matches = connections.filter((c) => c.overview?.lists.some((l) => l.id === listId));
  if (matches.length > 1) return no("ambiguous_list");
  const connection = matches[0];
  const list = connection?.overview?.lists.find((l) => l.id === listId);
  if (!connection || !list) return no("unknown_list", connections.flatMap((c) => c.overview?.lists ?? []).slice(0, 20).map((l) => `${l.name} (${l.id})`).join(", ") || null);
  if (connection.status === "expired") return no("reconnect", PLATFORM_INFO[connection.platform].name);
  if (!PLATFORM_INFO[connection.platform].removals) return no("not_enabled");
  const each = new Map(people.map((p) => [p.email.trim().toLowerCase(), { ...p, email: p.email.trim().toLowerCase() }]));
  if (!each.size) return no("empty");
  if (each.size > LIMITS.removals) return no("too_long", String(LIMITS.removals));

  // The same people again: the same request.
  const open = await many<RequestRow>(deps.db.from("newsletter_requests").select("*").eq("workspace_id", actor.workspaceId)
    .eq("connection_id", connection.id).eq("kind", "unsubscribe").eq("status", "waiting").eq("list_id", listId)
    .gt("expires_at", deps.now().toISOString()).limit(20));
  for (const request of open) {
    const asked = await leaversOf(deps, request);
    if (asked.length === each.size && asked.every((p) => each.has(p.email))) return { ok: true, view: await removalView(deps, request) };
  }
  const saved = await one<RequestRow>(deps.db.from("newsletter_requests").insert({
    workspace_id: actor.workspaceId, connection_id: connection.id, kind: "unsubscribe", list_id: list.id, list_name: list.name, people: each.size,
    expires_at: new Date(deps.now().getTime() + OPEN_FOR_MS).toISOString(), payload: await deps.encrypt(JSON.stringify([...each.values()])),
    asked_by: actor.userId, asked_by_key: actor.app?.keyId ?? null, app_name: actor.app?.name ?? null,
  }).select("*").single());
  return { ok: true, view: await removalView(deps, saved!) };
}

/**
 * Takes the people who asked off the list, at the platform. Owners and admins
 * only. The numbers are totals: when it stops half-way and is approved again,
 * the people who were already taken off still count.
 */
export async function approveRemoval(
  deps: Deps, policy: NewsletterPolicy, person: Person, requestId: string,
): Promise<Answer<{ removed: number; notFound: number }>> {
  if (!manages(person)) return no("not_allowed");
  if (!policy.removals) return no("not_enabled");
  if (!UUID.test(requestId)) return no("not_found");
  const request = await one<RequestRow>(deps.db.from("newsletter_requests").select("*")
    .eq("workspace_id", person.workspaceId).eq("id", requestId).eq("kind", "unsubscribe").maybeSingle());
  if (!request) return no("not_found");
  if (Date.parse(request.expires_at) <= deps.now().getTime()) return no("expired");
  const connection = await connectionById(deps, person.workspaceId, request.connection_id);
  if (!connection) return no("not_found");
  const claimed = await moveRequest(deps, request.id, ["waiting"], { status: "scheduling", decided_by: person.userId, decided_at: deps.now().toISOString() });
  if (!claimed) return no("already_decided");

  const left = await leaversOf(deps, claimed);
  let { removed, not_found: notFound } = claimed;
  const answer = await guarded(deps, connection, async (client) => {
    while (left.length) {
      try {
        await client.unsubscribe(request.list_id, left[0].email);
        removed++;
      } catch (error) {
        if (!(error instanceof PlatformError) || error.kind !== "not_found") throw error;
        notFound++;
      }
      left.shift();
      // Written down after each person: if this stops here, nobody is counted twice, and no address is kept that is done.
      await moveRequest(deps, request.id, ["scheduling"], {
        removed, not_found: notFound, payload: left.length ? await deps.encrypt(JSON.stringify(left)) : null,
      });
    }
    return { ok: true };
  });
  // Taking the same person off twice changes nothing, so the rest can simply be approved again.
  await moveRequest(deps, request.id, ["scheduling"], answer.ok ? { status: "done", payload: null } : { status: "waiting", decided_by: null, decided_at: null });
  const now = { removed: removed - claimed.removed, not_found: notFound - claimed.not_found };
  if (now.removed || now.not_found) {
    await audit(deps, person.workspaceId, person.userId, "newsletter_removal_approved", request.list_name, now);
  }
  if (!answer.ok) return { ...answer, detail: removed ? `${removed}/${claimed.people}` : answer.detail };
  return { ok: true, removed, notFound };
}
