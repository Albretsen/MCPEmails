# Decision: analytics and website tests run without cookies

Decided 2026-12-14 by the owner (Pelset PEL-949, option A).

## Decision

mcpemails.com stores nothing on a visitor's device for analytics or website
tests, so the site needs no cookie consent banner.

- **PostHog** (EU Cloud) runs with `persistence: 'memory'`: no `ph_*_posthog`
  cookie and no localStorage. An anonymous visitor gets a new id on every full
  page load. Signed-in users are still identified (user id + email) on every
  load, so their events join up. Config: `apps/web/src/lib/analytics/posthog.ts`.
- **The `mx_subject` test cookie is removed.** The experiments subject id is now
  an HMAC-SHA256 of IP + user agent + UTC date, keyed with
  `EXPERIMENT_SUBJECT_SECRET` (Vercel, Production only). It rotates every UTC
  day and is never stored in the browser. Browsers that still carry
  `mx_subject` get it deleted on their next request. Code:
  `apps/web/src/lib/experiments/cookieless-subject.ts`, `apps/web/proxy.ts`.
- Privacy policy sections 2.7 and 2.8 updated in every locale in the same PR.

## Costs we accept

- PostHog unique-visitor counts for anonymous traffic are inflated (one id per
  full page load; client-side navigation keeps the id).
- Experiment subjects rotate daily, so a visitor who returns another day may
  see a different variant and counts as a new subject. The signup join still
  works when the signup happens the same day. Visitors behind one shared IP
  with the same browser build share a subject.
- `pricing_compact_cards` (running since 2026-12-13) was re-bucketed when this
  shipped: read its results from the ship date on.
- Without `EXPERIMENT_SUBJECT_SECRET` (local, previews, staging) there is no
  subject: everyone sees the default variant and nothing is counted.

## Not chosen

- A consent banner (option B): more friction on every first visit.
- PostHog `cookieless_mode: 'always'`: needs a project setting on PostHog's
  side, and memory persistence already meets the goal.

## Privacy audit, 2026-12-14 (same day)

Measured in project 399519: autocapture had sent names and a few email
addresses inside `aria-label` attributes, and page URLs carried OAuth state and
email query parameters. Fixed in the browser before sending
(`apps/web/src/lib/analytics/posthog-sanitize.ts`, `before_send`):

- URL properties keep origin + path only; email addresses in a path become `[email]`.
- Autocapture keeps only structural attributes (id, class, role, type,
  data-testid and our own data-* markers) and hrefs without query strings.
- Identify sends the internal user id only. Email was removed from the 101
  existing PostHog persons.

Already in place: session replay off (project and client), client IP discarded
(`anonymize_ips`), EU host only. PostHog's DPA is generated and signed by the
owner under Settings > Legal documents.

Exception autocapture is on (uncaught errors and promise rejections, not
console errors), set explicitly in the client so it does not depend on the
project toggle. `before_send` keeps the error type, mechanism and stack frame
locations, and scrubs messages: email addresses, quoted text, long tokens and
URL queries are removed; frame source context and variables are dropped.
