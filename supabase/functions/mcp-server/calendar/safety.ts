import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { PRODUCTION_APP_URL, resolveAppEnv } from "../app-env.ts";
import { calendarStaging } from "../calendar-rollout.ts";
import { neutralizeText } from "../text-safety.ts";
import {
  CalendarError,
  type Entry,
  type Input,
  requireValid,
} from "./model.ts";

export class CalendarLimitError extends CalendarError {}

// The general MCP usage gate counts calls. A calendar change can notify
// participants even without email send permission. Count those writes across
// every key in the workspace, before contacting the provider to mutate data.
export async function reserveCalendarAction(
  db: SupabaseClient,
  kind: "proposal" | "notification",
  id: string,
) {
  const proposal = kind === "proposal";
  const results = await Promise.all(
    [[60_000, proposal ? 30 : 10], [3_600_000, proposal ? 180 : 60]].map(
      ([window, max]) =>
        db.rpc("rate_limit_check", {
          p_key: `calendar:${kind}:${window}:${id}`,
          p_max_count: max,
          p_window_ms: window,
        }),
    ),
  );
  if (results.some(({ error, data }) => error || typeof data !== "boolean")) {
    throw new CalendarLimitError(
      "Cannot verify calendar limits. No changes were submitted.",
    );
  }
  if (results.some(({ data }) => !data)) {
    throw new CalendarLimitError(
      proposal
        ? "Too many calendar proposals. Wait before requesting another review."
        : "Too many changes that may notify guests. Wait and request new approval.",
    );
  }
}

export type InvitationPolicy = "off" | "test" | "outlook";

// An additional opt-in inside the write pilot. Only a server-controlled
// environment value can admit workspaces, never a proposal or tool argument.
export function invitationPolicy(
  app: string,
  workspace: string,
  provider: string,
  env = Deno.env.get,
): InvitationPolicy {
  const url = env("APP_URL");
  if (url !== app) return "off";
  if (calendarStaging(url)) return "test";
  if (
    url !== PRODUCTION_APP_URL ||
    resolveAppEnv(env("APP_ENV")) !== "production" ||
    env("CALENDAR_CONTACTS_RELEASE") !== "pilot" || provider !== "graph"
  ) return "off";
  const ids = env("CALENDAR_INVITATION_WORKSPACES")?.split(",").map((id) =>
    id.trim()
  );
  return ids?.every((id) =>
      /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id)
    ) &&
      ids.includes(workspace)
    ? "outlook"
    : "off";
}

function mailbox(address: string) {
  return typeof address === "string" && address.length <= 254 &&
    address.indexOf("@") <= 64 &&
    /^[a-z0-9_%+-]+(?:\.[a-z0-9_%+-]+)*@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i
      .test(address);
}

// Include guests removed from the event, as they may receive cancellations.
// An invitation without a visible organizer cannot be reviewed safely.
export function notificationRecipients(
  args: Input,
  before: Entry | undefined,
  policy: InvitationPolicy,
) {
  const recipients = [...(args.attendees ?? []), ...(before?.attendees ?? [])];
  if (before?.invitation) {
    requireValid(
      before.organizer,
      "Organizer unavailable. Reply in the provider app.",
    );
    recipients.push(before.organizer);
  }
  if (recipients.length) {
    if (policy === "test") {
      requireValid(
        recipients.every((address) =>
          typeof address === "string" &&
          /^staging-[ab]@mcpemails\.com$/i.test(address)
        ),
        "Staging permits only the two controlled test mailboxes as recipients.",
      );
    } else {
      requireValid(
        policy === "outlook",
        "Guest notifications are disabled for this calendar.",
      );
      requireValid(
        !args.frequency && !args.recurrence_text && !args.occurrence_id &&
          !args.future &&
          !before?.recurrence && !before?.occurrence_id,
        "Manage recurring meetings with guests in Outlook.",
      );
      requireValid(
        recipients.every(mailbox) &&
          (!before?.organizer || mailbox(before.organizer)) &&
          new Set(recipients.map((address) => address.toLowerCase())).size <=
            50,
        "Use Outlook to manage this participant list.",
      );
    }
  }
  return new Set(recipients.map((address) => address.toLowerCase()));
}

// Never change a recipient or provider ID while cleaning display text.
// A hidden character in a routing field should be rejected, not stripped.
export function displayEntry(e: Entry): Entry {
  return {
    ...e,
    title: neutralizeText(e.title ?? ""),
    description: e.description && neutralizeText(e.description),
    location: e.location && neutralizeText(e.location),
  };
}

// Some servers reuse weak validators. Also bind the reviewed identity,
// timing and participant set, including the impact of a future edit.
export function eventSnapshot(e?: Entry) {
  if (!e) return undefined;
  return JSON.stringify({
    version: e.version,
    event: e.event_id,
    uid: e.uid,
    instance: e.occurrence_id,
    title: e.title,
    organizer: e.organizer,
    guests: [...e.attendees].sort(),
    invitation: e.invitation,
    start: e.start,
    end: e.end,
    allDay: e.all_day,
    allDayDates: e.all_day_dates,
    location: e.location,
    description: e.description,
    join: e.join_url,
    response: e.response,
    recurrence: e.recurrence,
  });
}
