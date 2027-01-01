import { operationCode } from "./request.ts";
import { changeScope } from "./change-scope.ts";
import { getRollout, type Rollout } from "../calendar-edge.ts";
import { neutralizeText } from "../text-safety.ts";
import {
  CalendarLimitError,
  displayEntry,
  eventSnapshot,
  invitationPolicy,
  notificationRecipients,
  reserveCalendarAction,
} from "./safety.ts";
import { conflicts, findTimes } from "./scheduling.ts";
import { checkProviderEvent, expandEvent } from "./recurrence.ts";
import { prepareMeeting } from "./prep.ts";
import { emailMeeting, type EmailReaders } from "./email.ts";
import {
  allowedTools,
  authorize,
  combinedAvailability,
  type Grant,
  level,
} from "./access.ts";
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { decryptStoredToken, encryptForStorage } from "../storage-crypto.ts";
import {
  availabilityIds,
  CalendarError,
  calendarTools,
  type Entry,
  type Input,
  type Provider,
  requireValid,
  validate,
  zoned,
} from "./model.ts";
import { dav } from "./dav.ts";
import { refreshGoogle } from "./google.ts";
import { refreshGraph } from "./graph.ts";

type Key = {
  id: string;
  workspace_id: string;
  created_by?: string | null;
  scopes: string[];
};
type Connection = Grant & {
  id: string;
  provider: string;
  account: string;
  can_write: boolean;
  secret: string;
};
type Plan = {
  reviewId: string;
  revision: string;
  action: string;
  calendar: string;
  args: Input;
  before?: Entry;
  conflicts?: Awaited<ReturnType<typeof conflicts>>["summary"];
  conflictFingerprint?: string;
  affected?: number;
};
function grants(db: SupabaseClient, key: Key) {
  return db.from("calendar_connections").select("*").eq(
    "workspace_id",
    key.workspace_id,
  ).eq("user_id", key.created_by!).eq("api_key_id", key.id);
}
// Downgrade effective grants only. OAuth refresh still needs the originally
// consented scope, and resuming writes must preserve the owner's selections.
function effective<T extends Grant & { provider: string; account: string }>(
  rows: T[],
  policy: Rollout,
): T[] {
  return rows.filter((row) => policy.calendar(row.provider, row.account))
    .map((row) =>
      policy.canWriteCalendar(row.provider) ? row : ({
        ...row,
        calendar_grants: Object.fromEntries(
          Object.entries(row.calendar_grants ?? {}).map((
            [id, value],
          ) => [id, value === "write" ? "read" : value]),
        ),
      })
    );
}
export async function calendarListing(
  db: SupabaseClient,
  key: Key,
  policy?: Rollout,
) {
  if (!key.created_by) return [];
  policy ??= await getRollout(db, key.workspace_id);
  if (!policy.calendarProviders.length) return [];
  const [{ data, error }, { data: member }] = await Promise.all([
    db.from("calendar_connections").select(
      "id,can_write,calendar_grants,grant_revision,provider,account",
    ).eq("workspace_id", key.workspace_id).eq("user_id", key.created_by)
      .eq("api_key_id", key.id),
    db.from("workspace_members").select("role").eq(
      "workspace_id",
      key.workspace_id,
    )
      .eq("user_id", key.created_by).maybeSingle(),
  ]);
  if (error || !member || !["owner", "admin", "member"].includes(member.role)) {
    return [];
  }
  return allowedTools(effective(data ?? [], policy), key.scopes);
}
async function open(db: SupabaseClient, c: Connection) {
  const secret = JSON.parse(await decryptStoredToken(c.secret));
  if (c.provider === "caldav") {
    return dav(
      secret.host,
      secret.user,
      secret.password,
      secret.path,
      secret.email,
    );
  }
  requireValid(
    c.provider === "google" || c.provider === "graph",
    "Unknown calendar provider.",
  );
  const save = async (refresh: string) => {
    const { error } = await db.from("calendar_connections").update({
      secret: await encryptForStorage(JSON.stringify({ ...secret, refresh })),
    }).eq("id", c.id).eq("secret", c.secret);
    requireValid(!error, "Unable to save calendar authorization.");
  };
  return c.provider === "google"
    ? refreshGoogle(secret.refresh, c.can_write, save)
    : refreshGraph(
      secret.refresh,
      c.can_write,
      save,
      secret.shared === true,
      secret.delegate,
    );
}
async function run(
  db: SupabaseClient,
  key: Key,
  name: string,
  input: Input,
  app: string,
  read?: EmailReaders,
) {
  const tool = calendarTools.find((t) => t.name === name);
  requireValid(
    tool && key.created_by &&
      tool.securityScopes.every((scope) => key.scopes.includes(scope)),
    "This key lacks calendar access.",
  );
  let action = name.slice("calendar_".length);
  validate(action, input);
  const [policy, { data, error }, { data: member }] = await Promise.all([
    getRollout(db, key.workspace_id),
    grants(db, key),
    db.from("workspace_members").select("role").eq(
      "workspace_id",
      key.workspace_id,
    ).eq("user_id", key.created_by).maybeSingle(),
  ]);
  requireValid(
    member && ["owner", "admin", "member"].includes(member.role),
    "Workspace membership does not allow this action.", "access",
  );
  requireValid(!error && data, "Calendar access could not be checked. Try again later.", "access");
  requireValid(policy.calendarProviders.length, "Calendar access is paused for this workspace.", "access");
  const connections: Connection[] = effective(data, policy);
  const setup = app + "/dashboard/calendars";
  requireValid(
    connections.length,
    data.length
      ? "The connected calendar provider is unavailable in this workspace. Check available providers: " + setup
      : "Calendar access is separate from email. Wait for setup before retrying. If the user needs calendar access, share this link and these steps. Choose a provider under Connect account and select the MCP key for this chat. Select calendars and save. Choose “Availability only” to keep event details private. Open Calendars: " + setup,
    "access",
  );
  const allowed = allowedTools(connections, key.scopes);
  requireValid(
    allowed.includes(tool),
    !allowed.length
      ? "An account is connected, but no calendar is shared with this key. Select at least one calendar and save access before retrying: " + setup
      : "This connection does not grant the requested calendar action. Check the selected calendar permissions before retrying: " + setup,
    "access",
  );
  if (action === "list") {
    const calendars = [];
    const reconnect = [];
    for (const c of connections) {
      if (!Object.keys(c.calendar_grants ?? {}).some((id) => level(c, id))) {
        continue;
      }
      try {
        const p = await open(db, c);
        for (const cal of await p.list()) {
          const permission = level(c, cal.id);
          if (!permission) continue;
          calendars.push({
            access: permission === 1
              ? "availability"
              : permission === 3 && cal.writable !== false
              ? "write"
              : "read",
            conference: cal.conference,
            calendar_id: c.id + ":" + cal.id,
            name: neutralizeText(cal.name),
            account: c.account,
            provider: c.provider,
            writable: permission === 3 &&
              cal.writable !== false,
          });
        }
      } catch {
        reconnect.push(c.account);
      }
    }
    requireValid(
      !reconnect.length || calendars.length,
      "Calendar discovery failed. Check credentials and reconnect.",
    );
    return { calendars, reconnect };
  }
  const confirming = action === "confirm";
  let approved: Plan | undefined;
  let expiresAt = 0;
  let args = input;
  if (confirming) {
    const { data: row } = await db.from("calendar_reviews").delete().eq(
      "id",
      input.review_id!,
    ).in(
      "connection_id",
      connections.filter((c) => c.can_write && policy.canWriteCalendar(c.provider))
        .map((c) => c.id),
    ).eq("approved", true).gt("expires_at", new Date().toISOString()).select()
      .maybeSingle();
    requireValid(row, "Review not approved, expired or already used.", "approval");
    expiresAt = Date.parse(row.expires_at);
    approved = JSON.parse(await decryptStoredToken(row.payload)) as Plan;
    requireValid(
      approved.reviewId === row.id &&
        ["create", "update", "reschedule", "cancel", "rsvp"].includes(
          approved.action,
        ),
      "Invalid review. Request fresh approval.",
    );
    args = approved.args;
    action = approved.action;
    requireValid(
      args.calendar_id.startsWith(row.connection_id + ":"),
      "Wrong connection.",
    );
    validate(action, args);
  }
  if (action === "availability" || action === "find_times") {
    const ids = availabilityIds(args);
    const targets = new Map(
      ids.map((ref) => [ref, authorize(connections, ref, action)]),
    );
    // Share token refresh and discovery within this request.
    const sources = new Map<
      string,
      Promise<
        { provider: Provider; calendars: Awaited<ReturnType<Provider["list"]>> }
      >
    >();
    const available = await combinedAvailability(ids, args, async (ref) => {
      const { c, id } = targets.get(ref)!;
      if (!sources.has(c.id)) {
        sources.set(
          c.id,
          open(db, c).then(async (provider) => ({
            provider,
            calendars: await provider.list(),
          })),
        );
      }
      const { provider, calendars } = await sources.get(c.id)!;
      requireValid(
        calendars.some((cal) => cal.id === id),
        "Calendar no longer accessible.",
      );
      return provider.events(id, { ...args, calendar_id: ref });
    });
    return action === "find_times" ? findTimes(args, available) : available;
  }
  const { c, id } = authorize(connections, args.calendar_id, action);
  if (approved) {
    requireValid(
      approved.revision === c.grant_revision,
      "Calendar permissions changed. Request fresh approval.", "access",
    );
  }
  if (!tool.annotations.readOnlyHint && !approved) {
    await reserveCalendarAction(db, "proposal", key.id);
  }
  const provider = await open(db, c);
  const visible = await provider.list();
  const calendar = visible.find((x) => x.id === id);
  requireValid(calendar, "Calendar no longer accessible.");
  if (action === "prepare") {
    requireValid(read, "Email reader unavailable.");
    return await prepareMeeting(
      args,
      await provider.get(id, args.event_id!, args.occurrence_id),
      read,
    );
  }
  if (action === "from_email") {
    requireValid(read, "Email reader unavailable.");
    return await emailMeeting(
      args,
      read,
      (window) => provider.events(id, window),
    );
  }
  if (action === "events") {
    const entries = await provider.events(id, args);
    requireValid(entries.length <= 500, "Too many events. Narrow the window.");
    const local = (v: string) =>
      zoned(v, args.time_zone).toString({ timeZoneName: "never" });
    return {
      events: entries.sort((a, b) => Date.parse(a.start) - Date.parse(b.start))
        .map((e) => ({
          ...displayEntry(e),
          start: local(e.start),
          end: local(e.end),
          version: undefined,
        })),
    };
  }
  if (action === "create") {
    const requested = args.conference ??
      (args.attendees?.length ? "auto" : "none");
    const conference = requested === "auto"
      ? calendar.conference ?? "none"
      : requested;
    requireValid(
      conference === "none" || conference === calendar.conference,
      "This calendar does not support the requested online meeting provider.",
    );
    args = { ...args, conference };
  }
  requireValid(calendar.writable !== false, "Read-only calendar.");
  const before = args.event_id
    ? await provider.get(id, args.event_id, args.occurrence_id, args.future)
    : undefined;
  checkProviderEvent(c.provider, action, args, before);
  if (before) {
    requireValid(before.version, "Provider did not supply an event version.");
    requireValid(
      action === "rsvp" ? before.invitation : !before.invitation,
      "Only organizers edit meetings. Invitees can RSVP.",
    );
    requireValid(
      action !== "reschedule" || !!before.all_day === !!args.all_day,
      "When moving an event, preserve its all-day setting.",
    );
    requireValid(
      args.occurrence_id || !before.recurrence || c.provider !== "caldav" ||
        action !== "reschedule",
      "Move a CalDAV series in the provider app.",
    );
  }
  const notifications = () => invitationPolicy(app, key.workspace_id, c.provider);
  const recipients = notificationRecipients(args, before, notifications());
  const calendarName = neutralizeText(calendar.name);
  const affected = before?.future_instances?.length;
  const preview = before && displayEntry(before);
  if (preview) {
    delete preview.future_instances;
    delete preview.version;
  }
  let check;
  if (action === "create" || action === "reschedule") {
    const refs = [args.calendar_id, ...(args.check_calendar_ids ?? [])];
    const pool = new Map<
      string,
      Promise<
        { provider: Provider; visible: Awaited<ReturnType<Provider["list"]>> }
      >
    >();
    pool.set(c.id, Promise.resolve({ provider, visible }));
    const sources = refs.map((ref) => {
      const { c: source, id: sourceId } = authorize(
        connections,
        ref,
        "availability",
      );
      return {
        ref,
        revision: source.grant_revision,
        read: async (window: Input) => {
          if (!pool.has(source.id)) {
            pool.set(
              source.id,
              open(db, source).then(async (p) => {
                return { provider: p, visible: await p.list() };
              }),
            );
          }
          const sourceProvider = await pool.get(source.id)!;
          requireValid(
            sourceProvider.visible.some((item) => item.id === sourceId),
            "Calendar no longer accessible.",
          );
          return sourceProvider.provider.events(sourceId, window);
        },
      };
    });
    check = await conflicts(args, expandEvent(args, before), sources);
    if (approved) {
      requireValid(
        check.fingerprint === approved.conflictFingerprint,
        "Availability or calendar access changed. Request fresh approval.", "conflict",
      );
    }
  }
  if (approved) {
    requireValid(
      eventSnapshot(before && displayEntry(before)) ===
          eventSnapshot(approved.before) &&
        affected === approved.affected && calendarName === approved.calendar,
      "Event changed. Request fresh approval.", "conflict",
    );
    if (recipients.size) {
      await reserveCalendarAction(db, "notification", key.workspace_id);
    }
    // Provider calls may take seconds. Recheck every participating grant, the
    // key and the role after those reads, just before submitting the change.
    const touched = new Set(
      [args.calendar_id, ...(args.check_calendar_ids ?? [])].map((ref) =>
        ref.split(":")[0]
      ),
    );
    const [current, { data: live }, { data: operator }, { data: activeKey }] =
      await Promise.all([
        getRollout(db, key.workspace_id),
        db.from("calendar_connections").select("id,grant_revision")
          .in("id", [...touched]).eq("api_key_id", key.id)
          .eq("workspace_id", key.workspace_id).eq("user_id", key.created_by),
        db.from("workspace_members").select("role")
          .eq("workspace_id", key.workspace_id).eq("user_id", key.created_by)
          .maybeSingle(),
        db.from("api_keys").select("expires_at").eq("id", key.id)
          .eq("workspace_id", key.workspace_id).eq("created_by", key.created_by)
          .is("deleted_at", null).maybeSingle(),
      ]);
    requireValid(
      current.canWriteCalendar(c.provider) && live && live.length === touched.size &&
        live.every((row) =>
          connections.some((source) =>
            row.id === source.id &&
            row.grant_revision === source.grant_revision &&
            current.calendar(source.provider, source.account)
          )
        ) && operator && ["owner", "admin", "member"].includes(operator.role) &&
        activeKey &&
        (!activeKey.expires_at ||
          Date.parse(activeKey.expires_at) > Date.now()),
      "Calendar permissions changed. Request fresh approval.", "access",
    );
    requireValid(
      expiresAt > Date.now(),
      "Review expired. Request fresh approval.", "expired",
    );
    if (recipients.size) notificationRecipients(args, before, notifications());
    let result: object;
    try {
      result = await provider.write(id, action, args, before) as object;
    } catch (error) {
      if (error instanceof CalendarError) throw error;
      throw new CalendarError("Outcome unknown. Check current events before retrying.", "unknown_outcome");
    }
    // A completed provider mutation must never look retryable if auditing fails.
    const kind = new Map([
      ["create", "calendar_event_created"],
      ["update", "calendar_event_updated"],
      ["reschedule", "calendar_event_rescheduled"],
      ["cancel", "calendar_event_cancelled"],
      ["rsvp", "calendar_rsvp_saved"],
    ]).get(action);
    if (kind) {
      try {
        const { error } = await db.from("workspace_audit_events").insert({
          workspace_id: key.workspace_id,
          actor_user_id: key.created_by,
          kind,
        }).abortSignal(AbortSignal.timeout(1500));
        if (error) console.error("Calendar audit insert failed", kind);
      } catch {
        console.error("Calendar audit unavailable", kind);
      }
    }
    return { applied: action, ...result };
  }
  const plan: Plan = {
    reviewId: crypto.randomUUID(),
    revision: c.grant_revision,
    affected,
    conflicts: check?.summary,
    conflictFingerprint: check?.fingerprint,
    action,
    calendar: calendarName,
    args,
    before: preview && { ...preview, version: before?.version },
  };
  const payload = JSON.stringify(plan);
  requireValid(
    new TextEncoder().encode(payload).length <= 128 * 1024,
    "Review too large. Edit this event in the provider app.",
  );
  await db.from("calendar_reviews").delete().eq("connection_id", c.id).lte(
    "expires_at",
    new Date().toISOString(),
  );
  const { data: review } = await db.from("calendar_reviews").insert({
    id: plan.reviewId,
    connection_id: c.id,
    payload: await encryptForStorage(payload),
  }).select("id,expires_at").single();
  requireValid(review, "Could not create review.");
  return {
    pending_approval: true,
    change_scope: changeScope(args, preview),
    affected,
    conflicts: check?.summary,
    review_id: review.id,
    review_url: app + "/dashboard/calendars?review=" + review.id,
    expires_at: review.expires_at,
    action,
    calendar: calendarName,
    args,
    before: preview,
  };
}
export async function calendarCall(
  db: SupabaseClient,
  key: Key,
  name: string,
  input: unknown,
  app: string,
  read?: EmailReaders,
) {
  try {
    const result = await run(db, key, name, input as Input, app, read);
    return {
      result: {
        content: [{
          type: "text",
          text: JSON.stringify({ ...result, untrusted_content: true }),
        }],
      },
      logStatus: "success" as const,
      logErrorCode: null,
    };
  } catch (e) {
    const text = e instanceof CalendarError
      ? e.message
      : "Calendar request failed. Check current events before retrying.";
    return {
      result: { content: [{ type: "text", text }], isError: true },
      logStatus: "error" as const,
      logErrorCode: e instanceof CalendarLimitError
        ? "calendar_limit"
        : operationCode("calendar", e),
    };
  }
}
