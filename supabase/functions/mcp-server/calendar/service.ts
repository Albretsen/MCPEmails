import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { decryptStoredToken, encryptForStorage } from "../storage-crypto.ts";
import {
  availability,
  CalendarError,
  calendarTools,
  type Entry,
  type Input,
  requireValid,
  validate,
  zoned,
} from "./model.ts";
import { dav } from "./dav.ts";
import { refreshGraph } from "./graph.ts";

type Key = {
  id: string;
  workspace_id: string;
  created_by?: string | null;
  scopes: string[];
};
type Connection = {
  id: string;
  provider: string;
  account: string;
  can_write: boolean;
  secret: string;
};
type Plan = { action: string; calendar: string; args: Input; before?: Entry };
function grants(db: SupabaseClient, key: Key) {
  return db.from("calendar_connections").select("*").eq(
    "workspace_id",
    key.workspace_id,
  ).eq("user_id", key.created_by!).eq("api_key_id", key.id);
}
export async function calendarListing(db: SupabaseClient, key: Key) {
  if (!key.created_by || !key.scopes.includes("read:email")) return [];
  const { data } = await db.from("calendar_connections").select("can_write").eq(
    "workspace_id",
    key.workspace_id,
  ).eq("user_id", key.created_by).eq("api_key_id", key.id);
  return data?.length
    ? calendarTools.filter((t) =>
      key.scopes.includes(t.requiredScope) &&
      (t.annotations.readOnlyHint || data.some((c) => c.can_write))
    )
    : [];
}
async function open(db: SupabaseClient, c: Connection) {
  const secret = JSON.parse(await decryptStoredToken(c.secret));
  if (c.provider === "caldav") {
    return dav(secret.host, secret.user, secret.password);
  }
  return refreshGraph(secret.refresh, c.can_write, async (refresh) => {
    const { error } = await db.from("calendar_connections").update({
      secret: await encryptForStorage(JSON.stringify({ refresh })),
    }).eq("id", c.id).eq("secret", c.secret);
    requireValid(!error, "Unable to save Microsoft authorization.");
  });
}
async function run(
  db: SupabaseClient,
  key: Key,
  name: string,
  input: Input,
  app: string,
) {
  const tool = calendarTools.find((t) => t.name === name);
  requireValid(
    tool && key.created_by && key.scopes.includes("read:email") &&
      key.scopes.includes(tool.requiredScope),
    "This key lacks calendar access.",
  );
  let action = name.slice("calendar_".length);
  validate(action, input);
  const { data, error } = await grants(db, key);
  const connections: Connection[] = data ?? [];
  requireValid(
    !error && connections.length,
    "Connect a calendar to this key in dashboard settings.",
  );
  if (action === "list") {
    const calendars = [];
    const reconnect = [];
    for (const c of connections) {
      try {
        const p = await open(db, c);
        for (const cal of await p.list()) {
          calendars.push({
            calendar_id: c.id + ":" + cal.id,
            name: cal.name,
            account: c.account,
            provider: c.provider,
            writable: c.can_write && key.scopes.includes("send:email") &&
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
  const c = connections.find((c) => args.calendar_id.startsWith(c.id + ":"));
  requireValid(
    c && (tool.annotations.readOnlyHint || c.can_write),
    "Check calendar id and permissions.",
  );
  const provider = await open(db, c);
  const id = args.calendar_id.slice(c.id.length + 1);
  const calendar = (await provider.list()).find((x) => x.id === id);
  requireValid(calendar, "Calendar no longer accessible.");
  if (action === "events" || action === "availability") {
    const entries = await provider.events(id, args);
    requireValid(entries.length <= 500, "Too many events. Narrow the window.");
    const local = (v: string) =>
      zoned(v, args.time_zone).toString({ timeZoneName: "never" });
    if (action === "events") {
      return {
        events: entries.sort((a, b) =>
          Date.parse(a.start) - Date.parse(b.start)
        ).map((e) => ({
          ...e,
          start: local(e.start),
          end: local(e.end),
          version: undefined,
        })),
      };
    }
    const slots = availability(entries, args);
    for (const slot of [...slots.busy, ...slots.free]) {
      slot.start = local(slot.start);
      slot.end = local(slot.end);
    }
    return slots;
  }
  requireValid(calendar.writable !== false, "Read-only calendar.");
  const before = args.event_id
    ? await provider.get(id, args.event_id)
    : undefined;
  if (before) {
    requireValid(before.version, "Provider did not supply an event version.");
    requireValid(
      action === "rsvp" ? before.invitation : !before.invitation,
      "Only organizers edit meetings. Invitees can RSVP.",
    );
    requireValid(
      !before.all_day || action !== "reschedule",
      "Move all-day events in the provider app.",
    );
    requireValid(
      !before.recurrence || c.provider !== "caldav" || action !== "reschedule",
      "Move a CalDAV series in the provider app.",
    );
  }
  // Calendar providers may send invitations outside the mail transport.
  // Check removed guests too, since they can receive cancellations.
  const recipients = [...(args.attendees ?? []), ...(before?.attendees ?? [])];
  if (before?.invitation && before.organizer) recipients.push(before.organizer);
  requireValid(
    recipients.every(address => /^staging-[ab]@mcpemails\.com$/i.test(address)),
    "Staging permits only the two controlled test mailboxes as recipients.",
  );
  if (approved) {
    requireValid(
      before?.version === approved.before?.version &&
        calendar.name === approved.calendar,
      "Event changed. Request fresh approval.",
    );
    return {
      applied: action,
      ...await provider.write(id, action, args, before) as object,
    };
  }
  const plan: Plan = { action, calendar: calendar.name, args, before };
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
    review_id: review.id,
    review_url: app + "/dashboard/calendars?review=" + review.id,
    expires_at: review.expires_at,
    ...plan,
  };
}
export async function calendarCall(
  db: SupabaseClient,
  key: Key,
  name: string,
  input: unknown,
  app: string,
) {
  try {
    const result = await run(db, key, name, input as Input, app);
    return {
      result: { content: [{ type: "text", text: JSON.stringify(result) }] },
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
