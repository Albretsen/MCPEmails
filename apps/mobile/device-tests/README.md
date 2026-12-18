# Physical iPhone smoke test

Use an unlocked, trusted test iPhone with Developer Mode, the **staging** app already installed (build 31 or newer), Xcode, Homebrew Ruby and CocoaPods, and a local development certificate and provisioning profile that cover the runner. Xcode installs a separate test runner. It does not install, upgrade or erase MCPEmails.

Use the owner’s approved iPhone UDID from `xcrun devicectl list devices`. Set `MOBILE_APPLE_TEAM` to the local development team ID. Set `IPHONE_UDID` and `EXPECTED_BUILD` locally. Confirm the device is idle and available for foreground testing. From `apps/mobile` run

```sh
./device-tests/run.sh "$IPHONE_UDID" build-for-testing
./device-tests/run.sh "$IPHONE_UDID" test "$EXPECTED_BUILD"
```

The first command checks compilation and signing only. The second checks lock state and installed version, activates only `com.mcpemails.staging` and chooses the path that matches the current screen.

- Attention → Settings → Mailboxes, Approvals and Notifications → first visible mailbox in each → Back → Recent activity → Scheduled → Decisions → Failed → All → Back. Checks for web notification toggles and absence of a separate save action. It never flips a switch, submits a decision or opens a message.
- Welcome → each sample → Back. Checks that the PDF and the two sample decision controls exist without pressing them.
- Provider sign-in → Use password → Forgot password? → Back. If starting on the password form, only checks for the link.

Record the build and final `UX_COMPLETE` route. Treat `UX_SKIP` as partial coverage. A missing route, lock, permission dialog or authentication challenge must be reported, never bypassed. On failure record the last `UX_CHECK`. No screenshots, credentials, raw logs or account data belong in a report. The runner discards its temporary Xcode project and results after each run. Use [manual replay](../../../docs/mobile/ux-replay.md) for write scenarios, real delivery checks and cases needing a controlled fixture.
