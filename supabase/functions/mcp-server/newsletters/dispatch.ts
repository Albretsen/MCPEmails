/**
 * Once a minute, when something is due: tell people, and ask platforms how
 * their newsletters are doing. Claiming happens in the database, so work that
 * was claimed is never due again by itself and two runs never do it twice.
 */
import type { Deps, Notice } from "./core.ts";
import { PLATFORM_INFO } from "./platforms/info.ts";
import { keepResults } from "./reading.ts";
import { readNewsletterPolicy } from "./rollout.ts";
import { guarded, look, wasStopped } from "./state.ts";
import { connectionById, type ConnectionRow, lastRequest, many, type NewsletterDbRow, one, type RequestRow } from "./store.ts";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

async function noticeFor(deps: Deps, claim: { request_id: string; workspace_id: string; notice: string }): Promise<Notice | null> {
  // Claimed all the same: with newsletters off there is no page the notice could point to.
  if (!(await readNewsletterPolicy(deps.db, claim.workspace_id, deps.appUrl)).enabled) return null;
  const request = await one<RequestRow>(deps.db.from("newsletter_requests").select("*").eq("id", claim.request_id).maybeSingle());
  if (!request) return null;
  const [connection, row, last] = await Promise.all([
    connectionById(deps, request.workspace_id, request.connection_id),
    request.newsletter_id ? one<NewsletterDbRow>(deps.db.from("newsletters").select("*").eq("id", request.newsletter_id).maybeSingle()) : null,
    request.newsletter_id ? lastRequest(deps, request.newsletter_id) : null,
  ]);
  if (!connection) return null;
  // Answered, replaced or overtaken between the claim and now: that is old news, or no longer true.
  let kind: Notice["kind"];
  let checked = true;
  if (claim.notice === "asked" || claim.notice === "reminder") {
    if (request.status !== "waiting") return null;
    kind = claim.notice;
  } else if (last && last.id !== request.id) {
    return null;
  } else if (claim.notice === "dropped") {
    if (!request.dropped_at || !row || row.status === "scheduling" || row.status === "scheduled" || row.status === "sending" || row.status === "sent") return null;
    kind = wasStopped(row) ? "stopped" : "not_sent";
  } else {
    if (request.status !== claim.notice) return null;
    kind = claim.notice as "expired" | "scheduled";
    if (kind === "expired" && row) {
      // "Nothing was sent" is for the platform to say: somebody may have scheduled it there.
      const now = await statusNow(deps, connection, row, request);
      if (now && now !== "draft" && now !== "unknown") return null;
      checked = now === "draft";
    }
  }
  return {
    kind, checked, requestId: request.id, workspaceId: request.workspace_id, request: request.kind,
    subject: row?.subject ?? null, listName: request.part_name ? `${request.list_name}, ${request.part_name}` : request.list_name, people: request.people,
    platformName: PLATFORM_INFO[connection.platform].name, sendAt: request.send_at, decideBy: request.expires_at, timeZone: connection.time_zone,
    appName: request.app_name, askedBy: request.asked_by, decidedBy: request.decided_by,
  };
}

/** What the platform says about it right now. Null: it does not answer. */
async function statusNow(deps: Deps, connection: ConnectionRow, row: NewsletterDbRow, request: RequestRow): Promise<NewsletterDbRow["status"] | null> {
  const answer = await guarded<{ status: NewsletterDbRow["status"] }>(deps, connection, async (client) =>
    ({ ok: true, status: (await look(deps, connection, client, row, request)).row.status }));
  return answer.ok ? answer.status : null;
}

/** When to look at a newsletter again. Null: never. */
export function nextCheck(row: NewsletterDbRow, now: Date): Date | null {
  const later = (ms: number) => new Date(now.getTime() + ms);
  const since = (iso: string | null) => iso ? now.getTime() - Date.parse(iso) : 0;
  switch (row.status) {
    case "scheduling":
    case "unknown":
      return since(row.updated_at) < 2 * 86_400_000 ? later(5 * MINUTE) : null;
    case "scheduled": {
      const late = since(row.send_at);
      if (late < 0) return new Date(Date.parse(row.send_at!) + 2 * MINUTE);
      return late < 86_400_000 ? later(late < HOUR ? 5 * MINUTE : HOUR) : null;
    }
    case "sending":
      return since(row.send_at) < 2 * 86_400_000 ? later(5 * MINUTE) : null;
    case "sent": {
      const age = since(row.sent_at);
      return age < 3 * HOUR ? later(30 * MINUTE) : age < 86_400_000 ? later(4 * HOUR) : age < 7 * 86_400_000 ? later(86_400_000) : null;
    }
    default:
      return null;
  }
}

async function follow(deps: Deps, id: string): Promise<void> {
  const row = await one<NewsletterDbRow>(deps.db.from("newsletters").select("*").eq("id", id).maybeSingle());
  const connection = row && await connectionById(deps, row.workspace_id, row.connection_id);
  if (!row || !connection) return;
  const again = (at: Date | null) => many(deps.db.from("newsletters").update({ next_check_at: at?.toISOString() ?? null }).eq("id", id).select("id"));
  let current = row;
  let answered = false;
  if (connection.status !== "expired") {
    const answer = await guarded(deps, connection, async (client) => {
      current = (await look(deps, connection, client, row, await lastRequest(deps, row.id))).row;
      if (current.status === "sent") current = await keepResults(deps, client, current);
      return { ok: true };
    });
    answered = answer.ok;
  }
  // Without a sign-in there is nobody to ask. Connecting again starts it anew.
  if (connection.status === "expired") return void await again(null);
  const next = nextCheck(current, deps.now());
  if (answered || !next) return void await again(next);
  // A platform that is down is asked again in ten minutes: the claim already moved the time ahead.
  // Somebody waits to hear whether it is scheduled, so that is asked sooner.
  if (current.status === "scheduling" || current.status === "unknown") await again(new Date(deps.now().getTime() + 2 * MINUTE));
}

/** Claims what is due, hands each notice to `notify` and follows newsletters at their platform. Never throws for one bad row. */
export async function runDispatch(
  deps: Deps, notify: (notice: Notice) => Promise<void>,
): Promise<{ notices: number; checked: number; failed: number }> {
  const result = { notices: 0, checked: 0, failed: 0 };
  const attempt = async (count: "notices" | "checked", work: () => Promise<boolean | void>) => {
    try {
      if (await work() !== false) result[count]++;
    } catch (error) {
      result.failed++;
      console.error("[newsletters] dispatch:", count, error instanceof Error ? error.message : "error");
    }
  };
  const claimed = await many<{ request_id: string; workspace_id: string; notice: string }>(deps.db.rpc("claim_newsletter_notices", { p_limit: 25 }));
  for (const claim of claimed) {
    await attempt("notices", async () => {
      const notice = await noticeFor(deps, claim);
      if (!notice) return false;
      await notify(notice);
    });
  }
  const due = await many<{ newsletter_id: string }>(deps.db.rpc("claim_newsletter_checks", { p_limit: 20 }));
  for (let i = 0; i < due.length; i += 5) {
    await Promise.all(due.slice(i, i + 5).map((d) => attempt("checked", () => follow(deps, d.newsletter_id))));
  }
  return result;
}
