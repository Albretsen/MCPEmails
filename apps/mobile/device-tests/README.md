# Physical iPhone smoke test

Use an unlocked, trusted test iPhone with Developer Mode, the **staging** app already installed (build 31 or newer), Xcode, Homebrew Ruby and CocoaPods, and a local development certificate and provisioning profile that cover the runner. Xcode installs a separate test runner. It does not install, upgrade or erase MCPEmails.

Use the owner’s approved iPhone UDID from `xcrun devicectl list devices`. Set `MOBILE_APPLE_TEAM` to the local development team ID. Set `IPHONE_UDID` and `EXPECTED_BUILD` locally. Confirm the device is idle and available for foreground testing. From `apps/mobile` run

```sh
./device-tests/run.sh "$IPHONE_UDID" build-for-testing
./device-tests/run.sh "$IPHONE_UDID" test "$EXPECTED_BUILD"
```

The first command checks compilation and signing only. The second checks lock state and installed version, activates only `com.mcpemails.staging` and chooses the path that matches the current screen.

- Attention → Settings → Inboxes, Ask me before sending and Notifications → the first inbox where they are listed → Back → Activity → Scheduled → Decisions → Failed → All → Back. Checks for the notification switches and absence of a separate save action. It never flips a switch, submits a decision or opens a message.
- Welcome → each sample → Back. Checks that the PDF and the two sample decision controls exist without pressing them.
- Provider sign-in → Use password → Forgot password? → Back. If starting on the password form, only checks for the link.

Record the build and final `UX_COMPLETE` route. Treat `UX_SKIP` as partial coverage. A missing route, lock, permission dialog or authentication challenge must be reported, never bypassed. On failure record the last `UX_CHECK`. No screenshots, credentials, raw logs or account data belong in a report. The runner discards its temporary Xcode project and results after each run. Use [manual replay](../../../docs/mobile/ux-replay.md) for write scenarios, real delivery checks and cases needing a controlled fixture.

## Full release run

Start with the [release matrix](../../../docs/mobile/ux-replay.md). Run all lanes on demand. A successful smoke test covers only the branch it printed.

### Physical push and persistence

This runner uses a signed staging build with managed staging, a single registered iPhone, one active dashboard mailbox, one active owner API key, an empty queue and a user authorized for synthetic test writes. Use an isolated owner-controlled account. Verify the phone is signed in to exactly that account. Record the current settings. In Settings → Notifications, enable approval requests if needed. Start with browser notifications enabled, rich previews and quiet hours off. Do not grant OS permissions automatically.

Use Node 24, Homebrew libpq and the private managed staging environment from the staging seed runbook. Set QA_USER_ID and QA_INBOX_ID to the verified UUIDs in the local shell. Never commit them. Run from apps/mobile with MOBILE_APPLE_TEAM, IPHONE_UDID and EXPECTED_BUILD set as above.

```sh
./device-tests/physical/run.sh "$IPHONE_UDID" "$EXPECTED_BUILD"
```

The default order is foreground, peer withdrawal, schedule, background, expanded and three cold launches. Append individual mode names after the build to replay a failure. Each case inserts one encrypted request with a random subject. Foreground waits for live arrival, rejects only the matching synthetic request, flips two web preferences, goes Back, checks persistence on reopen and cold launch, and restores them. The peer case withdraws the request while editing and checks the stale editor closes. The schedule case checks for Approve schedule on a future request, cancels at confirmation, then checks that no job was queued. The expanded case long-presses an alert while unlocked and chooses Review. Background and cold modes tap the generic system banner, verify the exact matching request and cancel the protected rejection without deciding. Keep other notification sources quiet. A pass requires all requested UX_COMPLETE markers and exit zero after backend checks. Timed-out or interrupted cases count as incomplete.

After any interruption, verify the queue and restore the original preference and device registration state manually. The cleanup trap deletes only the generated pending, undispatched revision. A rejection stays in history. If cleanup fails, keep the private scratch directory and run node with the absolute path to physical/event.mjs and argument cleanup from that directory with the same environment and psql on PATH. Never delete unrelated records.

### Return from Scheduled through a notification

Use the same private shell setup and preflight as the locked-phone case below. Leave the phone unlocked. For each pass use a new subject and keep the helper's working directory private. These checks supplement the automatic destination assertions with a visual check of the transition.

1. Open Recent activity → Scheduled, then go Home. Run `node "$helper" seed "$subject" background`. Tap the generic banner. Watch for a flash of Scheduled or a second slide into Details. Either is a regression. Expect the approval layout or the verified request immediately after the launch cover. A fast response may skip the placeholders.
2. If the preview arrives first, verify the subject and read-only state while the latest status is checked. Edit and decision controls should appear only after validation. Cancel a rejection, return to the previous screen and run `node "$helper" background` to verify and clean up.
3. Repeat with a fresh subject. Once the banner arrives, run `node "$helper" withdraw` before tapping the notification. Use Notification Center if the banner has receded. Expect an explanation that the approval changed or is no longer pending. Verify no draft or decision controls appear, choose Close and run `node "$helper" peer`. On interruption use `node "$helper" cleanup` if a pending file exists.
4. For an optional recording, start `xcrun devicectl device capture screenrecording --device "$IPHONE_UDID" --duration 20 --destination "$PWD/take.mp4"` in the private directory just before seeding. Keep raw footage private. Remove Home, personal alerts and unrelated content before sharing. For comparisons align the first full-screen app frames, retain the original speed and report request timings separately.

### Measure the preview handoff

From apps/mobile run `node device-tests/physical/measure-handoff.mjs take.mp4 3.25 4.90 780:850:60:335` with FFmpeg installed. The example coordinates and times match the build 34 portrait export at 900 × 1956. Adjust both for each recording.

1. Start at the first readable draft frame with disabled controls and end after the buttons enable, before any gesture. If the full response wins, repeat until you see a preview. Skip the skeleton frames.
2. Select a crop in recorded pixels as width:height:x:y that includes the subject, addresses and body. Exclude the spinner, Edit, footer and any moving selection. Allow vertical space around the text.
3. The script compares text positions to the last frame. A shift over one recorded pixel or any uncertain frame needs review. The build 34 example shifted 22 pixels. A settled section from 4.15 to 5.80 seconds shifted zero.
4. Inspect the recording as well. Details must stay fixed. The same action area should stay in place, visibly disabled until validation finishes. Check that a long email keeps its scroll position if you start reading early. The metric alone cannot detect a change to wording, horizontal movement or an enabled control.

### Locked phone with the owner present

Use a second operator and the managed staging preflight variables above. Keep the same phone registration. Do this between automated runs. Set `PATH="$(brew --prefix libpq)/bin:$PATH"` and export it. From apps/mobile open a private temporary directory so only this case can create its pending file.

```sh
helper="$PWD/device-tests/physical/event.mjs"
work=$(mktemp -d)
cd "$work"
node "$helper" preflight
subject="UX-$(uuidgen)"
```

1. Ask the owner to lock the phone and face away. Confirm `passcodeRequired: true` with `xcrun devicectl device info lockState --device "$IPHONE_UDID"`. Never request or enter a passcode.
2. Run `node "$helper" seed "$subject" background`. Have the owner check the locked alert before looking at the phone. It must show no subject, addresses or body. Muted notification previews can hide the generic text too.
3. Have the owner tap and unlock. Verify the exact generated subject against the local shell. If it differs, stop. Choose Reject, cancel the prompt, verify the draft remains and repeat. Have the owner complete device authentication on the second attempt. Expect Attention and a single rejected decision.
4. Run `node "$helper" foreground` to check rejection without dispatch. If interrupted, run `node "$helper" cleanup` instead. Leave the private directory and remove it only when empty. Restore the original push registration after all cases.
