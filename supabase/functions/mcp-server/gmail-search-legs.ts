// ---------------------------------------------------------------------------
// gmail-search-legs.ts: run one Gmail search as one or more messages.list walks
// and return a single newest-first list of message refs.
//
// Nearly every search is ONE leg, and then this is the plain cursor walk. A
// search over several folders gets one extra leg per label whose NAME cannot be
// written in a Gmail query (see planGmailFolderScope in search-folder-scope.ts).
// Such a label is selected with `labelIds`, which takes the id and is exact.
//
// It is a module of its own so a test can run it against a fake Gmail; index.ts
// exports nothing.
// ---------------------------------------------------------------------------

import { mapWithConcurrency } from "./provider-concurrency.ts";

const MESSAGES_URL = "https://gmail.googleapis.com/gmail/v1/users/me/messages";

/** Parallel date lookups while merging. Only a search with several legs does any. */
const DATE_LOOKUP_CONCURRENCY = 25;

export interface GmailRef {
  id: string;
  threadId: string;
}

export interface GmailSearchLeg {
  q: string;
  /**
   * Restrict the leg to this label. One id only: `labelIds` ANDs its values, so
   * two would ask for the intersection of the folders instead of their union.
   */
  labelId?: string;
}

export interface GmailSearchRefs {
  /** Newest first, each message once. Holds at least `target` refs if that many match. */
  refs: GmailRef[];
  total: number;
  totalIsEstimate: boolean;
  hasMore: boolean;
}

type Fetch = (url: string, init: RequestInit) => Promise<Response>;

async function gmailJson<T>(url: string, accessToken: string, fetchImpl: Fetch): Promise<T> {
  const resp = await fetchImpl(url, { headers: { Authorization: `Bearer ${accessToken}` } });
  if (!resp.ok) {
    if (resp.status === 401) throw new Error("gmail_auth_failed");
    const errBody = (await resp.json()) as { error?: { message?: string } };
    throw new Error(`Gmail API error: ${errBody.error?.message ?? resp.statusText}`);
  }
  return (await resp.json()) as T;
}

/**
 * Follow Gmail's cursors until the leg holds `target` refs or runs out. Gmail
 * has no numeric offset, and limiting a single request to 100 would incorrectly
 * return an empty page for offset >= 100.
 */
async function walkLeg(
  accessToken: string,
  leg: GmailSearchLeg,
  target: number,
  fetchImpl: Fetch,
): Promise<{ refs: GmailRef[]; estimate: number; more: boolean }> {
  const refs: GmailRef[] = [];
  let pageToken: string | undefined;
  let estimate = 0;
  do {
    const params = new URLSearchParams({
      q: leg.q,
      maxResults: String(Math.min(target - refs.length, 500)),
    });
    if (leg.labelId !== undefined) params.set("labelIds", leg.labelId);
    if (pageToken) params.set("pageToken", pageToken);
    const page = await gmailJson<{
      messages?: GmailRef[];
      resultSizeEstimate?: number;
      nextPageToken?: string;
    }>(`${MESSAGES_URL}?${params}`, accessToken, fetchImpl);
    refs.push(...(page.messages ?? []));
    estimate = page.resultSizeEstimate ?? estimate;
    pageToken = page.nextPageToken;
  } while (pageToken && refs.length < target);
  return { refs, estimate, more: !!pageToken };
}

/** Run the legs and merge them. One leg costs exactly its messages.list calls. */
export async function collectGmailSearchRefs(
  accessToken: string,
  legs: GmailSearchLeg[],
  target: number,
  fetchImpl: Fetch = fetch,
): Promise<GmailSearchRefs> {
  const walked = await Promise.all(
    legs.map((leg) => walkLeg(accessToken, leg, target, fetchImpl)),
  );

  let refs = walked.length === 1 ? walked[0].refs : [
    // A message can carry several of the listed labels; it is still one result.
    ...new Map(walked.flatMap((leg) => leg.refs).map((ref) => [ref.id, ref])).values(),
  ];
  if (walked.length > 1 && refs.length > 1) {
    // Each leg is newest first, but a ref carries no date to interleave them by.
    // A failed lookup fails the search: a guessed date could push a message off
    // the page without anyone knowing.
    const dated = await mapWithConcurrency(refs, DATE_LOOKUP_CONCURRENCY, async (ref) => {
      const meta = await gmailJson<{ internalDate?: string }>(
        `${MESSAGES_URL}/${ref.id}?format=minimal&fields=internalDate`,
        accessToken,
        fetchImpl,
      );
      return { ref, date: Number(meta.internalDate ?? 0) };
    });
    refs = dated.sort((a, b) => b.date - a.date).map(({ ref }) => ref);
  }

  // Gmail's resultSizeEstimate is an approximation, not an exact count: a
  // 14-result subject search reported 201 in production on 2026-08-30. When
  // every walk ran out of pages, though, `refs` holds the WHOLE result set, so
  // its length is measured rather than guessed.
  const more = walked.some((leg) => leg.more);
  const estimate = walked.reduce((sum, leg) => sum + (leg.estimate || leg.refs.length), 0);
  return {
    refs,
    total: more ? estimate : refs.length,
    totalIsEstimate: more,
    hasMore: more || refs.length > target,
  };
}
