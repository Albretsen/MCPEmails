# Checkpoint 7 · Activity and delivery tracking

Attention keeps what waits and what is wrong. Activity is its own [tab](attention.md#tabs) and tells what happened to each email. Older snapshots without activity still load. Select Scheduled for upcoming sends in the order they go out, Decisions for emails somebody was asked about, or Problems for sends that failed or could not be confirmed. The device displays dates in its local time zone, grouped by day: Today, Yesterday, the weekday within a week, then the date.

## One row for each email

The server sends an approval and its send as separate entries, and a new entry for every request that is put up again. `stories` in `src/activity/timeline.ts` joins them on the phone, so it also works for older entries:

- A send belongs to the request in its `approvalId`, and an expired request to the one in its `renewedAs`, in the same inbox. An entry whose partner isn't in the list stays alone.
- The row says where the email is now (`statusOf`): Sent, Scheduled for tomorrow, 09:00, Sending…, Not sent, Not confirmed as sent, Rejected, Expired, Cancelled, or Approved when no send is known. With several sends the last one decides. A failure is never hidden behind “Approved”.
- An expired request that was put up again says “Requested again” until the new one has a result. Its page leads to the request in Attention while it waits.
- The page tells the whole story in order (`stepsOf`): who asked, who decided, when it was scheduled and how it ended. The queue gives every send a time, so a time is only told when somebody chose it.
- The filters look at the joined rows.

## What can be done, and Undo

`useManage` offers what `offers` in `src/settings/recovery.ts` allows: Request approval again, Try again, Change time and Cancel send, on the page and on the row. Nothing asks first. The email looks at once as it will (`src/activity/changes.ts`), and the card at the bottom takes it back. The server can't put a cancelled send back in the queue, so it is told when the time to undo has passed (`src/ui/undo.ts`), or at once when the send is due within a minute. Requesting approval again sends nothing and goes out at once.

A [row](attention.md) is swiped right for what the app suggests (“Ask again” or “Try again”) and left to cancel a send, and holding it shows everything. It stays in the list and says what is true now, unless the chosen filter no longer has it (`leaves`): a cancelled send leaves Scheduled, and Undo brings it back in.

`deliver` tells the server, from whatever page the person is on by then. The command names the version they saw, so trying again never does it twice, and a newer version is left alone. When it didn't go through, or nobody answered for about 20 seconds, the email looks as it did and a card says so. With Verify each decision on, the phone checks who it is before a send is cancelled, moved or tried again, as before.

## Data contract

The authenticated `GET /api/mobile/settings` snapshot includes visible decisions and delivery records. An approval and its delivery may have the same identifier. Their kind, mailbox, creation time and ID together identify one record. The native navigation stack stores this key and resolves it against current data each render, and any entry of an email opens its page. Approval records and actual sends stay separate in the contract, so an approved draft never implies delivery. This is recent history, bounded to 50 decisions (as many as one batch decides), 40 requests that just expired, 40 terminal deliveries and 100 active or failed sends per response, plus the send of every approval among them. It is unsuitable as a compliance archive.

The server filters visible mailboxes and excludes hidden and redacted decision content. Fields depend on the retained payload and actor profile. Unavailable information is omitted. `files` has the names and sizes of an email's files and says which of them [can still be opened](files.md#the-server). The server stream sends invalidations, then the client requests a fresh authorized snapshot. Foreground resume and pull to refresh reconcile missed events. A changed or unavailable version cannot authorize a write.

`PATCH /api/mobile/settings` accepts cancel, reschedule and retry commands. Each checks mailbox, send identity, creation time, version, state and eligibility. Rescheduling accepts a UTC timestamp one minute to 365 days ahead. A failure with uncertain provider handoff is never retried from the app. Mailbox recovery for normal accounts opens the staging inbox dashboard for the provider's authentication flow. A fixture-only reconnect changes only an isolated mailbox. See [operations](operations.md) before enabling production.

## From approved to sent

An approval and its send are written in one transaction. From the answer to the approval on, there is an entry with `kind: 'send'` whose `approvalId` is the request's id. That goes for a new email, a reply, a forward, a saved draft and a scheduled send alike. The same entry moves from `scheduled` through `sending` to `sent`, or to `failed` with its `reason`, and the event stream says `changed` within about a second of each step.

- **`scheduled` with a `sendAt` that is not ahead** means it is on its way. The approval wakes the dispatcher itself.
- **`scheduled` with a `sendAt` ahead** is a scheduled send, or one that a daily limit or a pause holds back. `sendAt` is then when it is tried next.
- **Several at once.** `PATCH /api/mobile/settings/approvals` answers with the whole snapshot and `results`, one `{ id, outcome }` per request in the order sent. A refused one never stops the others. After a full batch each approved request still has its send in the answer.
- **One that is no longer in the answer** can be read with `POST /api/mobile/settings/status` and the request's id, mailbox, creation time and `kind: 'approval'`.

## Sends that could not be confirmed

A send that may have gone out has status `failed` and `outcomeUnknown: true`, because builds 11 and 14 refuse a status they do not know. The app shows it in amber as “Not confirmed as sent”, never as “Not sent”, and offers no retry. That is the same for direct, approved and scheduled sends. `reason` is an English line. `reasonOf` in `src/activity/timeline.ts` shows the known ones in the app's language and leaves others as they are, so a changed line in `apps/web/src/lib/mobile/activity.ts` must change there too (a test compares them). Released builds show a new line as it is, in English.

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

An expired request can be put back up for approval from its Activity details, or on its own page when it [runs out there](attention.md#when-a-request-runs-out). `PATCH /api/mobile/settings` with `action: 'renew'` and the request's id, mailbox, creation time and revision creates a new pending request with the same encrypted message and a full approval window. Nothing is sent. Someone then reviews and approves it in Attention.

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
3. Change the time of the workshop reminder. Keep a second device on its details to check the update without navigating. Cancel the reminder, undo it, cancel it again and check its final state on the second device after the card is gone.
4. Trigger a future approval, approve it and check that Activity shows one row for it, with the request, the decision and the send on its page. Clear Attention and check that history stays accessible. A full reset replaces test state.
5. Repeat after changing the send on a second device while the first one shows the picker or Undo. A stale command must leave the newer version unchanged, and a card says that it didn't go through.

An approved or retried sample is a simulated schedule that nothing dispatches, so it says “Sending…” once its time has come.

A development build shows every state without an account: open the [local route](attention.md) `preview/attention/held-activity`.

On a paired operator Mac run these checks in `apps/mobile` with Node 24. The first command only reads the hosted snapshot. The second changes the isolated examples in step 1. Recreate those examples first and again after the check if needed.

```sh
node --experimental-strip-types scripts/check-activity.ts
node --experimental-strip-types scripts/check-activity.ts --exercise-fixture
```

The second check confirms reconnection, rescheduling, stale cancellation rejection, cancellation and retry. The checks use a separate fixture session and log out that session only. Test real mailbox OAuth and real dispatch separately with an authorized recipient before release.

For a non-mutating iOS navigation check, start on Attention with a scheduled workshop reminder and run `maestro --device "$SIMULATOR_UDID" test .maestro/ios-activity.yaml` from the mobile directory. The flow opens and closes the picker, cancels the send and takes that back with Undo.

## EU staging verification on 16 December 2026

The live revision `44adc9558` returned 12 activity entries on the isolated account. The iOS simulator passed the picker and cancellation dismissal flow. The Android emulator opened the scheduled filter and the same workshop reminder. With both detail screens left open, the hosted API exercise reconnected the synthetic mailbox, rescheduled the reminder, rejected a stale cancellation with HTTP 409, cancelled the current version, retried the failed example and cancelled that retry. Both screens updated to Cancelled without navigation. The panel then restored the schedule, failure and disconnect examples.

This verified the hosted API and mobile refresh. Real provider reconnection, mail delivery and production workers were outside the exercise.
