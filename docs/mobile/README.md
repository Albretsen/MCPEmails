# Mobile delivery

Working on the next version while another is in review: [Two app versions at once](releases.md).

[Manual UX replay guide](ux-replay.md) covers core flows and support-driven scenarios. [Files of an email](files.md) covers how they open and the routes. [What the phone keeps](storage.md) covers what is stored, how it is protected and when it goes, and saving without a connection.

Start with [the product vision](../VISION-mobile.md) and [owner decisions](owner-tasks.md). Default to iPhone. Also verify Android at each checkpoint. This app lets people control what their existing assistant sends. Keep inbox browsing, AI chat, model calls and web client UI out of scope.

For the full launch checklist see [App Store and Google Play readiness](store-release.md). For environment configuration, deployment gates, incident response and rollback see [Mobile operations and production rollout](operations.md).

## Roadmap

1. **Authentication and Air** approved for progression on 2026-12-15. Track remaining authentication verification separately.
2. **[Home and interaction](attention.md)** approved on 2026-12-15. The preview uses fictional data.
3. **Complete approval flow** interaction design approved on 2026-12-15. Verify authenticated live arrivals, uploads, OS notification actions, delivery and physical device behavior separately.
4. **Onboarding and first run** is ready for further feedback. Keep sample choices separate from live configuration.
5. **[Settings and staging integration](settings.md)** includes automatic simulator sign-in and persistent staging approval actions. Keep the isolated test account separate from ordinary authentication. Publishing requires separate authorization.
   - **[Checkpoint 5.5](settings.md)** moves paired development devices to the hosted staging API for settings, review, attachments and foreground updates.
6. **[Native approval notifications](notifications.md)** covers live in-app banners, device opt-in and authenticated Review. EU staging APNs and FCM delivery passed on virtual devices. Eligible expanded iPhone alerts support protected direct decisions. Android retains in-app confirmation. The owner reported successful real-device testing. Verify each release build on physical hardware.
7. **[Activity and delivery tracking](activity.md)** adds recent decisions and send outcomes, scheduled changes, failure recovery and live mailbox health.
8. **[Real account readiness](readiness.md)** integrates setup, account switching and real workspace settings. Provider and new-user verification remain open.

## Checkpoint 3 · Approval walkthrough

On the prepared Mac, run `apps/mobile/scripts/preview-attention-ios.sh walkthrough`. To replay it in the guest preview, select **Preview → Approval walkthrough**. Expand the sample banner and choose **Review**. In the editor, change the sending address, recipients, text, sample files or scheduled time, then save and review the changes. Approve or reject it, and take that back with **Undo** ([how deciding works](attention.md#deciding)). From the sample banner the preview first asks who you are, as the app does for a notification: **Simulate verification** decides only the fictional item, and canceling the device's own check leaves the request waiting.

See [computer-triggered samples](realtime.md) and the [native notification plan](notifications.md).

Use the native development builds on iOS and Android with fictional data. Review one immediate request and one scheduled request. Exercise the expanded preview, device verification, approval and rejection, then open a separate request to check conversation history and attachments. Change the draft, check the final version, decide and confirm the result in Recent activity. Verify that the last decision returns to all-clear. Keep real addresses and account details out of all captures.

Record in-app previews separately from OS notifications, simulated authentication separately from device verification, and local test arrivals separately from authenticated staging. A successful local decision must never send a message. Test canceled verification, stale requests, duplicate decisions and reconnects before treating a decision path as usable.

### Review revisions

Rebuild both development clients before testing. The file preview module, the date and time picker, photos, the camera and the phone's list of contacts require native code. A client from before them leaves out what it can't do. [Editing a request](attention.md#editing-a-request) describes the form.

- Add several photos from the library and several files, preview each in Edit and Review, remove one and verify the saved attachment list. On a phone, take one with the camera too. The sample keeps copies on the device and discards them when leaving review. Actual mail attachment uploads remain separate from this exercise.
- Paste several email addresses into To, Cc or Bcc. Check suggestion selection, and changing and removing an address. Guests use fictional contacts. In a signed-in edit the button in the field opens the phone's own list, without asking for access. Do not share contacts on the owner's behalf.
- Under **Send**, select **Now**, one of the quick choices and **Choose a date and time**. Verify a future time on the native calendar and clock, then check it in Review and Recent activity. An elapsed time should prevent confirmation.
- What was just done is said [at the bottom](attention.md#the-card), with Undo. Swipe one away, let one leave by itself, and open the request from a failure. Check Reduce Motion. News, such as a new request, drops in from the top.

## Checkpoint 3 · Real-time Attention

Leave Attention open on iOS and Android with the same staging account and workspace as the computer. Use a test assistant on the computer with approval required and outbound delivery disabled to create a pending request. Both lists must show it immediately, exactly once, without a refresh, navigation, a notification tap or relaunch. Test starting from all-clear and from an existing list. Record the request creation time and first visible time per platform. Check that other accounts cannot see the request and that reconnecting catches missed changes without duplicates.

Use an isolated test account and fictional content. Do not deliver an email. Report live staging results per platform separately from simulated events and physical push delivery. The local Checkpoint 2 preview cannot establish live delivery.

## Checkpoint 4 · Onboarding and first run

Welcome offers **Try an example**, **Create account** and direct sign-in. The example picker offers a morning summary, an invoice with a tappable PDF, a list of outstanding replies and a reply to Maya. Each shows the request and result in the external assistant, then identifies the phone’s role. The reply opens as a request to practice on, with both answers. The result’s Back action leaves the completed decision behind.

An existing account can reach Attention without taking the tour. The entry button only selects a form. Opening browser signup never reserves a future setup flow. Email signup returns to password entry with a way back after cancellation. The optional guide remains available in Settings if account age cannot be established.

Run `apps/mobile/scripts/preview-attention-ios.sh welcome` to inspect the welcome screen without replacing an existing session. In [test mode](native.md#one-tap-test-sign-in), provider taps open fictional setup or Attention. Switch to real staging before testing authentication. The developer Attention scenarios remain available separately for regression tests. No scenario or pending sample should cross into authenticated navigation.

New accounts get an optional guide to connecting a real mailbox, setting up an assistant and reviewing phone approval availability. Signing in with Google does not authorize Gmail. Tapping a provider starts the staging browser handoff. Skipping an individual step moves forward. Leaving the guide early keeps progress accessible through Settings. Use the assistant’s platform label before choosing a guide. The system share sheet can transfer public setup instructions to a computer. A user can then ask the assistant which inboxes it sees before relying on the connection. Only server-confirmed activity can establish whether an inbox is connected or the account is all clear. Never substitute sample records for a missing or failed response.

The last step has one main button and three rows: whether the inboxes ask first, whether an assistant is connected, and notifications on this phone. The button offers a practice request, or a question to ask when an assistant already works. Somebody who finished the guide finds the same things under [Set up approvals](settings.md#set-up-approvals-030) in Settings.

Practice is the same page before and after sign-in (`PracticeReview.tsx`), made of the parts of a real request: `DraftHeading`, `DraftCard` and `ReviewControls`. Change those and practice follows. One quiet line says that no email will be sent. Both answers lead on, with the card a real decision gets and Undo, which opens the request again. `practice.ts` holds the draft and the card. The card’s `commit` does nothing, so practice sends no request, never enters the store and never counts towards the rating prompt.

The [staging handoff](setup-backend.md) opens external setup only on request. A browser may have a different identity or workspace. Check both before connecting anything. Opening a link does not prove authorization succeeded.

## Integration

Work in codex/mobile-auth based on 54c95934d. The original checkout has unrelated edits. Preserve the local vision. Keep one writer for npm and native config, one for App.tsx and src/ui, one for src/auth. Integrate through a typed session interface. Use a single local Metro on 8087 with separate simulator and emulator owners. Run dependency checks, type checks, session tests and an independent review before handoff.

Use the Air foundation, auth and night styles in apps/web/styles/air and existing artwork as references for native typography, spacing, surfaces, contrast and actions. Check light and dark appearances, compact iPhone, accessibility tree, keyboard, errors, cold return, background privacy and sign-out. Inspect real captures. Keep logs, recordings and screenshots outside this public repository.

Route requests to the single Codex chat “MCPEmails Mobile — Owner Tasks” when the first action is needed. Give the decision, reason, impact, recommendation, steps and next action. Recheck the register and direct owner replies on resume. Never infer approval from silence or an automated reply.

## 2026-12-15 checkpoint 1 review build

[Reopen and verify](native.md) · [Authentication and backend findings](backend.md)

MOB-01 approved for progression. MOB-02 approved for progression. Keep the demo separate from real account and mailbox data. The iPhone simulator now targets staging. Choose a provider and use an authorized staging identity. Local GoTrue with disposable example.com accounts is an explicit fixture option only.

iPhone 17 and Pixel 9 native development builds ran in light and dark. Checked compact iPhone SE, iPhone simulated Face ID enrollment, lock and unlock, Android offline retry and Android 16 Recents masking. The owner review chat holds the native captures and short recording. No physical biometric, older Android privacy, hosted provider or production verification. Validate OS credential fallback, accessibility with real screen readers and app-switcher protection on hardware before release.

Expo dependency validation, TypeScript, twelve controller tests and isolated GoTrue integration passed. Independent review found and rechecked two fixes for a pending session refresh racing sign-out or background locking. Recheck the owner register before continuing.

Maestro passed creation, cold restoration and sign-out on both platforms. Use Maestro MCP for the iOS flow or release its driver port 7001 before running the CLI. The iPhone 17 simulator has simulated Face ID enrollment enabled. If iOS asks to save the disposable password choose Not Now.

### iOS staging revision

Default to opening the actual iPhone simulator for owner trials. Use the [preview launcher](native.md). Google reached the system authentication screen and cancellation returned to the app. A separate disposable staging session passed native server validation and was revoked. Owner Google sign-in and callback remain to be verified. Production public configuration is dormant. The Android evidence above is from the earlier local build, before the Google dependencies.

### Sign-in motion and sound

Owner feedback on 2026-12-15 requested less visual weight at the top and a rare, expressive sign-in celebration. Make the primary action easy to find in the lower half and keep the Air sky continuous across the transition. Motion is part of the native design. Status and actions must be available without waiting for animation, sound loading or haptics. Respect Reduce Motion, silent mode and other playing audio. Keep routine returns quiet.

Only a fresh, authenticated entry may play the plane flight and checkmark. Never replay on a cold restore, token renewal or Face ID unlock. Check immediate sign-out, interruption, background return and Google callback activation when changing this path. Keep one synchronized audio asset, with no microphone or background playback capability. After native audio changes rebuild the development client before using Metro.

The revised preview separates two feathered Air cloud banks and fades the sky to the native page color. Keep the opaque bottom gradient outside the animated opacity layer to avoid showing a rectangular edge. Inspect brightened mid-flight frames on both backgrounds. Test recordings use a local signup and the app soundtrack aligned to simulator video. The iPhone audio player was separately verified. Device mute and accessibility settings need hardware checks.

### Continuous Air scene

The iPhone sign-in scene spans the entire screen, from the plane to the lower horizon. On a phone on its side the plane has the left of the screen and the form the right. `SkyPage.tsx` draws every page with this sky. Follow the Air homepage's breeze timing. Breeze.ts owns a shared Reanimated clock above navigation. Keep the wake attached through takeoff, vary the two cloud banks independently, and keep the center calm. In night mode, Stars.tsx uses the same clock for gentle, staggered shimmer. Keep the lower clouds and sky fade continuous across appearances. The reference is apps/web/app/lab/air/Sky.tsx, dispatched by air-final/AirHome.tsx. Rebuild the development client for Reanimated and Worklets.

Check both appearances, a motion cycle before sign-in, Google cancellation, a fresh sign-in from a nonzero phase, restore, and interruption. Avoid swapping source images during Fast Refresh while switching system appearance. One debug image-loading assertion occurred during this combination on iOS 27.3. Investigate if it recurs without a code reload.

### Provider buttons and corners

Keep logo-only Apple, Google and GitHub actions side by side on the iPhone welcome screen with explicit accessibility labels and password access below. Use the native continuous corner curve for app rounded rectangles. Follow the [Apple HIG](https://developer.apple.com/design/human-interface-guidelines/sign-in-with-apple/), [Google branding guidance](https://developers.google.com/identity/branding-guidelines) and [GitHub logo rules](https://brand.github.com/foundations/logo). Recheck provider availability before any public build. Staging setup messages belong only in development.

The iPhone 17 preview uses com.mcpemails.staging and the shared Air wordmark as its welcome heading. The password route has its own native title and a separate artwork area. Tested light and dark and software keyboard clearance on the staging build. Apple reached the native account prompt. Google and GitHub reached provider pages. No personal account selection. Final compact and Android layouts, authenticated provider returns, Apple revocation and signed-device testing remain open. See backend.md for session and allowlist limits.
