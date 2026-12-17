# Checkpoint 7 · Activity and delivery tracking

Attention keeps pending requests and problems at the top level. Recent activity appears below those groups and on the all-clear screen once the server advertises activity. Older snapshots without activity still load. Select Scheduled for upcoming sends in dispatch order, Decisions for approval outcomes or Failed for delivery problems. The device displays dates in its local time zone.

## Data contract

The authenticated `GET /api/mobile/settings` snapshot includes visible decisions and delivery records. An approval and its delivery may have the same identifier. Their kind, mailbox, creation time and ID together identify one record. The native navigation stack stores this key and resolves it against current data each render. Approval records and actual sends are separate so an approved draft never implies delivery. This is recent history, bounded to 40 decisions, 40 terminal deliveries and 100 active or failed sends per response. It is unsuitable as a compliance archive.

The server filters visible mailboxes and excludes hidden and redacted decision content. Fields depend on the retained payload and actor profile. Unavailable information is omitted. The server stream sends invalidations, then the client requests a fresh authorized snapshot. Foreground resume and pull to refresh reconcile missed events. A changed or unavailable version cannot authorize a write.

`PATCH /api/mobile/settings` accepts cancel, reschedule and retry commands. Each checks mailbox, send identity, creation time, version, state and eligibility. The app requires confirmation and uses device verification outside the synthetic account. Rescheduling accepts a UTC timestamp one minute to 365 days ahead. A failure with uncertain provider handoff is never retried from the app. Mailbox recovery for normal accounts opens the staging inbox dashboard for the provider's authentication flow. A fixture-only reconnect changes only an isolated mailbox. See [operations](operations.md) before enabling production.

## Reproducible staging exercise

Use the [Growth test account](https://staging.mcpemails.com/admin/growth/test-account). All paired devices see the same test account. Simulations never send email.

1. Add the history examples, a scheduled send and a failed send, then disconnect Archive. Leave Attention open to see both problems arrive.
2. Open the failed send and reconnect Archive. Verify retry appears. Retry and check Scheduled. On staging, retry moves the sample to a simulated schedule.
3. Change the workshop reminder using the native date and time picker. Keep a second device on its details to check the update without navigating. Cancel the reminder and check its final state.
4. Trigger a future approval, approve it and check the separate decision and scheduled delivery. Clear Attention and check that history stays accessible. A full reset replaces test state.
5. Repeat after changing the request on a second device while the first picker or confirmation is open. A stale command must leave the newer version unchanged.

On a paired operator Mac run these checks in `apps/mobile` with Node 24. The first command only reads the hosted snapshot. The second changes the isolated examples in step 1. Recreate those examples first and again after the check if needed.

```sh
node --experimental-strip-types scripts/check-activity.ts
node --experimental-strip-types scripts/check-activity.ts --exercise-fixture
```

The second check confirms reconnection, rescheduling, stale cancellation rejection, cancellation and retry. The checks use a separate fixture session and log out that session only. Test real mailbox OAuth and real dispatch separately with an authorized recipient before release.

For a non-mutating iOS navigation check, start on Attention with a scheduled workshop reminder and run `maestro --device "$SIMULATOR_UDID" test .maestro/ios-activity.yaml` from the mobile directory. The flow opens the picker and dismisses the cancellation confirmation.

## EU staging verification on 16 December 2026

The live revision `44adc9558` returned 12 activity entries on the isolated account. The iOS simulator passed the picker and cancellation dismissal flow. The Android emulator opened the scheduled filter and the same workshop reminder. With both detail screens left open, the hosted API exercise reconnected the synthetic mailbox, rescheduled the reminder, rejected a stale cancellation with HTTP 409, cancelled the current version, retried the failed example and cancelled that retry. Both screens updated to Cancelled without navigation. The panel then restored the schedule, failure and disconnect examples.

This verified the hosted API and mobile refresh. Real provider reconnection, mail delivery and production workers were outside the exercise.
