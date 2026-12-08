/**
 * The "Review MCPEmails on Trustpilot" card on the dashboard Overview (MCPE-31).
 *
 * WHO. A workspace owner whose first payment was at least 14 days ago. Nothing
 * else: no usage, ticket, plan or cancellation filter. Trustpilot forbids
 * picking whom to invite by how happy they are likely to be, so do not add one.
 *
 * NEVER A SECOND CARD. The card is the lowest priority thing on the dashboard:
 * if any other card, banner, notice, guide or pop-up is on screen (or was when
 * the page loaded), it is not shown. A NEW notice added to the dashboard must
 * be added to the blockers passed in from App.jsx and Pages.jsx.
 *
 * ONCE. "Write a review" and "Don't show again" are both saved to the person's
 * account (src/lib/notices/dismissed-notices.ts) and the card never returns.
 */

export const REVIEW_URL = 'https://www.trustpilot.com/evaluate/mcpemails.com';
export const REVIEW_MIN_PAID_DAYS = 14;
export const REVIEW_DISMISSED_KEY = 'review:trustpilot';
export const REVIEW_OPENED_KEY = 'review:trustpilot-opened';

const DAY_MS = 86_400_000;

/** Return-URL parameters that open a toast, panel or dialog on arrival. */
const ARRIVAL_PARAMS = [
  'checkout', 'connected', 'error', 'admin_consent', 'elsewhere', 'joined',
  'connect', 'setup', 'firstrun', 'upgrade', 'signup_method', 'onboarding_client',
];

export function arrivedWithNotice(searchParams) {
  return ARRIVAL_PARAMS.some((key) => Boolean(searchParams?.get(key)));
}

/**
 * Whether the person is due the ask at all, decided on the server.
 *
 * `paidRows` are the checkout_completed / pass_checkout_completed funnel rows
 * of every workspace this person owns. The earliest must be 14 days old. The
 * active workspace's own first checkout must be too, so the card never meets
 * the first-14-days checklist (FirstWeekChecklist.jsx).
 */
export function reviewAskDue({ isOwner, paidRows = [], workspaceId = null, dismissed = [], now = Date.now() }) {
  if (!isOwner) return false;
  if (dismissed.includes(REVIEW_DISMISSED_KEY) || dismissed.includes(REVIEW_OPENED_KEY)) return false;
  const earliest = (rows) => Math.min(...rows.map((r) => Date.parse(r.occurred_at)).filter(Number.isFinite));
  const first = earliest(paidRows);
  if (!Number.isFinite(first) || now - first < REVIEW_MIN_PAID_DAYS * DAY_MS) return false;
  const here = earliest(paidRows.filter((r) => r.workspace_id === workspaceId && r.stage === 'checkout_completed'));
  return !(Number.isFinite(here) && now - here < REVIEW_MIN_PAID_DAYS * DAY_MS);
}

/** Due, and nothing else is asking for attention. */
export function showReviewCard({ due, blockers = [] }) {
  return due === true && !blockers.some(Boolean);
}
