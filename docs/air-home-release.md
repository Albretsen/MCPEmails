# Air release candidate

Hold for explicit approval. No automatic reset. The migrations alone do not restart the site test.

## Assignment and measurement

Norwegian connections receive Air on both surfaces while running. They do not enroll, create an Air cookie or change an existing assignment. Prior assignments and workspace-level activity remain in the report. The split below applies elsewhere.

- The public journey reuses homepage_air_night_v1. Eligible HTML visits automatically receive a signed first-party preference for 30 days. Turning off AIR_JOURNEY_RELEASE stops issuance. Half see Original and half see Air. Clearing cookies, changing browsers or withdrawing ends that continuity. A decline saves only the word declined. Visitors who decline see Original and are excluded from both arms. Change the choice at /privacy#air-consent. Signed-in visitors without a choice are not prompted. The redesigned homepage is English only.
- Dashboard air_dashboard_v1 uses a separate 50/50 hash of the workspace ID. Everyone in that workspace gets the same dashboard across devices. Dashboard exposure begins on a signed-in dashboard render. Preview pins are staging only. Keep the experiment keys, order, weights and the site name “Air · Site journey” fixed.
- Keep existing URLs, canonical tags and alternates. See [Google’s website testing guidance](https://developers.google.com/search/docs/crawling-indexing/website-testing).

## Launch after approval

1. Verify the target database and deployment revision. Apply 20261215142000_air_dashboard_experiment.sql then 20261215143000_air_growth.sql through the normal migration process. Confirm the dashboard is a fresh draft and Growth can read both tests. Check the preview on staging with overrides cleared.
2. Pause the homepage pilot in Growth → Experiments. Leave both tests in draft with control then air, 50 each, and no winner. Disable AIR_HOME_PILOT. Deploy the candidate with AIR_JOURNEY_RELEASE=enabled and AIR_DASHBOARD_RELEASE=enabled. Verify EXPERIMENT_SUBJECT_SECRET is set and consistent across instances. Drain all previous pilot writers and wait at least 30 seconds for cached decisions to expire. Confirm Original on both surfaces before cutover.
3. With psql connected to the verified target, run the following once. It archives only the pilot definition and assignments in the restricted air_pilot_archive schema, clears only pilot assignments and starts both tests atomically. Shared signup links and unrelated experiments remain intact. On failure inspect the guard conditions before proceeding. Do not bypass the replay guard.

    psql -X -v ON_ERROR_STOP=1 -v approve_air=reset-air-and-start -f scripts/releases/air-cutover.sql

4. Allow cache expiry. Check decline, acceptance, repeat navigation and withdrawal with a clean browser. Check a signed-in workspace on two devices. Verify /admin/growth#air shows both tests running, a fresh start time, new assignments and recent exposure times. A new run starts empty. Watch for missing traffic, persistent imbalance, database errors and unavailable Stripe matches. Review archive retention separately.

## Review and rollback

Site signup attribution lasts 30 days from first exposure. Check activation within seven days of signup and current monthly revenue per 1,000 participating browsers. Dashboard activity measures successful inbox actions in the first 24 hours and days 2–7. Only completed dashboard intervals enter those rates. Compare mature cohorts and review both tests separately.

Pause either experiment independently in Growth and allow 30 seconds for caches. Verify Original on that surface. Keep the site flag enabled while paused to allow withdrawal. For emergency rollback disable the affected release flag, keep the legacy pilot off on every revision and retain assignments. Never repeat the reset to resume a test.

## Updating the Growth comparison

AIR_RELEASE is the December 16 dashboard cutoff and the minimum site cutoff. For the revised site, record the previous report and advance only the site started_at after verifying both designs on production. Keep assignments, signup links and prior window exposures intact. Never reuse the pilot cutover. The default Growth view filters first assignments separately for each experiment. The board window includes returning browsers seen in the current window. Verify both views and check for stable assignment, missing dimensions, imbalanced traffic and missing signup links.

For revision 2, compare signup per newly assigned browser across the entire public journey. Treat landing, device and source as exploratory. Aim for at least 3,300 browsers per arm and two full weeks before evaluating a three percentage point change at the previous 23% baseline. Report incomplete follow-up separately. Allow 30 days for attributed signup and another seven for activation before final cohort conclusions. Do not restart the dashboard.
