// ---------------------------------------------------------------------------
// imap-search-partial.ts: what an email_search keeps when time runs out.
//
// ── Why ────────────────────────────────────────────────────────────────────
// Measured 2026-12-15 to 12-22 over 5,503 search timeouts: in 44% of them the
// server had already answered something useful. Some folders were finished, or
// the matching messages were known and only their summaries were still on the
// way. The timer threw all of it away and the caller got `search_timeout`.
//
// ── What this holds ────────────────────────────────────────────────────────
//   1. The order summaries are downloaded in. A page is fetched newest first,
//      in batches, when it is large, when the host is known to be slow, or
//      when little time is left. Whatever has arrived is then always the
//      newest part of the page, so the next page can start exactly after it.
//      Every other page is still ONE fetch: a batch costs a round trip.
//   2. The hand-over: searchImapMessages keeps `progress.salvage` pointing at
//      a function that builds an answer from what has arrived so far, and
//      executeSearchEmails calls it when the deadline fires.
//   3. The sentences. A partial answer must never read as a complete one, and
//      an answer with nothing to show stays an ERROR: "no messages" from half
//      the folders is too easy to repeat as "you have no such mail".
//
// Only email_search uses any of this. search_and_move and search_and_delete
// act on the result set, and a partial set is not one they may act on.
//
// Separate from index.ts because index.ts calls `Deno.serve` at load.
// ---------------------------------------------------------------------------

import { hasTimeForNextFolder } from "./imap-search-budget.ts";
import { imapClockMs } from "./imap-timing.ts";

/** What could be kept: an answer, facts for the error text, or nothing. */
export type SearchSalvage<T> = { result: T } | { known: string } | null;

/** Filled in by the search while it runs, read by its caller at the deadline. */
export interface SearchProgress<T> {
  salvage: (() => SearchSalvage<T>) | null;
}

/** A page larger than this is fetched in batches on any host. */
export const LARGE_PAGE = 40;
const LARGE_PAGE_BATCH = 20;
const SLOW_BATCH = 10;
/** With less time than this left, fetch in small batches on any host. */
export const LITTLE_TIME_MS = 12_000;
/** A first batch faster than this means the rest can go in one fetch. */
const FAST_BATCH_MS = 1_500;

/**
 * NetEase (163.com and its business hosts) sends about 0.6 s per summary, so
 * a page of 40 cannot arrive in 30 seconds. 754 of the 1,127 timeouts during
 * a summary download were on these hosts.
 */
export function isSlowSummaryHost(host: string | null): boolean {
  return !!host && /(^|\.)(163\.com|126\.com|yeah\.net)$/i.test(host);
}

/** Batch size for this page, or null for the ordinary single fetch. */
export function summaryBatchSize(
  pageSize: number,
  host: string | null,
  remainingMs: number,
): number | null {
  if (isSlowSummaryHost(host) || remainingMs < LITTLE_TIME_MS) return SLOW_BATCH;
  return pageSize > LARGE_PAGE ? LARGE_PAGE_BATCH : null;
}

/**
 * Fetch `uids` (newest first) in batches until they are all here or the next
 * batch would not fit before the deadline. `onBatch` is told after each batch
 * how many uids have been asked for and answered, which is what the next page
 * starts from: a message deleted meanwhile returns no summary but is covered.
 */
export async function fetchNewestFirst<S>(opts: {
  uids: readonly number[];
  batchSize: number;
  /** A known slow host stays in batches however fast its first one was. */
  host: string | null;
  deadlineAtMs: number;
  fetch: (uids: number[]) => Promise<S[]>;
  onBatch: (summaries: S[], covered: number) => void;
  now?: () => number;
}): Promise<void> {
  const now = opts.now ?? imapClockMs;
  const times: number[] = [];
  let at = 0;
  while (at < opts.uids.length) {
    if (!hasTimeForNextFolder(opts.deadlineAtMs - now(), times)) return;
    // A fast first batch: the rest in one go, if at that pace it still fits.
    const rest = !isSlowSummaryHost(opts.host) && times.length === 1 && times[0] < FAST_BATCH_MS &&
      hasTimeForNextFolder(
        opts.deadlineAtMs - now(),
        [times[0] * (opts.uids.length - at) / opts.batchSize],
      );
    const batch = opts.uids.slice(at, rest ? undefined : at + opts.batchSize);
    const startedMs = now();
    const summaries = await opts.fetch(batch);
    times.push(now() - startedMs);
    at += batch.length;
    opts.onBatch(summaries, at);
  }
}

/** Note for a page the server only sent part of. */
export function partialPageNote(covered: number, wanted: number): string {
  return `PARTIAL PAGE: the mail server was too slow to send every message on this page, so it ` +
    `holds the ${covered} that arrived last, of ${wanted}. The other messages do match and are NOT shown here. ` +
    `next_offset continues right after the ones shown.`;
}

/** Note for a multi-folder search that ran out of time while one was running. */
export function partialFoldersNote(
  finished: readonly string[],
  unfinished: string,
  notStarted: readonly string[],
): string {
  return `PARTIAL RESULT: the search ran out of time, so it covers ${finished.length} of ` +
    `${finished.length + 1 + notStarted.length} folders: ${finished.join(", ")}. ` +
    `NOT searched to the end: ${unfinished}.` +
    (notStarted.length > 0 ? ` NOT searched: ${notStarted.join(", ")}.` : "") +
    ` No message from those folders is in these results, and \`total\` is null for that reason. ` +
    `Run the search again with include_folders set to them to cover the rest.`;
}

/** Note for results whose previews had not all arrived. */
export function missingPreviewsNote(missing: number): string {
  return `The mail server was too slow to send every preview: ${missing} of these messages ` +
    `have an empty \`preview\`. The messages themselves are complete matches.`;
}

/**
 * How to read on after some folders were left out. An offset counts matches
 * across every folder searched, so it means nothing once the set of folders
 * changes: following one skipped 20 messages in the 2026-12-22 review. Such an
 * answer therefore has no next page, and says how to get the rest instead.
 */
export function partialPagingNote(finished: readonly string[], matches: number, shownTo: number): string {
  return matches > shownTo
    ? `The searched folders hold ${matches} matches in all, more than are shown. There is no next ` +
      `page for this answer: to read on, search with include_folders set to exactly ` +
      `${finished.join(", ")} and offset ${shownTo}.`
    : "";
}

/** Error text: the matches are known, none of them could be shown. */
export function matchesNotSentText(
  matches: number,
  folder: string,
  opts: { atLeast?: boolean; notSearched?: readonly string[] } = {},
): string {
  const notSearched = opts.notSearched ?? [];
  return `${opts.atLeast ? "At least " : ""}${matches} ${matches === 1 ? "message matches" : "messages match"} ` +
    `in ${folder}, but the mail server was too slow to send their details, so none are shown. ` +
    (notSearched.length > 0 ? `NOT searched: ${notSearched.join(", ")}. ` : "") +
    `A smaller limit (for example 5) asks the server for less.`;
}

/** Error text: some folders finished, with nothing on this page to show. */
export function foldersWithoutResultsText(
  finished: readonly string[],
  matches: number,
  unfinished: string,
  notStarted: readonly string[],
): string {
  return `This is not an answer for the whole mailbox. Finished: ${finished.join(", ")} ` +
    `(${matches === 0 ? "no matches" : `${matches} matches, none on this page`}). ` +
    `Not finished: ${unfinished}.` +
    (notStarted.length > 0 ? ` Not searched: ${notStarted.join(", ")}.` : "") +
    ` include_folders set to the folders that were not finished or not searched covers the rest.`;
}
