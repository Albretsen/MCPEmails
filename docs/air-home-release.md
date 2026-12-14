# Air homepage pilot

Status is **off**. The lab remains a separate staging-only, non-indexed preview. The public experiment renders at the existing English homepage URL. All translated routes retain the original page. No visitor is sent to a lab URL.

## Before release

- Approve the final design, write and review the localized versions, and verify each locale's visible content, offers, translated links, canonical, alternates and structured data. Keep those pages on the original until separately enabled.
- Port the homepage changes onto current main. Preserve its cookieless proxy and memory-only analytics. Do not promote the full staging branch. Apply the reviewed homepage_air_pilot migration through the normal production migration process. It inserts a draft only.
- In a non-production rehearsal with a dedicated experiment secret and test Stripe account, compare both arms at /. Verify HTTP 200, one H1 and JSON-LD graph, no robots exclusion on the indexable build, identical canonical and alternate URLs, pricing and checkout in each currency and billing mode. Verify no shared caching of different assignments. Exclude lab controls and lab routing. Confirm reduced motion.
- Check password and OAuth signup, including direct checkout and onboarding. Confirm one visible assignment per daily subject, a new owner's workspace link, a successful real mailbox action, and one matching paid test subscription on the growth board. Check assignment failures and unmatched Stripe data. Never seed artificial assignments into the production test.
- Save a fresh Search Console homepage baseline and deployment rollback target. Verify EXPERIMENT_SUBJECT_SECRET is available server-side. An absent secret serves the original without measuring.

## After explicit launch approval

Set the server environment variable AIR_HOME_PILOT to enabled and deploy with homepage_air_v1 still draft. Verify no traffic. Start that experiment in Growth → Experiments only with Original 90 and Air 10. Two independent gates are required. Keep the weights fixed. Draft, conclusion, invalid configuration and lookup failures serve the original. A concluded winner needs a separate deliberate release.

Both variants use the same URL and metadata. No crawler-specific targeting, redirects or experiment noindex. Follow [Google's website testing guidance](https://developers.google.com/search/docs/crawling-indexing/website-testing). Review at 24 hours, seven days and 28 days. End the pilot once sufficient evidence is available. Remove the experiment code when the decision is final.

## Readout and rollback

The board uses estimated daily visitors with visible pages. IDs change at UTC midnight and shared networks can merge browsers. Same-day signups only. Revenue follows the linked owner's current subscription, normalized to net monthly USD using Growth's Stripe data. It excludes canceled, paused, internal and fully discounted subscriptions. This measures current new MRR, not frozen first invoices. Activation counts the first successful action on a real inbox within seven days of signup. Review mature cohorts before interpreting lift. The initial 10% is for detecting regressions and may have too few paid accounts to decide a winner.

Return the experiment to draft for unexpected indexing, checkout, exposure or attribution problems. Allow 30 seconds for experiment cache expiry. Disable AIR_HOME_PILOT and redeploy or restore the previous deployment if necessary. Check / and translated routes again. Preserve assignments for analysis.
