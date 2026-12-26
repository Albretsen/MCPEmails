# Optional setup measurements

Both switches default off. The app needs `EXPO_PUBLIC_SETUP_METRICS=enabled` at build time and hosted authentication. The web API needs `MOBILE_METRICS_ENABLED=1` at runtime. Do not enable for customers until the release checks below pass. A server switch alone cannot stop an already shipped client from attempting requests.

## What is measured

A setup attempt is in memory. Permission starts the timer. No requests precede opt-in, and there is no retroactive upload. Turning off sharing cancels pending requests and clears measurement state. Previously aggregated counts cannot be extracted by user. A fresh app process starts without permission. The locally chosen task can still personalize setup when sharing is off.

The client sends one request per milestone per consenting attempt. These are consent, first example start and completion, registration start and completion, inbox and assistant connection, activation (both connections together) and a real review. Time measures elapsed wall time since consent, including time in another app, in bands below 15 seconds, 15–29 seconds, 30–59 seconds, one to under five minutes, five minutes or more, or unknown. Intent records the first example chosen after consent, or none. It is an interest signal and does not imply a profession or a mailbox type.

The reply completes when its practice request is approved or rejected. The other tasks complete when the fictional answer opens. For the example completion ratio, compare each task separately. The first task after consent is fixed for reporting, while the latest choice supplies the local suggested prompt. Registration starts when the registration screen opens, or on the next provider or email tap if sharing started on that screen. Registration completion requires the new-account signal and a matching live dashboard. Browser and provider signups infer newness from server timestamps. The counts are estimates. A connection requires an active inbox or confirmed assistant connection in the same workspace. The review event covers successful in-app draft decisions during that session and excludes practice and notification-only actions.

The service accepts only version, platform, milestone, elapsed band and intent. It increments separate intent and elapsed histograms by UTC day, platform and milestone. It never stores raw events, identifiers, addresses, content, typed input, device details or IPs in these counters. The endpoint does not log request bodies. Network infrastructure still processes connection metadata. Do not promise transport anonymity.

## Reading the numbers

Run [the aggregate report](../../scripts/report-mobile-metrics.sql) as a database owner. It covers the previous 28 complete UTC days. Each histogram represents the same events. Use only total rows for volume. Timing and intent rows are breakdowns. Rows below ten events are suppressed. Do not treat a missing row as zero. Avoid slicing the data further or reconstructing small cells by subtraction.

- Compare sample completions to starts and registration completions to starts as directional signals. Check whether the numerator is large enough and the denominator stable. A completion may fall outside its start period.
- For the under-one-minute goal, look at the first three elapsed bands for activated events. Only calculate a share if no required bands are suppressed. This clock begins at consent. Time cold launch to verified activation separately in controlled tests, including provider prompts and browser returns.
- These are client reports from volunteers, subject to dropped requests, restarts and spoofing. They cannot measure unique people, retention, seven-day cohorts or verified account totals. Use the existing signup scoreboard separately. Never join counters to individual accounts or compute an organic signup rate by dividing consenting events by downloads.
- For iOS, use [App Store Connect acquisition reports](https://developer.apple.com/app-store-connect/analytics/) for search and browse. For Android, also review [Play search terms and store conversion](https://support.google.com/googleplay/android-developer/answer/9859173). Grouped or withheld queries are unknown. No extra SDK or advertising ID is necessary.

## Release checks

1. Review launch territories, lawful basis, data processors, international transfers, retention and age requirements with the privacy owner. Check national ePrivacy implementation and [UK storage and access guidance](https://ico.org.uk/for-organisations/direct-marketing-and-privacy-and-electronic-communications/guidance-on-the-use-of-storage-and-access-technologies/what-are-the-exceptions/). Do not assume a statistics exemption.
2. Publish precise purposes, fields, recipients, retention, withdrawal, contact and rights information in the privacy notice. Verify on both signed builds that declining is as easy as accepting, no features depend on consent, withdrawal is reachable throughout setup and no later disclosure is surprising. [Apple review section 5.1](https://developer.apple.com/app-store/review/guidelines/) and [Google Play User Data](https://support.google.com/googleplay/android-developer/answer/10144311).
3. Reconcile all SDKs, hosting and processing against each binary. Declare optional Product Interaction for Analytics in [Apple App Privacy](https://developer.apple.com/app-store/app-privacy-details/) and optional App activity / App interactions for Analytics in [Play Data safety](https://support.google.com/googleplay/android-developer/answer/10787469). Verify linkage and sharing separately. This design does not need cross-company tracking. Check the final binary before making any tracking statement.
4. Apply the migration through normal staging CI. Check pg_cron execution daily at 00:05 UTC and alert on failure. Retain the current UTC date plus 89 previous dates. Review database backups and infrastructure logging separately. Verify no request-body capture, identity enrichment, persistent IP logging for analytics, or forwarding to third parties. Configure an ingress burst limit before enabling. The RPC additionally caps accepted counts at 600 per platform per minute without identifying senders. A flood can exhaust that allowance.
5. With isolated staging data, inspect HTTPS traffic from both builds on accept, decline, withdrawal, sign-out, restart and offline retry. Confirm no cookies, authorization, query strings or replay. Check both histograms and cleanup, both kill switches, unsupported methods, network loss and 429/503 behavior. Validate disclosure accuracy after each SDK or analytics change.

Route tests from apps/web

```sh
node --test --experimental-strip-types --experimental-test-module-mocks --import ./scripts/register-dom-tests.mjs app/api/mobile/metrics/route.test.mjs
```

Database tests are in [mobile_metrics.sql](../../supabase/tests/mobile_metrics.sql).
