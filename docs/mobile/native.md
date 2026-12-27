# Native authentication preview

## Reopen the installed iPhone build

From this checkout on the prepared Mac, run `apps/mobile/scripts/preview-ios.sh`. The script reuses or starts Metro, boots iPhone 17 and opens the development URL in Simulator or DeviceHub. Choose Open if prompted. For real Google sign-in, select **Use real staging** and use a permitted staging identity. The owner handles authentication. After a Mac restart use the same command. For a different simulator, set `SIMULATOR_UDID`. Use `--check` to check dependencies and start Metro without opening the simulator.

The launcher opens the unique `com.mcpemails.staging` URL scheme generated from the iOS bundle identifier. An earlier development build can stay installed with its own data and credentials. The two apps share an Expo dev-client scheme, so use the script to select the staging app explicitly. Google and GitHub return to the requesting iOS browser session through `ASWebAuthenticationSession`. Android keeps its original package and launch configuration.

## One-tap test sign-in

Staging development builds currently default to test mode. On the existing-account path, tap a provider to open Attention with fictional requests. On the new-account path, choose an example or skip it, then tap a provider to try mailbox and assistant setup. From Attention, use **Settings → Exit preview** to repeat either flow. Test mode does not authorize an inbox, create a session or verify provider login.

Select **Use real staging** to resume normal authentication. For a full run with normal authentication from launch, set `EXPO_PUBLIC_TEST_SIGN_IN=disabled` in the local mobile environment and restart Metro. Release builds do not enable test sign-in.

## Environment

In apps/mobile, use an ignored, mode 0600 `.env.local`. Stop the Metro process for this workspace before changing environments and rerun the launcher afterwards. Never source the server environment into Expo. Copy only these values from the verified staging configuration.

| Mobile variable | Value |
| --- | --- |
| EXPO_PUBLIC_AUTH_ENV | staging |
| EXPO_PUBLIC_STAGING_PROJECT_REF | Staging SUPABASE_PROJECT_REF matching vars.SUPABASE_REF_STAGING |
| EXPO_PUBLIC_SUPABASE_URL | Staging NEXT_PUBLIC_SUPABASE_URL for that exact project |
| EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY | Matching public publishable key or verified legacy anon key |

The prepared checkout also has a private, ignored `.env.production.inactive` containing only PRODUCTION_SUPABASE_URL and PRODUCTION_SUPABASE_PUBLISHABLE_KEY. Expo does not load that filename. No production switch is implemented. Never place OAuth secrets, service keys, tokens or passwords in these files.

Staging Supabase Auth allows exactly `mcpemails-dev://auth/callback` for native development alongside its existing web redirects. This is the Supabase-to-app callback. Keep the Google-to-Supabase callback unchanged. When retiring this development scheme remove only that exact entry in staging, preserve other redirects and verify the readback. Never add this development scheme to production or widen it with wildcards.

For isolated tests in a separate checkout use only `EXPO_PUBLIC_AUTH_ENV=fixture` in `.env.local`. The launcher starts the local Docker fixture only in that mode. Use a fresh fictional @example.com address and disposable password. See [local auth](backend.md). Rebuild Android after adding native dependencies.

## Sign in with Apple on iOS

The staging iOS target is `com.mcpemails.staging`. [MOB-04](owner-tasks.md) records a primary App ID with [Sign in with Apple enabled](https://developer.apple.com/help/account/capabilities/configure-sign-in-with-apple/). Expo generates the `com.apple.developer.applesignin` entitlement with `Default` and enables localized Apple controls through [expo-apple-authentication](https://docs.expo.dev/versions/latest/sdk/apple-authentication/). Rebuild the simulator app after changing the bundle identifier.

[Supabase’s native Apple flow](https://supabase.com/docs/guides/auth/social-sign-in/auth-apple) uses the ID token directly. It needs no web OAuth secret or new redirect URL. On 2026-12-15 the staging provider was verified enabled with `com.mcpemails.staging` as its only client ID. Keep production unchanged.

Simulator builds do not require a device provisioning profile. For a physical iPhone, sign a development build with the registered team and a matching updated profile. Use an owner-approved staging test identity to check cancellation, permitted sign-in, restoration and sign-out. Record only outcomes, never tokens or account details.

## Store rating popup

The app asks for a store rating with the system popup only, right after a person's own approval empties Attention. The rules are in `apps/mobile/src/rating/policy.ts`. The counts stay on the phone. Never add a button, a question or a reward: [Apple 5.6.1](https://developer.apple.com/app-store/review/guidelines/) and [Google Play](https://developer.android.com/guide/playcore/in-app-review) forbid it.

To see it in a development build, start Metro with `EXPO_PUBLIC_RATING_TEST=enabled`, approve the last request in Attention and leave the screen alone. The popup comes two seconds after the card at the bottom has said Sent and left. This skips the waiting rules and works with the staging account. Metro prints `Store rating:` and the outcome. iOS always shows the popup in a development build. Android shows it only for a build installed from Google Play, such as internal testing. TestFlight never shows it.

## Widget, icon menu and launch screen

Every time the app has read what waits, and when the server is told about a decision ([Outside the app](attention.md#deciding)), it leaves the count for the widget and the menu of the held app icon (`src/launch`). It is the number on the app icon. Signing out takes both away.

**The widget** reads one value that the app stored, and never the network. On iPhone that is `widget-extension/`, for the Home Screen, StandBy and the Lock Screen, on Android `WaitingWidget.kt`.

```json
{ "v": 1, "at": 1798279200000, "count": 2,
  "items": [{ "id": "…", "subject": "…", "to": "…", "assistant": "…", "expiresAt": "2026-12-26T12:00:00.000Z" }],
  "expires": ["2026-12-26T12:00:00.000Z", null] }
```

- `count` is every request this person can decide. `expires` has one entry for each, so the widget counts down by itself while the app is closed.
- `items` has at most three, only while **Show the subject** is on, and never one from an inbox with private notifications. The Lock Screen and the small widget never show them.
- A push changes `count` alone. `at` is when the app wrote the rest, so the widget sees that and stops counting down. When the count fell, it doesn't show `items` either.
- No value means that nobody is signed in: "Open MCPEmails to sign in".
- It is in the Keychain group `<app ID>.shared` on iPhone, which the app shares with the notification service and the widget, and sealed in the app's own storage on Android (`SharedState`). The approval grant stays in its own group, where only the review extension reads it.

**A press** on the widget or in the icon menu waits in memory for two minutes (`ShortcutsModule`). The first screen behind sign-in and the app lock takes it. The links are `mcpemails://attention` and `mcpemails://attention/<request ID>`. Any app can open them, so they only ever say where to go.

**The icons** come from `assets/icon.svg`. After a change run `swift scripts/icons.swift` for the dark, the tinted and Android's themed one, and replace `icon.png` and `adaptive-foreground.png` as well.

**The launch screen** is the sky of the first page, light or dark like the phone. `plugins/withLaunchScreen.js` takes its colors from `src/ui/CloudSky.tsx` at prebuild. On iPhone it stays behind React Native until the first page is drawn.

Check the widget's rules without a phone:

```sh
swiftc -swift-version 5 -parse-as-library widget-extension/Waiting.swift tests/WaitingTests.swift -o /tmp/waiting-tests
/tmp/waiting-tests
```

In the simulator, hold the Home Screen and choose Edit → Add Widget. The build has the widget only after `scripts/wire-notification-extension.sh`, and shows subjects only while notifications and **Show the subject** are on.

## What a signed iPhone build needs at Apple

A build for the simulator needs none of this.

| | Staging | Production |
| --- | --- | --- |
| The app | `com.mcpemails.staging` | `com.mcpemails.mobile` |
| Notification review | `com.mcpemails.staging.review` | `com.mcpemails.mobile.review` |
| Notification service, new in 0.3.0 | `com.mcpemails.staging.notify` | `com.mcpemails.mobile.notify` |
| Widget, new in 0.3.0 | `com.mcpemails.staging.widget` | `com.mcpemails.mobile.widget` |
| Keychain group, new in 0.3.0 | `<team ID>.com.mcpemails.staging.shared` | `<team ID>.com.mcpemails.mobile.shared` |
| Profiles | Apple Development | App Store |

- **Identifiers.** Push Notifications and Sign in with Apple belong to the app alone. The extensions have no capabilities, and there is no App Group. The silent count needs `UIBackgroundModes` in `app.json` and nothing at Apple.
- **Keychain groups** aren't registered anywhere. A profile allows every group that starts with its team ID, so the profiles of the app and the review stay as they are.
- **Staging.** `staging-release.sh` signs with what is installed on the Mac and asks Apple for nothing. The team's wildcard development profile (`*`) covers all three extensions, and then their identifiers don't have to be registered. Without it, register each one and make a development profile for it with the test phones. The app always needs its own, for push.
- **Production.** Register `com.mcpemails.mobile.notify` and `com.mcpemails.mobile.widget` as App IDs, make an App Store profile for each with the certificate of the other two, and install both. Their names go in `MOBILE_NOTIFY_PROFILE` and `MOBILE_WIDGET_PROFILE`.

`scripts/verify-ios-archive.sh` refuses an archive in which one of the four is missing, has another identifier or reads another group.

## Rebuild from this checkout

Use Node 24, npm, Xcode with an iOS runtime and CocoaPods, Docker Desktop and the Android SDK with JDK 17. In zsh, source the mobile-agent environment if installed. Run `npm ci` at the repository root, then run these commands in apps/mobile.

```sh
npx expo install --check
npm run typecheck
npm test
npm start
```

Leave this Metro session on loopback port 8087. The app uses Expo 58, React Native 0.88, a native stack and native tabs. The mobile React patch is pinned to the renderer. Expo's workspace resolver selects that copy for native bundles. Generated ios/ and android/ projects stay ignored. Change app.json or plugins/ for native modifications and regenerate the affected platform before rebuilding. Never edit native outputs by hand.

### iPhone simulator

In a second terminal in apps/mobile, choose a UDID from `xcrun simctl list devices available` and set SIMULATOR_UDID.

```sh
export LANG=en_US.UTF-8
npx expo prebuild --platform ios --no-install
(cd ios && pod install)
bash scripts/wire-notification-extension.sh
RCT_METRO_PORT=8087 npx expo run:ios --device "$SIMULATOR_UDID" --no-bundler
SIMULATOR_UDID="$SIMULATOR_UDID" ./scripts/preview-ios.sh
```

For MobileBuildMCP choose ios/MCPEmails.xcworkspace, MCPEmails, Debug, arm64 and the same simulator. A cold build can exceed the tool timeout. Check xcodebuild and `xcrun simctl get_app_container "$SIMULATOR_UDID" com.mcpemails.staging` before retrying.

Notifications need two things more in a simulator build:

- **Real pushes from staging:** set `MOBILE_APNS_ENV=development` for `expo prebuild`. Without it, turning on **Notify me on this phone** fails.
- **The email in a held notification:** name the team, with `DEVELOPMENT_TEAM=<team ID> CODE_SIGN_IDENTITY=-` for xcodebuild. The keychain group that the app and the review share starts with it. `expo run:ios` names none, and then the view only says "Open MCPEmails to review this request."

### Android emulator on Apple silicon

Start `emulator -avd Pixel_9_API_36 -no-snapshot` in another terminal. Select SERIAL using `adb devices -l`. Wait until `adb -s "$SERIAL" shell getprop sys.boot_completed` returns 1.

```sh
npx expo prebuild --platform android --no-install
(cd android && ./gradlew :app:assembleDebug -PreactNativeArchitectures=arm64-v8a --max-workers=4)
adb -s "$SERIAL" install -r android/app/build/outputs/apk/debug/app-debug.apk
adb -s "$SERIAL" reverse tcp:8087 tcp:8087
adb -s "$SERIAL" reverse tcp:55471 tcp:55471
url=$(curl -fsS 'http://127.0.0.1:8087/_expo/open?platform=android' | node -p 'JSON.parse(require("fs").readFileSync(0)).url')
adb -s "$SERIAL" shell "am start -a android.intent.action.VIEW -d '$url' com.mcpemails.mobile.dev"
```

The Android plugin masks live views on focus loss from API 29 on, except when one of the app’s own dialogs, sheets or menus takes it. The notification shade and system prompts still mask, because Android reports them the same way as Recents. API 33+ excludes saved task thumbnails and earlier versions use FLAG_SECURE. Check both direct Recents and Home followed by Recents on real devices.

## Verification

Run the following automation in fixture mode only. The Checkpoint 4 auth flows target a separate development server on port 8091. Keep the staging server on 8087. From apps/mobile, start the isolated development server with `EXPO_NO_DOTENV=1 EXPO_PUBLIC_AUTH_ENV=fixture npx expo start --dev-client --localhost --port 8091`. On Android forward the fixture port with `adb -s "$SERIAL" reverse tcp:8091 tcp:8091`. Confirm the local test label before interacting with the form.

Start the isolated service with `sh tests/auth-local.sh` and run `node --experimental-strip-types --test tests/auth.integration.ts`. Begin signed out with the app visible. Run `maestro --device "$SIMULATOR_UDID" test .maestro/ios-auth.yaml` or `maestro --device "$SERIAL" test .maestro/android-auth.yaml`. Check fresh signup, cold return, sign-out, existing login, wrong credentials, offline retry and background privacy. Inspect the accessibility tree and screenshots on compact and regular phones in both appearances. Keep evidence and credentials outside the repository. Verify biometrics, fallback and snapshot privacy on physical devices before release.

On the current Mac the preview Metro process was started as a temporary user launch job on loopback port 8087. To stop it before changing environments run `launchctl remove dev.mcpemails.metro.8087`. This job is not installed for future logins.
