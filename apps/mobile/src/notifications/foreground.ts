import { t } from '../i18n/index.ts';
import type { AppData, AttentionItem } from '../settings/contract.ts';
import type { Banner } from './bannerTransition.ts';
import { resolveReview } from './review.ts';

export function reviewRef(data: AppData, row: AttentionItem) {
  return { userId: data.user.id, workspaceId: data.workspaceId, id: row.id,
    createdAt: row.createdAt, revision: String(row.revision) };
}
type Ref = ReturnType<typeof reviewRef>;

// A revision changes on edit. A fresh request can reuse the same id when
// an operator repeats a scenario. Only the latter should ring again.
/** The requests that are new in a snapshot, oldest first.
 * `renewed`: expired requests that this phone put back up. What replaced them doesn’t ring here. */
export function foregroundArrivals(renewed: ReadonlySet<string> = new Set()) {
  let scope = '';
  const seen = new Set<string>();
  return (snapshot: AppData, baseline = false, now = Date.now()) => {
    const next = JSON.stringify([snapshot.user.id, snapshot.workspaceId]);
    if (scope !== next || baseline) {
      scope = next;
      baseline = true;
      seen.clear();
    }
    const arrived: AttentionItem[] = [];
    const present = new Set<string>();
    for (const row of snapshot.attention) {
      if (row.kind !== 'approval') continue;
      const key = JSON.stringify([row.id, row.createdAt]);
      present.add(key);
      if (seen.has(key)) continue;
      seen.add(key);
      // Backfilled history (including resetting sample data) goes in the
      // queue silently.
      const time = Date.parse(row.createdAt);
      if (snapshot.activity?.some(entry => entry.renewedAs === row.id && renewed.has(entry.id))) continue;
      if (baseline || !Number.isFinite(time) || time > now + 60_000 || now - time > 5 * 60_000 || !decidable(snapshot, row)) continue;
      arrived.push(row);
    }
    // Keep a small replay window beyond the active requests.
    if (seen.size > present.size + 256) {
      for (const key of seen) {
        if (!present.has(key)) seen.delete(key);
        if (seen.size <= present.size + 256) break;
      }
    }
    return arrived.sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt)).map(row => reviewRef(snapshot, row));
  };
}
const decidable = (data: AppData, row: AttentionItem) => !!row.draft && data.canWrite && (row.canDecide ?? data.noDelivery);

/** What the card at the top is about. A request that comes in while it is there joins it: one card, not a row of them. */
export type News = { batch: number; refs: Ref[] };
export const noNews: News = { batch: 0, refs: [] };

export function addNews(news: News, arrived: Ref[], data: AppData): News {
  const waiting = news.refs.filter(ref => resolveReview(ref, data));
  if (!arrived.length && waiting.length === news.refs.length) return news;
  return { batch: news.batch + (waiting.length ? 0 : 1), refs: [...waiting, ...arrived] };
}
/** Without the request that was opened, or without any. */
export function dropNews(news: News, id?: string): News {
  const refs = id === undefined ? [] : news.refs.filter(ref => ref.id !== id);
  return refs.length === news.refs.length ? news : { ...news, refs };
}

/** What is still news with this page on screen. A request that is open isn't. In the list of requests, with its first
 * row in sight (`listed`), a new one comes in as a row: a card would only lie over it. */
export function unseen(news: News, page: { name: string; params?: object } | undefined, listed: boolean): News {
  if (page?.name === 'Request') return dropNews(news, (page.params as { id: string }).id);
  return page?.name === 'Feed' && listed ? dropNews(news) : news;
}

/** The requests on the card that this person can still decide, newest first. */
export const newsRows = ({ refs }: News, data: AppData) => refs.flatMap(ref => {
  const target = resolveReview(ref, data);
  return data.attention.filter(row => row.kind === 'approval' && row.id === target?.id && decidable(data, row));
}).reverse();

const subjectOf = ({ subject }: AttentionItem) => !subject.trim() || subject === 'No subject' ? t('No subject') : subject;
/** Who asks, and for what. The app is open and unlocked, so it can say it. */
export function newsCard(batch: number, rows: AttentionItem[], { mailboxes }: Pick<AppData, 'mailboxes'>): Banner | undefined {
  if (!rows.length) return;
  const key = String(batch), count = rows.length, line = rows.map(subjectOf).join(' · ');
  if (count > 1) return { key, count, line, title: t('{count} new requests', { count }) };
  const [{ assistant, mailboxId }] = rows;
  return { key, count, line, title: assistant ? t('{name} wants to send an email', { name: assistant }) : t('New request'),
    // Which inbox only matters when there are more.
    inbox: mailboxes.length > 1 ? mailboxes.find(box => box.id === mailboxId)?.email : undefined };
}

type Owner = { status: string; userId: string | null };
export function bannerScope(owner: Owner, data: AppData | undefined, stale: boolean, foreground: boolean) {
  if (owner.status === 'signedIn' && owner.userId && owner.userId === data?.user.id &&
      data.workspaceId && data.canWrite && !stale && foreground) return data;
}

export type ReviewIntent = { ref: Ref; mailboxId: string; expires: number };

// Keep only identifiers until the request opens. A tap never grants
// permission to act on a newer revision or a different inbox.
export function bannerTarget(data: AppData | undefined, intent: ReviewIntent, now = Date.now()) {
  const { ref } = intent;
  if (!data || now >= intent.expires || ref.userId !== data.user.id || ref.workspaceId !== data.workspaceId) return;
  const row = data.attention.find(item => item.kind === 'approval' && item.id === ref.id &&
    item.createdAt === ref.createdAt && String(item.revision) === ref.revision);
  if (!row || row.mailboxId !== intent.mailboxId || !decidable(data, row)) return;
  const { id, createdAt, revision, mailboxId } = row;
  return { id, createdAt, revision, mailboxId };
}
