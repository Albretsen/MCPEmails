import { raceSearchWithTimeout } from "./bulk-budget.ts";
import type { ImapClient, ImapMessageSummary } from "./imap-client.ts";
import { imapClockMs } from "./imap-timing.ts";
import { decodeEncodedWords, parseEmailJoined, parseHeaders } from "./mime.ts";
import { type NormalizedSearch, toImapSearch } from "./search-translate.ts";
import { stripHtmlToText } from "./text-extract.ts";

type Reader =
  & Pick<ImapClient, "uidSearch" | "fetchHeaderFields" | "fetchMessageRaw">
  & Partial<Pick<ImapClient, "fetchSearchText">>;
const recoveryHosts = new Set(["imap.qiye.163.com", "imap.163.com"]);
export function isNetEaseSearchHost(host: string | null): boolean {
  return !!host && recoveryHosts.has(host.toLowerCase());
}
const fields = ["from", "to", "cc", "subject"] as const;
const normalize = (v: string) =>
  v.normalize().toLowerCase().replace(/[\u00ad\u200b\ufeff]/gu, "").replace(
    /\s+/gu,
    " ",
  );
const contains = (value: string, term: string) =>
  normalize(value).includes(normalize(term));

function eligible(
  host: string | null,
  search: NormalizedSearch,
  deadline?: number,
) {
  return deadline !== undefined && isNetEaseSearchHost(host) &&
    !search.raw &&
    !!(search.body || search.text || fields.some((k) => search[k]));
}

// Only single-folder Enterprise email_search. A native keyword SEARCH can
// consume the entire deadline before the empty-result fallback even starts.
export function directEnterpriseSearch(
  host: string | null,
  search: NormalizedSearch,
  deadline?: number,
) {
  return host?.toLowerCase() === "imap.qiye.163.com" &&
    eligible(host, search, deadline);
}

export function enterprisePage(
  client: ImapClient,
  offset: number,
  limit: number,
  abort: () => void,
  mode: "interactive" | "rule" | "preview" = "interactive",
): ScanPage {
  return {
    mode,
    offset,
    limit,
    abort,
    envelopes: (uids) =>
      client.fetchSummaries(uids, {
        includePreview: false,
        envelopeOnly: true,
        includeCc: true,
      }),
    summaries: (uids) =>
      client.fetchSummaries(uids, { includePreview: mode === "interactive" }),
  };
}

type ScanPage = {
  mode?: "interactive" | "rule" | "preview";
  offset: number;
  limit: number;
  envelopes: (uids: number[]) => Promise<ImapMessageSummary[]>;
  summaries: (uids: number[]) => Promise<ImapMessageSummary[]>;
  abort: () => void;
};

// HEADER.FIELDS can require the server to read every message from disk.
// Use indexed envelope metadata for address/subject scans. Only matches
// need a BODYSTRUCTURE and preview.
function envelopeMatches(
  { envelope }: ImapMessageSummary,
  search: NormalizedSearch,
) {
  return fields.every((k) => {
    const term = search[k];
    if (!term) return true;
    if (k === "subject") {
      return envelope.subject !== "(no subject)" &&
        contains(decodeEncodedWords(envelope.subject), term);
    }
    return envelope[k]?.some((a) =>
      contains(
        a.name ? `${decodeEncodedWords(a.name)} <${a.email}>` : a.email,
        term,
      )
    );
  });
}

const htmlText = (html: string) => stripHtmlToText(html, { keepLinks: true });
function bodyMatches(parts: string[], body?: string, text?: string) {
  let foundBody = !body, foundText = !text;
  for (const raw of parts) {
    const parsed = parseEmailJoined(raw, htmlText);
    const visible = [parsed.text ?? "", htmlText(parsed.html ?? "")];
    if (body && visible.some((v) => contains(v, body))) foundBody = true;
    if (
      text && (visible.some((v) => contains(v, text)) ||
        [...parsed.headers.values()].flat().some((v) =>
          contains(decodeEncodedWords(v), text)
        ))
    ) foundText = true;
  }
  return foundBody && foundText;
}

export async function recoverEmptySearch(
  client: Reader,
  host: string | null,
  search: NormalizedSearch,
  deadline?: number,
  scan?: ScanPage,
) {
  if (deadline === undefined || !eligible(host, search, deadline)) return null;
  const { since, before, unread, flagged } = search;
  const matches: number[] = [];
  const summaries: ImapMessageSummary[] = [];
  const offset = scan?.offset ?? 0;
  let cursor = offset, checked = 0, bodies = 0, bytes = 0;
  let ids: number[] = [];
  const timeLeft = () => deadline - imapClockMs() > 6000;
  const maxBody = 512 * 1024;
  const requested = search.text ? fields : fields.filter((k) => search[k]);
  const wantsBody = !!(search.body || search.text);
  // Keep the matched envelopes before any optional preview work. Otherwise a
  // slow BODYSTRUCTURE or body prefix on the first batch traps every retry
  // at the same offset even though we already know which messages matched.
  const envelopeOnly = new Set<number>();
  let stopped = false;
  async function run() {
    ids =
      (await client.uidSearch(toImapSearch({ since, before, unread, flagged })))
        .sort((a, b) => b - a);
    const envelopes = !wantsBody && scan?.envelopes;
    const end = Math.min(ids.length, offset + (envelopes ? 4000 : 500));
    // Rules cannot page through sparse matches. Amortize cross-region latency
    // over larger envelope batches but bound the UID command to about 4 KB.
    const batchSize = envelopes && (scan?.mode === "rule" || scan?.mode === "preview")
      ? (ids[0] > 999999999 ? 350 : 400)
      : scan && wantsBody ? 4 : 100;
    while (
      cursor < end && !stopped && timeLeft() && bodies < 20 &&
      bytes < 2 * 1024 * 1024
    ) {
      const page = ids.slice(
        cursor,
        Math.min(
          end,
          cursor + batchSize,
        ),
      );
      const metadata = envelopes
        ? new Map((await envelopes(page)).map((row) => [row.uid, row]))
        : null;
      const rows = metadata ? [] : await client.fetchHeaderFields(
        page,
        requested.length ? requested : ["subject"],
        { includeSize: wantsBody },
      );
      const byId = new Map(rows.map((r) => [r.uid, r]));
      const batch: number[] = [];
      let consumed = 0, verified = 0;
      for (const uid of page) {
        if (stopped || !timeLeft()) break;
        if (metadata) {
          consumed++;
          const summary = metadata.get(uid);
          if (!summary) continue;
          verified++;
          if (envelopeMatches(summary, search)) batch.push(uid);
          if (scan && matches.length + batch.length >= scan.limit) break;
          continue;
        }
        const row = byId.get(uid);
        if (!row || (!row.headers && !row.sizeBytes)) {
          consumed++;
          continue;
        }
        const headers = parseHeaders(row.headers);
        const values = (k: string) =>
          (headers.get(k) ?? []).map(decodeEncodedWords);
        if (
          fields.some((k) =>
            search[k] && !values(k).some((v) => contains(v, search[k]!))
          )
        ) {
          consumed++;
          verified++;
          continue;
        }
        const text = search.text;
        const needText = text &&
          !fields.some((k) => values(k).some((v) => contains(v, text)));
        if (search.body || needText) {
          const large = !row.sizeBytes || row.sizeBytes > maxBody;
          const cost = large ? maxBody : row.sizeBytes!;
          if (bodies >= 20 || bytes + cost > 2 * 1024 * 1024) break;
          bodies++;
          bytes += cost;
          const content = large
            ? await client.fetchSearchText?.(uid, maxBody)
            : await client.fetchMessageRaw(uid, { maxLiteralBytes: maxBody })
              .then((m) => m?.raw ? { parts: [m.raw], complete: true } : null);
          if (
            !content ||
            !bodyMatches(
              content.parts,
              search.body,
              needText ? text : undefined,
            )
          ) {
            consumed++;
            if (content?.complete && !(large && needText)) verified++;
            continue;
          }
        }
        consumed++;
        verified++;
        batch.push(uid);
        if (scan && matches.length + batch.length >= scan.limit) break;
      }
      if (stopped || !consumed) break;
      if (metadata) {
        for (const uid of batch) {
          summaries.push(metadata.get(uid)!);
          envelopeOnly.add(uid);
        }
      } else if (scan && batch.length) {
        const result = await scan.summaries(batch);
        if (stopped) return;
        const byUid = new Map(result.map((s) => [s.uid, s]));
        for (const uid of batch) {
          const summary = byUid.get(uid);
          if (summary) summaries.push(summary);
          else verified--;
        }
      }
      cursor += consumed;
      checked += verified;
      matches.push(...batch);
      if (consumed < page.length || (scan && matches.length >= scan.limit)) {
        break;
      }
    }
  }
  if (scan && Number.isFinite(deadline)) {
    try {
      await raceSearchWithTimeout(
        run,
        Math.max(0, deadline - imapClockMs() - 2000),
        () => {
          stopped = true;
          scan.abort();
        },
      );
    } catch (error) {
      if (!stopped) {
        if (
          !(error instanceof Error) || error.message !== "IMAP read timeout"
        ) throw error;
        stopped = true;
        scan.abort();
      }
    }
  } else await run();
  // Never present failure before the first checkpoint as an empty result.
  if (scan && scan.mode !== "preview" && cursor === offset && (stopped || cursor < ids.length)) {
    throw new Error("search_timeout");
  }
  // Rules have no continuation token. Only a fully verified prefix that
  // filled the requested window is equivalent to a capped native search.
  if (
    scan?.mode === "rule" && (stopped || checked !== cursor - offset ||
      (cursor < ids.length && summaries.length < scan.limit))
  ) {
    throw new Error("search_timeout");
  }
  // One optional FETCH for the whole page. Its timeout closes the socket
  // without changing scan completeness, total or the continuation offset.
  if (
    scan && scan.mode !== "rule" && scan.mode !== "preview" && !stopped && envelopeOnly.size && timeLeft()
  ) {
    try {
      const detailed = await raceSearchWithTimeout(
        () => scan.summaries(matches),
        Math.min(3000, deadline - imapClockMs() - 2000),
        scan.abort,
      );
      const byUid = new Map(detailed.map((row) => [row.uid, row]));
      for (const [index, summary] of summaries.entries()) {
        const row = byUid.get(summary.uid);
        if (!row) continue;
        summaries[index] = row;
        envelopeOnly.delete(row.uid);
      }
    } catch (error) {
      if (!(error instanceof Error)) throw error;
      if (error.message === "IMAP read timeout") scan.abort();
      else if (error.message !== "search_timeout") throw error;
    }
  }
  const more = cursor < ids.length && cursor > offset;
  const partial = stopped || checked !== Math.max(0, ids.length - offset);
  const skipped = cursor - offset - checked;
  const incompletePreview = scan?.mode === "preview" &&
    (stopped || skipped > 0 || (more && summaries.length < scan.limit));
  const previewNote = incompletePreview
    ? "Incomplete NetEase preview. " +
      (stopped && !ids.length ? "The mailbox did not return the candidate list in time." :
        `Checked ${checked} of ${ids.length} messages.`) +
      " More messages may match. Narrow the date range and preview again."
    : undefined;
  return {
    matches,
    summaries,
    envelopeOnly,
    partial,
    next: more ? cursor : null,
    previewNote,
    note: previewNote ??
      ((scan
        ? "NetEase local search. "
        : "NetEase returned no keyword matches. ") +
      `Checked ${checked} of ${ids.length} candidates in this folder starting at offset ${offset}.` +
      (envelopeOnly.size
        ? ` Previews and attachment status are unavailable for ${envelopeOnly.size} matches. Use email_read for details.`
        : "") +
      (scan && more
        ? " Results are incomplete. Continue with next_offset even if no matches were returned."
        : "") +
      (skipped
        ? ` Could not fully check ${skipped} messages. Use email_read to verify them.`
        : "") +
      (partial && (!scan || !more)
        ? " Results are incomplete. Narrow the dates with since and before."
        : "")),
  };
}
