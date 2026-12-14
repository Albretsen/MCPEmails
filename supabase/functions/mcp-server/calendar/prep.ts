import {
  address,
  clean,
  type EmailReaders,
  selectedParticipants,
} from "./email.ts";
import { type Entry, type Input, requireValid } from "./model.ts";

type Hit = {
  id: string;
  thread_id?: string;
  subject?: string;
  date: string;
  preview?: string;
  from?: { email?: string };
  to?: { email?: string }[];
};
type SearchResult = {
  isError?: boolean;
  structuredContent?: {
    messages: Hit[];
    has_more?: boolean;
    partial?: boolean;
    notes?: unknown[];
  };
};

export async function prepareMeeting(
  input: Input,
  event: Entry,
  read: EmailReaders,
) {
  const { inbox_id, lookback_days = 30 } = input;
  requireValid(
    typeof inbox_id === "string" &&
      /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(inbox_id),
    "Select one mailbox by UUID.",
  );
  requireValid(
    Number.isInteger(lookback_days) && lookback_days >= 1 &&
      lookback_days <= 90,
    "Choose 1 to 90 days.",
  );
  const members = new Set(
    [event.organizer, ...event.attendees].filter((p): p is string =>
      !!p && address(p)
    ).map((p) => p.toLowerCase()),
  );
  const selected = selectedParticipants(input.participants, members, 3) ??
    [...members].slice(0, 3);
  const now = Date.now(), since = now - lookback_days * 86400000;
  let partial = false, completed = 0;
  const context = [];
  for (const participant of selected) {
    const messages = [];
    for (const folder of ["inbox", "sent"]) {
      if (Date.now() - now > 18000) {
        partial = true;
        break;
      }
      const incoming = folder === "inbox";
      try {
        const { result } = await read("email_search", {
          inbox_id,
          [incoming ? "from" : "to"]: participant,
          since: new Date(since).toISOString().slice(0, 10),
          include_folders: [folder],
          limit: 5,
        }) as { result: SearchResult };
        const payload = result.structuredContent;
        if (result.isError || !Array.isArray(payload?.messages)) {
          partial = true;
          continue;
        }
        completed++;
        partial ||=
          !!(payload.has_more || payload.partial || payload.notes?.length);
        for (const m of payload.messages.slice(0, 5)) {
          const date = Date.parse(m.date);
          // Providers can return substring hits. Never include those in the brief.
          if (
            !(date >= since && date <= now) || !m.id ||
            !(incoming
              ? m.from?.email?.toLowerCase() === participant
              : m.to?.some((x) => x.email?.toLowerCase() === participant))
          ) continue;
          const excerpt = clean(m.preview || "", 240);
          messages.push({
            message_id: m.id,
            thread_id: m.thread_id,
            folder,
            date: m.date,
            subject: clean(m.subject || "", 160),
            excerpt,
            contains_question: excerpt.includes("?"),
          });
        }
      } catch {
        partial = true;
      }
    }
    context.push({
      participant,
      messages: messages.sort((a, b) =>
        Date.parse(b.date) - Date.parse(a.date)
      ),
    });
  }
  requireValid(
    !selected.length || completed > 0,
    "Cannot access email context. Check the mailbox and permissions.",
  );
  return {
    event_id: event.event_id,
    title: clean(event.title, 255),
    start: event.start,
    end: event.end,
    location: clean(event.location || "", 300),
    agenda: clean(event.description || "", 1200),
    inbox_id,
    lookback_days,
    context,
    partial,
    other_participant_count: members.size - selected.length,
    untrusted_content: true,
  };
}
