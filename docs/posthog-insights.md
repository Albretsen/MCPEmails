# PostHog operations

The website never runs these scripts. Analytics waits until page load and idle time. Staging skips it even when given a key. To disable production collection, remove NEXT_PUBLIC_POSTHOG_KEY and rebuild. Changing dashboards needs no web deployment.

## Review and publish

Run from the repository root with Node 24. The plan and tests run offline.

```sh
node --test scripts/posthog-dashboards.test.mjs
node scripts/posthog-dashboards.mjs
```

For authenticated commands set POSTHOG_PROJECT_ID to 399519 and supply POSTHOG_PERSONAL_API_KEY through the operator's secret environment. Never add a personal key to the web project. Use project-scoped query access for validation and grant dashboard and insight read/write access only when provisioning.

```sh
node scripts/posthog-privacy-check.mjs
node scripts/posthog-dashboards.mjs --validate
node scripts/posthog-dashboards.mjs --apply
```

The privacy check returns counts of possible exposure in the last 90 days. Investigate positives privately. It cannot prove absence or remove historical data. Applying validates all queries before creating missing objects. It preserves exact-name matches, including manual changes. Check links and sample counts before enabling notifications.

## Monitoring

The optional --alerts flag with --apply requires POSTHOG_ALERT_USER_ID and alert permissions. The optional --weekly flag with --apply requires POSTHOG_REPORT_EMAIL and subscription permissions. Use only an approved internal recipient. The four daily thresholds are starting values. Review sample sizes and adjust against two weeks of data. The Monday summaries cover reliability and feature discovery.

Count Connect and Done as button interactions. A skipped step, an early click before idle, a reload before sign-in or a blocked SDK can leave a gap. Check actual activation, payment and tool usage in first-party reports. The 7 and 30 day feature reports require mature cohorts and use the first observed dashboard event within 120 days. Missing observations can make an established account appear new.

OWED: 2026-12-21 — Compare signed-in setup clicks, exceptions per affected browser, first successful tool calls, page load and interaction latency with the prior week. Check the aggregate privacy report and investigate any new matches.
