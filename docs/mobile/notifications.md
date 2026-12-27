# Native approval notifications

On EU staging, [foreground delivery](realtime.md) works independently of OS opt-in. Expand an eligible iPhone notification to see the authorized draft and act directly. Review opens the app. Android retains in-app confirmation. See the [operations checklist](operations.md#expanded-approval-notifications-on-iphone) for signing, fallback behavior and release tests.

## Shared contract

- Register each installation with the signed-in reviewer and current workspace. Rotate tokens and unregister on sign-out or account change. Dispatch only to eligible reviewers after commit. Send a generic alert with opaque request and revision identifiers. Keep addresses, message text, attachments, secrets and approval links out of push payloads and logs. The one exception is the [sealed subject](#the-subject-in-a-notification-030), which only the phone can open.
- Offer **Approve & send** or **Approve schedule**, **Reject**, and **Review** only when the device can present the authorized revision. Expanded content should show who asks, sender, recipients, subject, the whole text, the number of files, the scheduled time and when the request expires, subject to preview settings and server redaction. What it can't show is never decided there. If protected data is unavailable or the draft is redacted, show a generic alert and open authenticated Review.
- Bind each action to the original account, request, revision and decision. The server must atomically recheck reviewer and sender permissions, pending state, expiry and revision, and deduplicate retries. Never silently approve a newer draft. Refresh or remove stale alerts and show the authoritative status. On cancellation, offline failure or missing credentials, leave the decision unconfirmed and require an explicit retry.

## iOS

1. [Ask permission](https://developer.apple.com/documentation/usernotifications/asking-permission-to-use-notifications) during opt-in. At launch [register categories and actions](https://developer.apple.com/documentation/usernotifications/declaring-your-actionable-notification-types) for immediate and scheduled approvals. Match APNs `aps.category` to the registered identifier. Use [`authenticationRequired`](https://developer.apple.com/documentation/usernotifications/unnotificationactionoptions/authenticationrequired) on both decisions. Give Review the foreground option and require authentication before exposing details. Route [notification responses](https://developer.apple.com/documentation/usernotifications/handling-notifications-and-notification-related-actions) through the same guarded decision handler, including cold launches.
2. Use a generic [hidden-preview placeholder](https://developer.apple.com/documentation/usernotifications/unnotificationcategory/hiddenpreviewsbodyplaceholder). Keep titles generic. For long-press detail, add a [notification content extension](https://developer.apple.com/documentation/usernotificationsui/customizing-the-appearance-of-notifications) matching the categories. A separate [service extension](https://developer.apple.com/documentation/usernotifications/modifying-content-in-newly-delivered-notifications) can prepare authorized content before delivery if needed. Timeout or inaccessible protected storage must leave the original generic, review-only alert intact.

## Android

1. Create an approvals channel and request [notification permission on Android 13+](https://developer.android.com/develop/ui/compose/notifications/notification-permission). Build the notification in native code from the FCM event. Use [expanded text](https://developer.android.com/develop/ui/compose/notifications/expanded), private visibility and a [generic public version](https://developer.android.com/reference/android/app/Notification.Builder#setPublicVersion(android.app.Notification)) without decision actions. Honor OS and channel visibility settings.
2. Give each [action](https://developer.android.com/develop/ui/compose/notifications/create-notification) a distinct immutable, explicit `PendingIntent` scoped to its request, revision and action. Direct Review to an activity. On API 31+ set [`setAuthenticationRequired(true)`](https://developer.android.com/reference/android/app/Notification.Action.Builder#setAuthenticationRequired(boolean)) on decisions. This requires an unlocked device, without forcing fresh authentication on an already unlocked phone. On older Android versions route through foreground authentication before deciding. Respect the app lock on every path.

## Physical release checks

Use sandbox APNs and test FCM builds with authorized fictional data and outbound sending disabled. On real iPhone and Android hardware, exercise foreground, background and cold launch, locked and unlocked, previews hidden and visible, permission denied, and biometric or passcode cancellation. Include Android below and above API 31 where supported. Verify expanded details, scheduled wording and each action. Repeat with an edited draft, revoked access, account switch, expired request, duplicate event, network loss and simultaneous decisions. Record sanitized timestamps and server outcomes. Require zero sensitive details on hidden previews and at most one accepted decision per revision.

## Checkpoint 6 · Staging implementation

### In the app

Open Attention on a signed-in device and use [Trigger approval](https://staging.mcpemails.com/admin/growth/test-account) from the operator account on a computer. The panel inserts a pending approval. The same authorized snapshot and revision checks drive every foreground alert, independent of phone notification permission. First load, resume, backfilled history, resets and edits are silent. A repeated trigger replaces the request with a new creation timestamp. Each new incarnation can alert once.

A card at the top (`foregroundBanner.tsx`) shows who asks and the subject, and the inbox when the person has more than one. A tap opens the request, with the same checks as from the list. A request that comes in while the card is there joins it: "3 new requests", and a tap opens Attention. The card follows the finger, leaves with a swipe up or to the side or with the close button, and otherwise after 6.5 seconds, later with a screen reader. That time stands still while it is touched.

In the list of requests itself, with its first row in sight, there is no card: the new request unfolds as a row, with the same tick and the same words for a screen reader. A card from another page or from further down leaves when that row comes in sight (`unseen` in `foreground.ts`).

It never lies over something a person is using. While a form, a question, the keyboard or a selection is open it waits, also when it was there already, and comes afterwards. A request that was opened as a sheet shows the card itself. It is never shown under the app lock, and leaving the app ends it. The list remains authoritative.

### Outside the app

The switch **Notify me on this phone** in Settings → Notifications controls registration for the current account and workspace. It moves at once, and goes back with one line that says why when that fails (`pushLook.ts`). When the phone's own settings block notifications it is off and a line leads there: a person who allows them finds the switch on when they come back. Browser new mail settings are independent. The device only requests permission during opt-in. Device registration uses the authenticated staging API. The server stores encrypted tokens bound to a session and installation. Token renewal, opt-out and sign-out use the same credentials. An unavailable provider never reports a successful setup.

Sign-out unregisters the phone and removes the device token locally. With a bearer, the app also requests removal from the server before revocation. Locked sign-out with no bearer performs local cleanup only, and so does a session that the server ended, as soon as the app hears of it: notifications already on the phone go, with the subjects in them, and the icon count too. On both platforms this is the same step (`sessionEnded` in `pushController.ts`). A device-only fingerprint of the last opted-in account and workspace lets the same reviewer register a fresh token on their next sign-in if OS permission still allows it. A different account or workspace needs its own opt-in. Explicit opt-out and denied OS permission clear that preference. Earlier builds that already erased registration on sign-out need a new opt-in.

On iOS, an approval received in the foreground uses the in-app banner only. The system banner is suppressed to avoid duplication. Check system delivery with the app in the background.

New pending rows enqueue jobs for registered devices inside the approval transaction. The worker can process only committed jobs. It rechecks the session, account, workspace, mailbox visibility, decision permissions, expiry and revision. See the staging backend's `scripts/mobile-fixture/README.md` for installation and provider configuration. The panel's simulated approvals never enqueue mail. A person who renews an expired request gets no push or email about the new one. The other reviewers do, and a reminder before it expires goes to everyone.

Build iOS with `MOBILE_APNS_ENV=development` and a provisioning profile with sandbox push enabled. Build Android with `MOBILE_GOOGLE_SERVICES_FILE` pointing to the staging Firebase client configuration and use a device with Play Services. Regenerate native configuration using Expo prebuild without cleaning hand-edited projects, then rebuild. Never put provider signing secrets in the app.

Both OS notifications use generic copy and an opaque review reference containing only userId, workspaceId, id, createdAt and revision as strings. iOS uses category `MCP_APPROVAL_REVIEW_V1` and Android uses a data-only message. An authenticated foreground read verifies the exact pending request before opening. When that version no longer waits, the tap [leads to what became of it](#handled-requests). No mail content goes to either provider in readable form. Review opens the current draft. Android actions open confirmation in the authenticated app. On iPhone, the extension offers authenticated decisions when it [shows all of the current draft](#holding-a-notification-on-iphone-030) and the mailbox permits details. Otherwise Review remains available. A signed-in user must have opted into phone alerts, have an unexpired access grant and have app lock disabled. The system must permit previews and the device must be unlocked to access shared data. The **Show email details** preference applies independently of web push subscriptions.

### Verification

On 2026-12-16 a live staging arrival showed an in-app banner with Attention open on iPhone 17 Simulator and the Android emulator. Repeating the trigger with the same ID showed another banner. On iOS tap opened the expected draft and long press opened its review sheet. On Android a tap while viewing Settings opened the expected draft with notification permission off. A rollback-only staging database test with a temporary device verified enqueue, exclusive claim, eligibility, cancellation and reset suppression. This did not contact a push provider.

The signed staging iPhone app and its profile both had the development push entitlement. The build installed, launched and confirmed its hosted staging session on the phone. On iOS Simulator, a simulated OS alert targeting a real staging request opened the matching review from the background and a cold launch. The new app icon appeared on the Home Screen and alert. EU staging revision 94ba4eb8c passed release checks. Its device endpoint rejected an incorrect workspace, reported the missing provider configuration and left no token stored. Triggering the panel's arrival operation after deployment showed the foreground banner with Attention open. Physical background delivery still requires provider credentials.


### EU staging delivery, 2026-12-16

Apple sandbox credentials are scoped to com.mcpemails.staging. The mcpemails-staging Firebase sender has only cloudmessaging.messages.create. Server credentials live outside the repository. Never export them into Expo or a client bundle. This Mac’s staging build uses the private Android client configuration and development APNs entitlement.

Before the content extension was added, a single panel arrival reached iPhone 17 Simulator through APNs and the Google APIs Android 36 emulator through FCM, both backgrounded. The Android Reject… action opened the revision-specific sheet. On iOS a separately injected simulator alert verified the expanded Approve… action. After both cancellations the hosted approval was still pending. The signed update launched on the physical iPhone with a verified hosted staging session. Check notification permission and verify background delivery separately on physical hardware.

### Direct iPhone decisions, 16 December 2026

With EU staging revision `44adc9558`, separate panel arrivals reached the backgrounded iPhone 17 simulator via sandbox APNs. Long press exposed the full synthetic draft, Approve, Reject and Review. Tapping Approve on one arrival and Reject on another dismissed the alert and kept iOS Settings in front. An independent hosted settings read after each action found the matching revision in Activity and no pending row. The test account cannot send mail.

The signed build with the embedded content extension installed on the physical iPhone and confirmed its hosted session. Lock-screen decisions on physical hardware still need a hands-on test. Keep Android on the authenticated confirmation flow.

A third live arrival with Show email details disabled showed only generic copy and Review. Review opened the matching draft in the app and left the request pending. Details were re-enabled on the first synthetic mailbox for hands-on testing.

## Reminders, icon count and notices (0.2.0)

Migration `20261223090000_mobile_reminders_and_notices.sql`, worker `apps/web/src/lib/mobile/notices.ts`. They need a build that states `capabilities` when it registers. Build 11 sends none and keeps getting approval alerts only. Deploy the server before that build: an older server refuses the extra field.

**Before a request expires.** One reminder per request and phone. A request held for 2 days or longer: 24 hours before. Shorter: 2 hours before, or a quarter of the time when that is less. Never in the first hour (or first half of a shorter window), and never for a window under 20 minutes. Quiet hours move it to when they end if 15 minutes remain, otherwise to 10 minutes before they start. Requests due within the same hour share one push. It opens the first to expire that this person can still decide. The existing `*-mobile-push-retry` cron plans it once a minute, and the existing signed wake delivers it.

**Icon count.** The requests this person can decide in the workspace the phone is registered for, the same rows Attention lets them select. Approval, reminder and connection pushes carry it on iPhone. A silent push corrects it when a request is decided elsewhere or expires. iOS may take minutes to deliver one, so a decision in a held notification sets the number from its own answer (`decide` in `NotificationService.swift`). The app sets it from each verified snapshot, and when it asks the server about a decision and gets the answer ([Outside the app](attention.md#deciding)). It clears it on sign-out and opt-out. Android has no way to set a number: it shows a dot, or on some launchers how many notifications are on the screen, which is one for each request.

**Notices.** `public.enqueue_mobile_notice('connection', user, workspace, inbox, dedupe)`, service role only. True means queued on at least one phone. The same dedupe value for the same person is refused for 180 days. The worker drops the notice if the mailbox no longer needs reconnecting. Quiet hours postpone it, but it is dropped 10 hours after it was queued. Right before delivery `connection_notice_clear()` (`20261223110000`) runs again: no notice when an alert email is on record or close, or when the person now belongs to the running `inbox_broken_alert` experiment. A tap opens Settings, that mailbox.

**Quiet hours.** Every phone push follows the quiet hours the person saved for that mailbox (`push_preferences`, one setting for browsers and phones), through `mobile_push_private.quiet_at()`. This works for every build, and hours saved before this change count too. They apply even when "Web notifications" is off. A new request in quiet hours makes no sound then or later: it waits in Attention and the iPhone icon count still updates. A reminder or notice moves as described above. When several mailboxes share a reminder, the quiet ones are left out and get their own later. Web push is unchanged.

Apply `20261223090000` before `20261223110000`. In the other order nothing breaks, but no notice is sent until both are in.

## The words of a notification

They are texts of the app (`src/i18n`), in all ten languages, so a notification says what the page behind it says.

- **iPhone.** The server names a text by an English sentence (`iosAlert` in `apps/web/src/lib/mobile/providers.ts`), and iOS looks it up in the app. Released versions know the same sentences, so they never change. What this app says for each is in `src/i18n/notices.ts`: "An approval is ready for review." is shown as "A request is waiting for your decision.". `scripts/ios-strings.cjs` writes all texts for the app, its extensions and the widget when the project is wired.
- **Android.** The server sends no words. After a change to a text run `node scripts/android-strings.cjs` in `apps/mobile` and commit what it writes, or a test fails.

## Show the subject, on the phone (0.3.0)

Settings → Notifications → **Show the subject** is for this phone alone and off until somebody turns it on. Then a notification says "Claude wants to send an email", the subject, who gets it and, for a scheduled email, when. What the server does and the format are under [The subject in a notification](#the-subject-in-a-notification-030).

**The key** (`previewChoice.ts`) is made on the phone when the switch is turned on and registered with this account only, for every workspace that sends notifications here. Native code finds it in `SharedState`: a Keychain group that the app shares with its extensions on iPhone, storage sealed by the Android Keystore on Android. It is deleted at once, before anything is waited for, when the switch or notifications are turned off, at sign-out, also when the server ended the session, and when another account opens the app. After sign-out a hash of the account is left, so the same person gets the choice back, with a new key. When the phone's settings block notifications the choice goes too.

- **An older server** answers 400 to a field it doesn't know. The app registers without the key, leaves the switch on and asks again an hour later.
- **An older app** doesn't have the switch. The iPhone app states `preview` and `widget` only when `MCPEmailsNotify.appex` is inside it.
- **Anything unexpected** leaves "A request is waiting for your decision." as it came: no key, another key, a preview for another request or version, a missing field, a line break, a control character or a mark that turns the text around. Nothing is logged.

**iPhone.** `notify-extension/NotifyService.swift` runs before iOS shows the alert. It changes the title and the text, and groups requests and inboxes apart. Category and `userInfo` stay, so holding the notification, Approve and Reject work as before. When the alert has a count it also puts that in the widget. The silent count push does the same in `ReviewNotificationSubscriber`, without a screen (`UIBackgroundModes` in `app.json` lets it through). iOS may start the app in the background for it: nobody is signed in again until the app comes to the front (`useAuth.ts`), because the phone can be locked and the app can be stopped halfway through.

**Android.** `SealedEmail.kt` has the same rules. The lock screen shows the generic text unless the person lets it show private notifications.

**Trying it.** The rules have tests that need no phone:

```sh
cd apps/mobile
swiftc -swift-version 5 -parse-as-library notify-extension/NotifyService.swift modules/air-preview/ios/SharedState.swift tests/NotifyServiceTests.swift -o /tmp/notify-tests
/tmp/notify-tests
```

`tests/push-sealed.test.ts` has a sealed subject with key, nonce, additional data and text written out, for every side to test against. On a simulator:

1. Turn on **Notify me on this phone** and **Show the subject** in a build for staging, close the app and make a request. Staging sends to simulators too, through Apple's sandbox, when the Mac has Apple silicon.
2. Without the server: start Metro with `EXPO_PUBLIC_PREVIEW_KEY=AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8`, so that a development build that signs in to staging uses the key of the script (a release ignores it). Turn **Show the subject** off and on, close the app, then run

```sh
node scripts/preview-push.mjs --subject 'Invoice for October' --to anna@example.com --others 2 --assistant Claude --badge 1 > /tmp/push.json
xcrun simctl push booted com.mcpemails.staging /tmp/push.json
```

`--review` takes the five fields of a real request, to open it from the notification. `--count 0` makes the silent push. A push from `simctl` may be shown without running the service, depending on the Xcode version. Then the generic text is right, and only the first way shows the subject.

## Handled requests

A notification disappears when its request was decided, changed or expired, or when its inbox works again. The app compares them with every verified snapshot and with the answer to a decision (`delivered.ts`, `keepNotifications`), so one that was decided here stays until the server has agreed. While the app is closed, a silent count of 0 clears the requests of the workspace that was open last. With a higher count nobody can say which one was handled, so they stay until the app is opened. Android has one notification for each request, in one stack.

**A tap on one** opens one request at a time (`withRequest` in `review.ts`). It takes the place of a request that is in front, so Back leads out of both, and the same request is never there twice. A request somebody is typing in stays below it with its form. The card at the top does the same.

When the version it names no longer waits (`laterDestination`):

- **It was edited since.** The request opens as it is now, to be read like any other. A choice made on the notification was about other words and is dropped. The page then says that the request changed, and Approve asks first.
- **It was answered or expired.** The page says how, with Details from Activity. When Activity doesn't have it, it says that the request is no longer waiting, with Back to Attention.
- **This person may no longer decide it.** Nothing opens over a preview that was already shown.

A request that was edited on this phone keeps a number of its own here for as long as it waits, and a notification names the server's. `sameVersion` in `settings/approval.ts` knows both, so what was chosen on the notification still counts.

## Holding a notification on iPhone (0.3.0)

`notification-extension` shows the request without opening the app. **Approve & send** and **Reject** are there only when everything that goes out is in sight, without scrolling. Everything else is decided in the app, and only **Review** is left. The extension reads the same snapshot as the app. What the request page shows is either in this view or a reason for Review:

| On the request page | In this view | Decided here |
| --- | --- | --- |
| Who asks | "Claude wants to send an email" | Yes |
| When it goes out, and when the request expires | "Send now · Expires in 3 h" or "Monday, 14:30 · Expires in 3 h", in the app's words, counted down while the view is open | Yes, until then |
| From, To, Cc, Bcc, the subject and the text | The same | Yes, when all of it fits |
| Another sender or reply address, a signature, a quoted message | In the text, as in the app: "Replies go to: …" | Yes. A note that isn't in the text leaves only Review |
| The formatted look | The same words, and "The formatting can’t be shown here." | Yes |
| A saved draft without files | Its text | Yes. The send compares it with the draft in the inbox, and sends nothing when that changed |
| Files, also of a saved draft | How many: the larger of `draft.attachments` and `files` | No |
| A forward and its original | Its text, which says whether the original's files go along. A number only for files that were added | No |
| A warning about the sender | The same words, first | No |
| Edit, or why it can't be edited, and Always allow | Nothing | Not offered |

**What is in sight.** iOS scrolls a view that is higher than what it shows, and doesn't tell the view how much that is: its own height is no proof. So `inSight` in `NotificationViewController.swift` allows a decision only for an email of at most half the screen's height, never more than 420 points, on an upright phone. Measured on iOS 27.3, also with the largest text: an iPhone 17 shows 583 points of the view (its screen has 874), an iPhone SE 483 of 667, an iPhone 17 on its side 315 of 402. A long text ends with "…" after about two screens. It is measured and cut by `fitted`, not by the label: a label that stops between two paragraphs draws no "…" and would look like the whole email. What was cut never gets a decision. `fitted` also breaks every word that is longer than a line, because iOS 27 puts a hyphen into those, whatever `hyphenationFactor` says, and an address with one more hyphen is another address. The view takes no touches (`UNNotificationExtensionUserInteractionEnabled`): with them iOS shows the keyboard for a moment each time it opens, and doesn't scroll. It opens as high as its waiting sign (`UNNotificationExtensionInitialContentSizeRatio`), then grows once.

**When it changed meanwhile.** `load` reads the request once more right before a decision is sent. If it is no longer the email that was shown, nothing is sent, and the view says "This request changed. Open MCPEmails to read it again." with Review (`Changed`). "Couldn't confirm" is only for a decision whose answer didn't come.

**Who is asking.** Every request of the view carries `X-MCPEmails-View: notification/2`. A server that knows this view answers with `view: "notification/2"` beside the snapshot. Without that the view offers only Review, because an older server doesn't say everything that is missing. Raise the number on both sides when the view learns to show something new (`notification-view.ts`).

**The view of builds before 0.3.0** is the same in all of them, 11 to 14. It counts the files in `draft.attachments` and nothing else, so it would say "No attachments" and offer Approve for a request with a program, for a saved draft with files, for a forward and for a doubtful sender. It can't be corrected on the phone. The server knows it by its `User-Agent`, `MCPEmailsReview/<build>`, which iOS makes from the name of the extension (the app is `MCPEmails/<build>`), and by `Accept: application/json`, which the app never sends here. Either one is enough. For those requests its answer has no `draft`, and it says "Open MCPEmails to check the latest status." with Review.

**The second net.** `PATCH /settings/approval` refuses to approve such a request from either view with 409 and `reason: "review"`. Reject is allowed. The answers to the app itself are the same with and without all this.

**Trying it.** `released.test.ts` holds the older view to every kind of request that the server presents, and keeps them in `apps/mobile/tests/notification-requests.json`. The [Swift tests](operations.md#expanded-approval-notifications-on-iphone) run the real source of today's view against that file. After a change in what the server presents, write it again and run both:

```sh
cd apps/web
WRITE_NOTIFICATION_REQUESTS=1 npm run test:mobile-api
```

## Several workspaces (0.3.0)

Migration `20261224160000_mobile_push_workspaces.sql`, deployed before the web app. Without it a 0.3.0 phone can't turn notifications on. Older builds are unaffected.

- A phone has one registration per workspace where notifications were turned on, each with its own installation id. The queue still works per row, so claims, reminders, quiet hours and membership checks are unchanged. `mobile_push_follow` also stores a hash of the push token (`phone`), so another account or a new sign-in on the phone ends all earlier rows, also from an older build. The app registers every followed workspace again after each sign-in and app start.
- The worker checks each alert in the alert's own workspace (`recipient` in `notices.ts`). A claim says whether its row was `followed`. Rows of builds 11 and 14 are not, and get alerts for the default workspace only.
- Only the open workspace states the `badge` capability. The icon counts that one.
- A tapped alert for another listed workspace switches to it first, then opens the request with the same Approve or Reject choice. One for a workspace the person left opens nothing.
- The iOS content extension sends the alert's own workspace and accepts only an answer for it. The Keychain grant proves the account, not the workspace.
- While the app is open, an alert from another workspace is not shown. Native code suppresses approval alerts in the foreground and the in-app banner covers the open workspace.

## The subject in a notification (0.3.0)

Off until a person turns it on, on one phone. Then the push for a new request also carries the subject, the first recipient and who asks, sealed with a key that only this phone has. Apple and Google carry bytes they cannot open. The readable alert stays the generic one, and the phone replaces it itself.

**Registration.** `POST /api/mobile/devices` with `preview` in `capabilities` and `previewKey`: 32 random bytes made on the phone, base64url without padding (43 characters). One without the other is refused with 400. A registration without them removes a stored key. A server from before 0.3.0 refuses the field with 400 too, so the app registers again without it.

**The key** is stored like the push token: sealed, in the same row of `mobile_push_private.device`. Sign-out, a new push token and lost membership delete that row. No answer contains it. Only the worker that holds the lease of a job gets it, from the same `verify` that releases the token.

**In the push.** `preview` is a string at the top level, beside `review` (iOS, with `"mutable-content": 1` in `aps`), or in `data` (Android). It is base64url without padding of `nonce (12 bytes) || ciphertext || tag (16 bytes)`, AES-256-GCM. The additional data is `workspaceId.id.revision` in UTF-8, taken from `review` in the same push, so a preview never opens for another request or version. Inside is JSON:

| Field | Meaning |
| --- | --- |
| `s` | Subject, one line of at most 180 UTF-16 units |
| `t` | First recipient, at most 120 |
| `n` | How many other recipients (To, Cc and Bcc) |
| `a` | Who asks, as `assistant` on the [approval](settings.md#when-it-expires-and-who-asks). Missing when unknown |
| `at` | Send time, ISO with milliseconds. Missing when it goes out at once |

- **Which pushes:** a new request, and a reminder about exactly one. Not a reminder about several, a connection notice or a test.
- **Which inboxes:** every one where this person has **Show email details** on. For the others `verify` does not release the key.
- **Same version:** the subject comes from the request the worker loaded, and `verify` confirms that version before anything is sent.
- **When it cannot be made,** for whatever reason, the alert goes out without it. Nothing about it is logged. A phone that cannot open one shows the generic alert.
- **Size:** texts are cut between characters. The largest push in the tests is under 3,800 of the 4,096 bytes Apple takes.

The code is `apps/web/src/lib/mobile/preview.ts`. Deploy the migration `20261226170000_mobile_push_preview.sql` before the web app. In the other order nothing breaks, but no subject and no assistant is shown until both are in.

## The count for a Home Screen widget (0.3.0)

An iPhone that states `widget` next to `badge` gets the same pushes in a form the app can use while it is closed. `widget` alone changes nothing, and Android needs nothing.

- Every alert with a count has `"mutable-content": 1`, so the app's notification service can store the count.
- The silent count push has `"content-available": 1`, so iOS may wake the app to draw the widget again. The app needs the background mode Remote notifications. iOS decides when, a few times an hour at most, and never after the person swiped the app away. The push type stays `alert` with priority 5, because the push also changes the icon.

A phone that states neither `preview` nor `widget` gets byte for byte what it got before (`app/api/mobile/settings/route.test.ts`).
