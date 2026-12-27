/** Looking: the overview, and one newsletter as the platform holds it now. */
import { LIMITS } from "./contract.ts";
import { PlatformError } from "./contract.ts";
import type { Answer, Deps } from "./core.ts";
import { PLATFORM_INFO } from "./platforms/info.ts";
import type { NewsletterPolicy } from "./rollout.ts";
import { withCurrentLook } from "./saving.ts";
import { externalId, externalView, find, guarded, look, no, publicStatus, seenAs, viewOf, wasStopped } from "./state.ts";
import { type ConnectionRow, connectionsOf, many, type NewsletterDbRow, type RequestRow } from "./store.ts";
import type { NewsletterRow, NewsletterView } from "./views.ts";
import { CANCEL_BEFORE_MS } from "./contract.ts";

const COLUMNS = "id,connection_id,platform_id,edit_url,status,subject,list_name,part_name,people,platform_hash,test_at,send_at,sent_at,totals,updated_at";

/** Newest first. `recent` adds newsletters that were made in the platform, from the last look at the account. */
export async function listNewsletters(
  deps: Deps, workspaceId: string, options: { access?: string[]; recent?: boolean; limit?: number } = {},
): Promise<NewsletterRow[]> {
  const connections = (await connectionsOf(deps, workspaceId)).filter((c) => !options.access || options.access.includes(c.id));
  if (!connections.length) return [];
  const limit = options.limit ?? 50;
  const byId = new Map<string, ConnectionRow>(connections.map((c) => [c.id, c]));
  const rows = await many<NewsletterDbRow>(deps.db.from("newsletters").select(COLUMNS)
    .in("connection_id", [...byId.keys()]).order("updated_at", { ascending: false }).limit(limit));
  const requests = rows.length
    ? await many<RequestRow>(deps.db.from("newsletter_requests").select("id,newsletter_id,status,asked_hash,expires_at,note,created_at")
      .in("newsletter_id", rows.map((r) => r.id)).order("created_at", { ascending: false }).limit(500))
    : [];
  const newest = new Map<string, RequestRow>();
  for (const request of requests) if (!newest.has(request.newsletter_id!)) newest.set(request.newsletter_id!, request);

  const here = rows.map((row): NewsletterRow => {
    const connection = byId.get(row.connection_id)!;
    const info = PLATFORM_INFO[connection.platform];
    const request = newest.get(row.id) ?? null;
    const status = publicStatus(row, request, deps.now());
    return {
      id: row.id, connectionId: connection.id, timeZone: connection.time_zone, requestId: request?.id ?? null, madeHere: true, status, stopped: wasStopped(row), platform: { key: info.id, name: info.name },
      testAt: row.test_at, audienceUnknown: !row.list_name,
      subject: row.subject, listName: row.list_name, partName: row.part_name, people: row.people, sendAt: row.send_at,
      sentAt: status === "sent" ? row.sent_at : null,
      decideBy: status === "waiting_for_approval" ? request!.expires_at : null,
      cancelUntil: status === "scheduled" && row.send_at ? new Date(Date.parse(row.send_at) - CANCEL_BEFORE_MS).toISOString() : null,
      note: status === "rejected" ? request!.note : null, totals: row.totals, editUrl: row.edit_url, updatedAt: row.updated_at,
    };
  });
  if (!options.recent) return here;

  const candidates = connections.flatMap((c) => (c.overview?.recent ?? []).slice(0, LIMITS.recent).map((r) => ({ c, r })));
  // Known here, also when it is too old for the page above.
  const known = candidates.length
    ? new Set((await many<{ connection_id: string; platform_id: string }>(deps.db.from("newsletters").select("connection_id,platform_id")
      .in("connection_id", [...byId.keys()]).in("platform_id", candidates.map((x) => x.r.id)))).map((r) => `${r.connection_id} ${r.platform_id}`))
    : new Set<string>();
  const there = candidates.filter(({ c, r }) => !known.has(`${c.id} ${r.id}`)).map(({ c, r }): NewsletterRow => {
    const info = PLATFORM_INFO[c.platform];
    const state = seenAs(r, null, deps.now());
    return {
      id: externalId(c.id, r.id), connectionId: c.id, timeZone: c.time_zone, requestId: null, madeHere: false,
      status: state === "stopped" ? "unknown" : state, stopped: state === "stopped", platform: { key: info.id, name: info.name },
      testAt: null, audienceUnknown: !r.audienceName,
      subject: r.subject, listName: r.audienceName ?? "", partName: null, people: r.people, sendAt: r.sendAt, sentAt: r.sentAt,
      decideBy: null, cancelUntil: null, note: null, totals: null, editUrl: r.editUrl, updatedAt: r.sentAt ?? r.sendAt ?? c.overview_at ?? c.created_at,
    };
  });
  return [...here, ...there].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)).slice(0, limit);
}

/** Asks the platform for its state right now. `access` null: a person in the browser. */
export async function readNewsletter(
  deps: Deps, policy: NewsletterPolicy, workspaceId: string, access: string[] | null, id: string,
): Promise<Answer<{ view: NewsletterView }>> {
  const found = await find(deps, workspaceId, access, id);
  if (!found) return no("not_found");
  return await guarded(deps, found.connection, async (client) => {
    if (found.made === "platform") {
      const campaign = await client.read(found.platformId, { content: true });
      const totals = campaign.state === "sent" ? await client.results(campaign.id) : null;
      return { ok: true, view: externalView(deps, found.connection, campaign, totals) };
    }
    let seen = await look(deps, found.connection, client, found.row, found.request);
    // Results are kept with an age, so that a card that looks again does not use up the platform's limit.
    if (seen.row.status === "sent" && (!seen.row.totals_at || deps.now().getTime() - Date.parse(seen.row.totals_at) > 5 * 60_000)) {
      seen.row = await keepResults(deps, client, seen.row);
    }
    if (!access) {
      // A new look that cannot be put on right now is no reason to show no page. What stands there is shown, and what it lacks.
      try {
        const styled = await withCurrentLook({ deps, connection: found.connection, client }, seen);
        seen = styled.ok ? styled.seen : await look(deps, found.connection, client, seen.row, seen.request);
      } catch (error) {
        if (!(error instanceof PlatformError)) throw error;
      }
    }
    return { ok: true, view: await viewOf(deps, policy, found.connection, seen.row, seen.request, seen.now, { tryLinks: !access }) };
  });
}

export async function keepResults(
  deps: Deps, client: { results(id: string): Promise<NonNullable<NewsletterDbRow["totals"]>> }, row: NewsletterDbRow,
): Promise<NewsletterDbRow> {
  const totals = await client.results(row.platform_id);
  const change = { totals, totals_at: deps.now().toISOString() };
  await many(deps.db.from("newsletters").update(change).eq("id", row.id).select("id"));
  return { ...row, ...change };
}
