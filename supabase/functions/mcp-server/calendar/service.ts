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
export async function calendarListing(db: SupabaseClient, key: Key) {
  if (!key.created_by) return [];
  const { data } = await db.from("calendar_connections").select(
    "id,can_write,calendar_grants,grant_revision",
  ).eq("workspace_id", key.workspace_id).eq("user_id", key.created_by).eq(
    "api_key_id",
    key.id,
  );
  return allowedTools(data ?? [], key.scopes);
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
  const [{ data, error }, { data: member }] = await Promise.all([
    grants(db, key),
    db.from("workspace_members").select("role").eq(
      "workspace_id",
      key.workspace_id,
    ).eq("user_id", key.created_by).maybeSingle(),
  ]);
  requireValid(
    member &&
      (tool.annotations.readOnlyHint ||
        ["owner", "admin", "member"].includes(member.role)),
    "Workspace membership does not allow this action.",
  );
  const connections: Connection[] = data ?? [];
  requireValid(
    !error && connections.length,
    "Connect a calendar to this key in dashboard settings.",
  );
  requireValid(
    allowedTools(connections, key.scopes).includes(tool),
    "Select calendars and grant access in dashboard settings.",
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
            name: cal.name,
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
  let args = input;
  if (confirming) {
    const { data: row } = await db.from("calendar_reviews").delete().eq(
      "id",
      input.review_id!,
    ).in(
      "connection_id",
      connections.filter((c) => c.can_write).map((c) => c.id),
    ).eq("approved", true).gt("expires_at", new Date().toISOString()).select()
      .maybeSingle();
    requireValid(row, "Review not approved, expired or already used.");
    approved = JSON.parse(await decryptStoredToken(row.payload)) as Plan;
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
      "Calendar permissions changed. Request fresh approval.",
    );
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
          ...e,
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
  // Calendar providers may send invitations outside the mail transport.
  // Check removed guests too, since they can receive cancellations.
  const recipients = [...(args.attendees ?? []), ...(before?.attendees ?? [])];
  if (before?.invitation && before.organizer) recipients.push(before.organizer);
  requireValid(
    recipients.every((address) =>
      /^staging-[ab]@mcpemails\.com$/i.test(address)
    ),
    "Staging permits only the two controlled test mailboxes as recipients.",
  );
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
        "Availability or calendar access changed. Request fresh approval.",
      );
    }
  }
  if (approved) {
    requireValid(
      before?.version === approved.before?.version &&
        calendar.name === approved.calendar,
      "Event changed. Request fresh approval.",
    );
    const { data: live } = await db.from("calendar_connections").select("id")
      .eq("id", c.id).eq("grant_revision", c.grant_revision).eq(
        "api_key_id",
        key.id,
      ).eq("workspace_id", key.workspace_id).eq("user_id", key.created_by)
      .maybeSingle();
    requireValid(live, "Calendar permissions changed. Request fresh approval.");
    return {
      applied: action,
      ...await provider.write(id, action, args, before) as object,
    };
  }
  const affected=before?.future_instances?.length;
  if (before) delete before.future_instances;
  const plan: Plan = {
    revision: c.grant_revision,
    affected,
    conflicts: check?.summary,
    conflictFingerprint: check?.fingerprint,
    action,
    calendar: calendar.name,
    args,
    before,
  };
  await db.from("calendar_reviews").delete().eq("connection_id", c.id).lte(
    "expires_at",
    new Date().toISOString(),
  );
  const { data: review } = await db.from("calendar_reviews").insert({
    connection_id: c.id,
    payload: await encryptForStorage(JSON.stringify(plan)),
  }).select("id,expires_at").single();
  requireValid(review, "Could not create review.");
  return {
    pending_approval: true,
    affected,
    conflicts: check?.summary,
    review_id: review.id,
    review_url: app + "/dashboard/calendars?review=" + review.id,
    expires_at: review.expires_at,
    action,
    calendar: calendar.name,
    args,
    before,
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
      logErrorCode: "calendar_error",
    };
  }
}
