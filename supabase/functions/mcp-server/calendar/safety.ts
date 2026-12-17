import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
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

// Include guests removed from the event, as they may receive cancellations.
// An invitation without a visible organizer cannot be reviewed safely.
export function notificationRecipients(args: Input, before?: Entry) {
  const recipients = [...(args.attendees ?? []), ...(before?.attendees ?? [])];
  if (before?.invitation) {
    requireValid(
      before.organizer,
      "Organizer unavailable. Reply in the provider app.",
    );
    recipients.push(before.organizer);
  }
  requireValid(
    recipients.every((address) =>
      typeof address === "string" &&
      /^staging-[ab]@mcpemails\.com$/i.test(address)
    ),
    "Staging permits only the two controlled test mailboxes as recipients.",
  );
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
