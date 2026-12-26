# On-demand iOS failure lab

This lab exercises the real development UI against a disposable in-memory account. The helper never sends mail, accesses a provider or calls a hosted backend. Use a dedicated simulator with the staging Expo development build installed. Keep the Mac’s regular fixture helper stopped during the run. Port 55473 is shared. Never use a paired phone for this lab.

## Start

From the repository root with Node 24 and npm dependencies installed, run `bash apps/mobile/device-tests/failures/start.sh`. If dependencies live in a separate checkout set `DEPS_ROOT` to its absolute path. Copy the printed LAB path. This snapshots **HEAD** into a private temporary folder. To test uncommitted app edits, copy them into the snapshot before the first bundle and restart Metro if already bundled. Only the snapshot’s loopback fixture client permits PATCH /settings, the same endpoint used by the hosted recovery client. No release code is changed by the harness.

In a second terminal, set LAB and UDID and use the following commands.

```sh
export LAB=/tmp/mcp-faults.REPLACE UDID=REPLACE
xcrun simctl openurl "$UDID" 'com.mcpemails.staging://?__expo_url=http%3A%2F%2F127.0.0.1%3A8197&__expo_disable_fab=1&__expo_disable_auto_launch=1&__expo_disable_onboarding=1'
# Accept Open if prompted. Verify mobile@fixture.invalid at Attention.
bash apps/mobile/device-tests/failures/replay.sh
cat "$LAB/server.log"
```

The AXe script replays the nested stale request and autosave paths. Set AXE if the binary is elsewhere. Inspect the screenshots and log for a single applied change per preference, a failed write with no application, and no approval decision. For manual fault injection, write one mode at a time using `echo fail >"$LAB/mode"`. Wait until the mode appears in server.log. Reads normally poll every 1.5s, then back off on failure. To start over switch to online, wait for a poll, then reset. Each reset creates a new request and can show a foreground banner. Finish with Ctrl-C in the first terminal, close the disposable simulator and retain only the evidence needed. No scheduled runs.

## Simulator walkthrough, 18 December 2026

iPhone SE (3rd generation), iOS 27.3, synthetic loopback. These steps ran through AXe and screenshots. The packaged shell wrappers were syntax checked separately. The lab subsequently corrected synthetic failure timestamps and cleared a stale diagnostic after retry.

| Goal | Replay and observed result |
| --- | --- |
| Recover a disconnected inbox | Attention → Delivery failed. Retry hidden. Reconnect mailbox → Reconnect mailbox. One applied reconnect, then Retry available. |
| Avoid sending twice | Retry → confirm in fail mode. A 503 shows an uncertainty warning and blocks controls during refresh. Set lost, retry once and confirm. The helper applies once before returning 503. Scheduled appears on refresh, no automatic duplicate PATCH. The uncertainty warning remains visible with the updated status. |
| Stop editing a send already in flight | Recent activity → Scheduled → Tomorrow reminder → Reschedule. Original time cannot be saved unchanged. Set sending during edit. Warning directs user to close picker. Closing reveals Sending without management actions. |
| Cancel deliberately | Reset, open Tomorrow reminder again. Cancel send → Go back leaves it scheduled. Repeat and confirm cancellation. One applied cancellation and a Cancelled detail view. |
| Handle a draft changed elsewhere | Open Delivery failed, set reset, tap the incoming banner, Edit, then set stale. A changed-request message replaces the editor. Back to Attention previously exposed unavailable history. Fixed and rerun to the Attention list. No write. |
| Conflict and peer decision | Open Inspect contract, set conflict and confirm Approve. One rejected PATCH, uncertainty warning, no success receipt. After refresh set online, tap Reject, change to peer while the confirmation is open, confirm. Stale screen, zero reject writes. |
| Save private preferences | Settings → Notifications → first inbox under New mail in your browser. Toggle Show message details and Quiet hours, immediately Back then reopen. Both saved, with 22:00–07:00 to start with. Set fail, toggle details, see the switch go back and a card that says Couldn’t save the change. Set offline for paused state, then online for recovery. |
| Background during save | In slow mode toggle details, press Home while Saving, reopen staging. After the delayed write settles check the final switch against server state. The applied value persisted. This run did not establish that every interrupted save presents an alert. |

## Additional injections

The following server responses were checked against the app’s schema. They still need separate end-to-end runs.

- Set expire inside a draft. The old synthetic grant receives 401. Verify the old screen cannot authorize a decision. This does not test hosted token rotation.
- Set invalid during review or offline before launch. Verify retry, no stale actions, then recover with online. Offline represents HTTP 503, not airplane mode.
- Set readonly with a draft open and verify editing and decisions are disabled. Set empty to inspect the no-mailboxes state. Reset to restore data.
- Repeat with dark appearance and the largest accessibility sizes, check scroll reachability and inspect the app switcher for exposed message details.

Hosted onboarding, actual mailbox authorization, provider delivery, native APNs and biometric decisions require separate device tests.

## Follow-up simulator replay on da1d71fd0 and the confirmation fixes

Use a staging development app on a dedicated 375 × 667 point iPhone SE. Run the modes below one at a time. Check server.log for unintended PATCH requests. These tests exercise the local 401 and automatic development sign-in path. They do not validate hosted token refresh. Build 32 predates the new confirmation UI.

| Goal | Steps and simulator observations |
| --- | --- |
| Lose write access while reviewing | Open Inspect contract, set readonly. Edit and decision controls disappeared immediately on refresh. Read-only access appeared. |
| Lose connectivity, then have no mailboxes | Set invalid in the read-only view, go back to Updates paused, change to empty and tap Try again. No connected inbox appeared. Reset restored the list with an arrival banner. |
| Stop stale decisions | On a writable draft, tap Approve and set invalid before confirming. Before the fix, inactive controls still looked enabled on stale data. After the fix the prompt closed, controls dimmed and tapping Approve had no effect. Set online and wait through backoff. The review became actionable again. |
| Expire while confirming | Open Inspect contract → Approve. Set expire. Before the fix the old native confirmation with the subject and address persisted over the new Attention screen. No decision was written. After the fix the prompt disappeared. Switch to online and repeat with Recent activity → Scheduled → Tomorrow reminder → Cancel send → expire. Again no prompt or write remained. |
| Dismiss or leave the app | Tap Reject, verify the confirmation title, tap cancel-decision and open Approve instead. Launch Settings with `xcrun simctl launch "$UDID" com.apple.Preferences`, wait, then return with `xcrun simctl launch "$UDID" com.mcpemails.staging`. The review returned without the old prompt. The system app switcher snapshot and spoken VoiceOver output still need separate inspection. |
| Read with maximum Dynamic Type | Select dark mode and accessibility-extra-extra-extra-large with simctl ui. Relaunch. Open Inspect contract, verify the timestamp wraps across readable lines, scroll to Approve and Reject. The previous header squeezed the date into a narrow vertical strip. The updated stacked header and both actions were visible. Restore light and large on the test simulator. |

The confirmation controls expose confirm-decision and cancel-decision in the accessibility tree. Use the new identifiers for current sources and the native alert buttons for build 32. Never confirm a live send to exercise a replay. From 0.3.0 only **Approve & always allow** still asks. Everything else is decided at the tap and offers Undo for five seconds, so tap Undo instead of cancel-decision ([how deciding works](../../../../docs/mobile/attention.md#deciding)). Also from 0.3.0, nothing on screen says that updates are paused, and old data dims no control: a tap is tried, and a card says when it didn’t work. The server still refuses an old version.
