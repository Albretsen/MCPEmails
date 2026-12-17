# Approval delivery on an open Attention screen

The acceptance check requires a request created from a computer to appear immediately on **both** iOS and Android while Attention stays open on the same signed-in account. No gesture, navigation or restart should be needed. The local exercise below tests the foreground delivery and decision UI with a fictional account. Live staging delivery remains unverified.

## Repeat the local exercise

Use Node 24 from `apps/mobile` with dependencies installed, the two development builds and Metro on 8087. In one terminal leave this running.

```sh
node scripts/preview-requests.ts start
```

In another terminal open **guest** preview in the **clear** scenario on both devices. Substitute the attached emulator serial where necessary.

```sh
./scripts/preview-attention-ios.sh clear
adb -s emulator-5554 reverse tcp:8087 tcp:8087
adb -s emulator-5554 reverse tcp:55472 tcp:55472
adb -s emulator-5554 shell am start -a android.intent.action.VIEW -d 'mcpemails-dev://preview/attention/clear'
node scripts/preview-requests.ts status
```

If Android opens the development server picker, connect to Metro at `http://127.0.0.1:8087` and repeat the intent. Wait until both `ios` and `android` appear in `connected` and both screens are clear. Leave them open. Trigger the request from the computer.

```sh
node scripts/preview-requests.ts send
node scripts/preview-requests.ts status
```

- Check for one new item and an in-app notification on each device. The reported milliseconds measure the round trip to each app's receipt callback, excluding screen rendering. Verify the visible result separately.
- Repeat `node scripts/preview-requests.ts send desktop-1` to replay that ID. There should still be only one item. Open the draft on one device and decide on the other. The first accepted decision wins and the other device should stop offering that item. Only the outcome travels between devices. Edited sample text stays on the originating device.
- Background one device, send another request and bring it back. The same preview catches up on pending items and decisions. A new preview starts after the initial snapshot so old requests do not appear as new. The separate walkthrough timer can add a sample automatically and must not be used as delivery evidence.
- Stop the server with Control-C. After eight unique IDs, exit preview on both devices, restart the server and re-enter clear. Remove the test reverse with `adb -s emulator-5554 reverse --remove tcp:55472`.
- Run `node --experimental-strip-types --test tests/transport.test.ts` for independent loopback coverage of fanout, duplicate delivery, concurrent decisions, disconnects, resume and invalid input.

Only development guest previews for clear and walkthrough subscribe. The listener binds to 127.0.0.1:55472. A private Unix socket restricts request creation to the local user. The WebSocket is an unauthenticated test channel for trusted local machines and emulators only. It accepts fixed IDs desktop-1 through desktop-8 for the single studio-demo fixture, receipts and predefined outcomes. It never accesses session credentials, real requests, email delivery or push services. The in-app banner does not test APNs, FCM or lock-screen actions.

## Historical assessment before the hosted mobile API

On 2026-12-15 a read-only staging check found that `send_approvals` was absent from the `supabase_realtime` publication. Its only triggers were `audit_decision` and `bump_revision`. There were zero policies on `realtime.messages`. The email and Slack dispatch job at `/api/internal/approval-requests/dispatch` does not provide a mobile approval stream.

In `supabase/functions/mcp-server/index.ts`, `sendWillBeHeld` and `queueSendApproval` gate and insert encrypted pending requests. An ordinary reviewer send can skip the hold. The cookie-authenticated web queue at `apps/web/app/api/approvals/route.ts` and permissions in `apps/web/src/lib/approvals/access.ts` apply current workspace membership, deadlines, mailbox visibility, decision rights and redaction. Personal mailboxes are owner-only. A company reviewer with decision rights may still lack permission to read the draft. Streaming raw rows would lose these distinctions.

For live delivery, use an authenticated, reviewer-scoped signal after commit, then re-read the authorized queue through a mobile-compatible server API. Subscribe before reconciling the initial snapshot, deduplicate revisions, reconcile on reconnect, resume and expiry, and clear inaccessible items on membership or session changes. Recheck authority and revision atomically on each idempotent decision. Device verification alone cannot grant server permissions.

For acceptance, isolate staging outbound delivery and request notices first. Use an approved test workspace and a held assistant request from a computer. Keep both authenticated apps foregrounded on the same account. Record sanitized request correlation, commit and visible arrival times on each device. Check another account receives nothing, then test concurrent decisions, revoked access and reconnect. Verify push delivery and device authentication separately on physical hardware.

## Local run on 2026-12-15

One desktop command using the fictional test account reached an already-open iPhone 17 simulator and Pixel 9 emulator. The fixture recorded acknowledgement round trips of 3 ms and 38 ms respectively. Both displayed the same pending item without interaction. Canceling the iOS passcode prompt kept it pending. A simulated approval on Android removed the iPhone prompt and moved the request into Recent activity. These timings exclude screen rendering and do not measure staging delivery.

The 47 mobile tests and typecheck passed. Both updated Maestro flows parsed successfully. The native walkthroughs used simulator controls separately. Full execution of the revised Maestro flows is still outstanding.

## Hosted staging on 2026-12-16

[Checkpoint 5.5 verification](settings.md#verification-on-2026-12-16) covers authenticated foreground events and the cross-platform live account test. The computer created a synthetic row in the isolated staging workspace. Assistant dispatch and background push still require separate tests.
