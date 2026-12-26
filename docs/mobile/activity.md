# Checkpoint 7 · Activity and delivery tracking

Attention keeps pending requests and problems at the top level. Activity is its own [tab](attention.md#tabs). Older snapshots without activity still load. Select Scheduled for upcoming sends in dispatch order, Decisions for approval outcomes or Problems for sends that failed or could not be confirmed. The device displays dates in its local time zone.

## Data contract

The authenticated `GET /api/mobile/settings` snapshot includes visible decisions and delivery records. An approval and its delivery may have the same identifier. Their kind, mailbox, creation time and ID together identify one record. The native navigation stack stores this key and resolves it against current data each render. Approval records and actual sends are separate so an approved draft never implies delivery. This is recent history, bounded to 50 decisions (as many as one batch decides), 40 requests that just expired, 40 terminal deliveries and 100 active or failed sends per response, plus the send of every approval among them. It is unsuitable as a compliance archive.

The server filters visible mailboxes and excludes hidden and redacted decision content. Fields depend on the retained payload and actor profile. Unavailable information is omitted. The server stream sends invalidations, then the client requests a fresh authorized snapshot. Foreground resume and pull to refresh reconcile missed events. A changed or unavailable version cannot authorize a write.

`PATCH /api/mobile/settings` accepts cancel, reschedule and retry commands. Each checks mailbox, send identity, creation time, version, state and eligibility. The app requires confirmation and uses device verification outside the synthetic account. Rescheduling accepts a UTC timestamp one minute to 365 days ahead. A failure with uncertain provider handoff is never retried from the app. Mailbox recovery for normal accounts opens the staging inbox dashboard for the provider's authentication flow. A fixture-only reconnect changes only an isolated mailbox. See [operations](operations.md) before enabling production.

## From approved to sent

An approval and its send are written in one transaction. From the answer to the approval on, there is an entry with `kind: 'send'` whose `approvalId` is the request's id. That goes for a new email, a reply, a forward, a saved draft and a scheduled send alike. The same entry moves from `scheduled` through `sending` to `sent`, or to `failed` with its `reason`, and the event stream says `changed` within about a second of each step.

- **`scheduled` with a `sendAt` that is not ahead** means it is on its way. The approval wakes the dispatcher itself.
- **`scheduled` with a `sendAt` ahead** is a scheduled send, or one that a daily limit or a pause holds back. `sendAt` is then when it is tried next.
- **Several at once.** `PATCH /api/mobile/settings/approvals` answers with the whole snapshot and `results`, one `{ id, outcome }` per request in the order sent. A refused one never stops the others. After a full batch each approved request still has its send in the answer.
- **One that is no longer in the answer** can be read with `POST /api/mobile/settings/status` and the request's id, mailbox, creation time and `kind: 'approval'`.

## Sends that could not be confirmed

A send that may have gone out has status `failed` and `outcomeUnknown: true`, because builds 11 and 14 refuse a status they do not know. The app shows it in amber as “Not confirmed as sent”, never as “Failed”, and offers no retry. That is the same for direct, approved and scheduled sends. `reason` is an English line. `reasonOf` in `src/activity/timeline.ts` shows the known ones in the app's language and leaves others as they are, so a changed line in `apps/web/src/lib/mobile/activity.ts` must change there too (a test compares them). Released builds show a new line as it is, in English.

## Emails sent from Drafts

A send from the phone's [Drafts](drafts.md) goes straight to the mailbox. When it has ended, client-api adds one row to `scheduled_sends`, so the same query finds it. No migration was needed.

- **After the send, never before.** The row is written after the response, as `sent` or `error`. It adds no time and no mailbox read to the send, and can't stop or repeat it. Up to three tries of 5 seconds.
- **One row for each attempt** that read the draft. A repeated tap that is answered from the ledger leaves none, nor does a refusal before the draft was read, or a held or changed draft.
- **Only its own attempt changes a row**, or proof that the email went out: the ledger settled its key as sent, or Outlook says the draft was sent. A later attempt never does. A send that takes longer than the phone waits is written as not confirmed and then corrected.
- **When the worker dies** before the row is written there is none. The ledger still says that the send is unconfirmed, and Drafts shows it.
- **Never dispatched or retried.** The dispatcher only takes `pending` rows. `error_detail` starts with `phone_draft`, the app offers no retry, reschedule or cancel for it, and `schedule_list` leaves it out. Trying again happens in Drafts.
- **What is kept.** Recipients, subject and attachment names, encrypted, for the usual 7 days. Never the text. The entry has `sentBy` instead of `actor`, which builds 11 and 14 ignore.
- **Attention.** It is left out there: the person saw the result in Drafts.

Deploy the web app before client-api.

## Alerts

`showAlert` in `src/ui/alert.ts` draws the app's own dialog. The system's alert stays above the app lock, where its buttons still work, so nothing may use it (`tests/alerts.test.ts`). A question is cancelled as soon as the app leaves the foreground or its screen closes. A message goes away when the app is left. Nothing is shown over the lock.

## Renewing an expired request

An expired request can be put back up for approval from its Activity details. `PATCH /api/mobile/settings` with `action: 'renew'` and the request's id, mailbox, creation time and revision creates a new pending request with the same encrypted message and a full approval window. Nothing is sent. Someone then reviews and approves it in Attention.

- **How long.** 7 days after the deadline. Retention then empties the message, and Activity stops offering it. A request renewed and expired again starts a new 7 days.
- **Entry fields.** `canRenew` is true when the phone may offer it. `renewedAs` is the id of the request that replaced it. Builds 11 and 14 ignore both.
- **Once.** The unique index on `send_approvals.reforward_of` allows one new request per expired one, shared with Forward again on the dashboard. A repeat while the new request waits succeeds without creating another.
- **Retries.** The assistant's `idempotency_key` moves to the new request in the same transaction, so repeating the call finds that request instead of queueing a second copy. A key purged (a day after the old deadline) or claimed again before the renewal is left alone, so a repeat then makes a new request. `send_status` follows the send to the new request and names both.
- **Always a person.** `no_approval_auto_decide` refuses a row with `reforward_of`.
- **Who.** Whoever may decide it now, in a connected mailbox. A frozen workspace, a used-up plan allowance, a deleted assistant key and a deleted automation stop it. Today's recipient rule decides whether an owner or admin has to approve.
- **Send time.** A time still ahead is kept. If it has passed, the phone must send a new `sendAt` under the same limits as rescheduling. A send without a time refuses one.
- **With the text somebody was typing.** Two calls. The answer to `renew` has the new request: `renewedAs` on the old entry is its id in `attention`. Then `edit` that one through `/settings/approval`, with the id, mailbox, creation time and revision of the new request and `keep: true` when it has `edit`. Attachments keep the names they had. A refusal of either call carries `reason`, and the typed text is still on the phone. A forward has no text to edit.
- **Saved drafts.** `/approval-original` compares the draft in the mailbox with the approved copy. A changed or removed draft is not renewed. If the mailbox does not answer, the request is renewed and the dispatcher compares again before sending.

The code is `apps/web/src/lib/approvals/renew.ts`. Deploy the migration `20261224140000`, then mcp-server, then the web app.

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
