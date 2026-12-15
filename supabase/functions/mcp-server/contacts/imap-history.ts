import type {
  ImapClient,
  ImapMailboxInfo,
  ImapMessageSummary,
} from "../imap-client.ts";
import {
  lookupCanonicalAlias,
  resolveImapAlias,
} from "../imap-folder-target.ts";

// UIDs are local to a folder. Fetch each folder separately and apply the
// mailbox-wide window by date, keeping copies of one message from counting twice.
export async function contactHistory(
  client: Pick<
    ImapClient,
    "selectMailbox" | "listMailboxes" | "uidSearch" | "fetchSummaries"
  >,
  criteria: string,
  cap: number,
  sentOverride: (boxes: ImapMailboxInfo[]) => Promise<string | null>,
) {
  let capped = false;
  async function scan(folder: string) {
    await client.selectMailbox(folder);
    const ids = await client.uidSearch(criteria);
    capped ||= ids.length > cap;
    return ids.length
      ? await client.fetchSummaries(ids.sort((a, b) => b - a).slice(0, cap), {
        includeCc: true,
        includePreview: false,
        envelopeOnly: true,
      })
      : [];
  }
  const messages = await scan("INBOX");
  try {
    const boxes = await client.listMailboxes();
    const sent = resolveImapAlias(boxes, lookupCanonicalAlias("sent")!, {
      forRead: true,
    });
    const name = await sentOverride(boxes) ??
      (sent.kind === "matched" ? sent.name : null);
    if (name && name.toLowerCase() !== "inbox") {
      messages.push(...await scan(name));
    } else if (!name) capped = true;
  } catch {
    capped = true;
  }
  const seen = new Set<string>();
  const time = (s: ImapMessageSummary) => Date.parse(s.envelope.date) || 0;
  const unique = messages.sort((a, b) => time(b) - time(a)).filter(
    ({ envelope }) => {
      if (!envelope.messageId) return true;
      if (seen.has(envelope.messageId)) return false;
      seen.add(envelope.messageId);
      return true;
    },
  );
  return {
    summaries: unique.slice(0, cap),
    capped: capped || unique.length > cap,
  };
}
