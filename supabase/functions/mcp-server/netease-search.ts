import type { ImapClient } from "./imap-client.ts";
import { imapClockMs } from "./imap-timing.ts";
import { decodeEncodedWords, parseEmailJoined, parseHeaders } from "./mime.ts";
import { type NormalizedSearch, toImapSearch } from "./search-translate.ts";
import { stripHtmlToText } from "./text-extract.ts";

type Reader = Pick<
  ImapClient,
  "uidSearch" | "fetchHeaderFields" | "fetchMessageRaw"
>;
const recoveryHosts = new Set(["imap.qiye.163.com", "imap.163.com"]);
const fields = ["from", "to", "cc", "subject"] as const;
const contains = (value: string, term: string) =>
  value.normalize().toLowerCase().includes(term.normalize().toLowerCase());

// Only email_search supplies a deadline. Never substitute a local match set
// for native criteria used by a rule, move, delete or raw IMAP expression.
export async function recoverEmptySearch(
  client: Reader,
  host: string | null,
  search: NormalizedSearch,
  deadline?: number,
) {
  if (
    deadline === undefined || !host || !recoveryHosts.has(host.toLowerCase()) ||
    search.raw || !(search.body || search.text || fields.some((k) => search[k]))
  ) return null;

  // Preserve the provider's INTERNALDATE and flag semantics.
  const { since, before, unread, flagged } = search;
  const ids =
    (await client.uidSearch(toImapSearch({ since, before, unread, flagged })))
      .sort((a, b) => b - a);
  const matches: number[] = [];
  let checked = 0;
  let bodies = 0;
  let bytes = 0;
  const timeLeft = () => deadline - imapClockMs() > 6000;
  // Reserve time for the final page FETCH. No previews as a proxy for bodies.
  for (
    let start = 0;
    start < Math.min(ids.length, 500) && timeLeft();
    start += 100
  ) {
    const page = ids.slice(start, start + 100);
    const rows = await client.fetchHeaderFields(page, fields, {
      includeSize: !!(search.body || search.text),
    });
    for (const row of rows) {
      if (!row.headers || !page.includes(row.uid)) continue;
      const headers = parseHeaders(row.headers);
      const values = (key: string) =>
        (headers.get(key) ?? []).map(decodeEncodedWords);
      if (
        fields.some((k) =>
          search[k] && !values(k).some((v) => contains(v, search[k]!))
        )
      ) {
        checked++;
        continue;
      }
      const text = search.text;
      const needText = text &&
        !fields.some((k) => values(k).some((v) => contains(v, text)));
      if (search.body || needText) {
        if (
          !timeLeft() || bodies >= 20 || !row.sizeBytes ||
          row.sizeBytes > 512 * 1024 ||
          bytes + row.sizeBytes > 2 * 1024 * 1024
        ) continue;
        bodies++;
        bytes += row.sizeBytes;
        const message = await client.fetchMessageRaw(row.uid, {
          maxLiteralBytes: 512 * 1024,
        });
        if (!message) continue;
        const parsed = parseEmailJoined(
          message.raw,
          (html) => stripHtmlToText(html, { keepLinks: true }),
        );
        const body = parsed.text ??
          stripHtmlToText(parsed.html ?? "", { keepLinks: true });
        if (
          (search.body && !contains(body, search.body)) ||
          (needText && !contains(body, text) &&
            ![...parsed.headers.values()].flat()
              .some((v) => contains(decodeEncodedWords(v), text)))
        ) {
          checked++;
          continue;
        }
      }
      checked++;
      matches.push(row.uid);
    }
  }
  const partial = checked !== ids.length;
  return {
    matches,
    partial,
    note:
      `NetEase returned no keyword matches. Local search checked ${checked} of ${ids.length} candidates in this folder.` +
      (partial
        ? " Results are incomplete. Narrow the dates with since and before. Large messages may need email_read."
        : ""),
  };
}
