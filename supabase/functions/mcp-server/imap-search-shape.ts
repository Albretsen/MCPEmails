// ---------------------------------------------------------------------------
// imap-search-shape.ts: which KIND of search ran, for the tools/call log line.
//
// The 2026-12-22 timeout study could show that one SEARCH command was too slow
// on mailboxes that are normally fast, but not why: which fields were searched
// was logged nowhere. These are yes/no flags and coarse sizes. Never a term,
// an address, a folder name or an exact date.
// ---------------------------------------------------------------------------

import type { SearchFact } from "./imap-timing.ts";
import type { NormalizedSearch } from "./search-translate.ts";

const DAY_MS = 86_400_000;
const SPAN_BUCKETS = [1, 7, 31, 92, 366, 1_830];

/** Days covered, rounded up to a bucket; 0 when there is no lower bound. */
export function spanBucketDays(since?: string, before?: string, nowMs = Date.now()): number {
  const from = since === undefined ? NaN : Date.parse(since);
  if (!Number.isFinite(from)) return 0;
  const parsedTo = before === undefined ? nowMs : Date.parse(before);
  const days = Math.max(0, ((Number.isFinite(parsedTo) ? parsedTo : nowMs) - from) / DAY_MS);
  return SPAN_BUCKETS.find((b) => days <= b) ?? 9_999;
}

/** Message count rounded down to a power of ten: 0, 1, 10, 100, 1000 and up. */
export function sizeBucket(messages: number): number {
  return messages < 1 ? 0 : 10 ** Math.floor(Math.log10(messages));
}

export function searchShape(
  search: NormalizedSearch,
  allFolders: boolean,
  nowMs = Date.now(),
): Partial<Record<SearchFact, number>> {
  const has = (v: unknown) => (v === undefined || v === "" ? 0 : 1);
  const terms = [search.from, search.to, search.cc, search.subject, search.body, search.text, search.raw];
  return {
    q_from: has(search.from),
    q_to: has(search.to),
    q_cc: has(search.cc),
    q_subject: has(search.subject),
    q_body: has(search.body),
    q_text: has(search.text),
    q_raw: has(search.raw),
    q_flags: has(search.unread) | has(search.flagged),
    q_since: has(search.since),
    q_before: has(search.before),
    q_span_days: spanBucketDays(search.since, search.before, nowMs),
    // deno-lint-ignore no-control-regex
    q_non_ascii: terms.some((t) => t !== undefined && /[^\x00-\x7F]/.test(t)) ? 1 : 0,
    all_folders: allFolders ? 1 : 0,
  };
}
