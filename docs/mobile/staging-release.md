# EU staging release rehearsal

Use a fresh checkout for each native target. Run `npm ci` at the root, then
`cd apps/mobile`. The script refuses existing native projects so that a stale
Firebase client or entitlement cannot survive regeneration. Configure the SDK
and toolchain as described in [native setup](native.md). Keep all signing
material and evidence outside the checkout.

## Inputs

Supply the following from a private staging environment. The build ignores
dotenv files. Use a positive integer build number of at most nine digits.

- Set `MOBILE_BUILD_NUMBER`, `EXPO_PUBLIC_AUTH_ENV=staging`,
  `EXPO_PUBLIC_STAGING_PROJECT_REF=eustaging` and
  `EXPO_PUBLIC_SUPABASE_URL=https://staging.mcpemails.com`.
- Supply the EU staging anonymous JWT as `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`.
  Set `MOBILE_APNS_ENV=development` and point `MOBILE_GOOGLE_SERVICES_FILE`
  at the private absolute path of the staging Firebase file. Both platform
  pins are checked even when exporting one platform.
- Leave pairing, fixture CLI and legacy attention flags unset. The launcher
  sets both build profile variables to `staging-release` and disables test login.
- For iOS set `MOBILE_APPLE_TEAM` and prepare cached Apple Development profiles
  for the app and its three extensions
  ([what has to exist at Apple](native.md#what-a-signed-iphone-build-needs-at-apple)).
  No portal updates are requested.
- For Android set `ANDROID_HOME`, `MOBILE_STAGING_KEYSTORE` (absolute path),
  `MOBILE_STAGING_ALIAS`, `MOBILE_STORE_PASSWORD`, `MOBILE_KEY_PASSWORD` and the
  independently verified lowercase SHA-256 signing digest without separators
  in `MOBILE_CERT_SHA256`. Use a dedicated staging key.

### Managed staging

For the [managed staging proxy](../runbooks/eu-staging.md), explicitly set
`MOBILE_BUILD_PROFILE=managed-staging-release`. Keep the staging auth mode.
Replace the direct project and origin inputs with the independent
`STAGING_SUPABASE_REF` in `scripts/staging-lib.mjs` and its exact
`https://<ref>.supabase.co` origin. Use that project's publishable key or
matching anonymous JWT. Leave `EXPO_PUBLIC_MOBILE_PROFILE` unset so the
launcher supplies the matching value. A mixed profile fails the build.
The app checks the session through the EU staging proxy before admission.
No automatic switch between direct and managed Auth is supported.

Both builds use sandbox APNs, the same signed extensions and the
staging Firebase project. Supply the staging push inputs even when building
only one platform. Each profile stores its own opt-in registration. Use a
clean device when switching profiles and verify each delivery path separately.
The managed server requires [explicit push activation](operations.md#managed-staging-push).
The paired development fixture is limited to the direct profile.

## Build and inspect

Choose an unused output directory for each run. Retain only outputs from a
successful command. Treat every partial archive or APK as unverified.

```sh
bash scripts/staging-release.sh export "$HOME/MobileEvidence/exports-$MOBILE_BUILD_NUMBER"
bash scripts/staging-release.sh ios "$HOME/MobileEvidence/ios-$MOBILE_BUILD_NUMBER"
bash scripts/staging-release.sh android "$HOME/MobileEvidence/android-$MOBILE_BUILD_NUMBER"
```

The export checks both optimized Hermes bundles for the pinned API, anonymous
key and forbidden development markers. Native builds additionally verify the
signed archive or APK. Each iOS development archive uses sandbox APNs. Neither
artifact is for store submission. Confirm hardware behavior using the
[operations checklist](operations.md) and record the exact commit, versions,
artifact SHA-256 and tested devices outside Git.

## Rehearse queue changes

From the root use a disposable in-memory database with stub Auth, approval and
membership tables. It cannot reach a hosted database.

```sh
lab=$(mktemp -d)
npm install --prefix "$lab" --ignore-scripts --no-audit --no-fund @electric-sql/pglite@0.3.14
node scripts/mobile-fixture/rehearse-push.mjs "$lab"
node scripts/mobile-fixture/rehearse-managed-push.mjs "$lab"
```

The direct rehearsal runs the staging push installation twice, checks service-only access,
detects an overdue exhausted lease in a synthetic transaction, rolls back a
permission regression and confirms worker recovery. It does not exercise
hosted monitoring, deployment failover, provider delivery or production migrations.
The managed rehearsal tests both project pins, service-only access, session
revocation and isolated device replacement using stubbed cron, HMAC and HTTP services.

Use the [independent production launcher](production-release.md) for production. These staging builds use staging identifiers, callback,
API, Auth, Keychain group, Firebase project and sandbox APNs exclusively.
Production admission, schema, push workers and separate provider credentials
require an independently reviewed rollout and owner authorization.

## Verify an existing build

Use the same public Auth environment, profile, and build number. For Android,
supply `ANDROID_HOME` and the independently trusted `MOBILE_CERT_SHA256`.
The APK check reads compiled Firebase resources with aapt2 and pins the
staging app and sender. For iOS supply the independently trusted
`MOBILE_APPLE_TEAM`. All four signed application IDs and the exact Keychain
groups must match. No extension can access the host session.
Neither verifier requires signing passwords. Use the directory containing
`Staging.apk` or `Staging.xcarchive`, respectively.

```sh
bash scripts/verify-android-apk.sh "$HOME/MobileEvidence/android-$MOBILE_BUILD_NUMBER"
bash scripts/verify-ios-archive.sh "$HOME/MobileEvidence/ios-$MOBILE_BUILD_NUMBER"
```

## Expo module scan on iOS

The installed Expo autolinker passes a five-second timeout to the Swift
scanner. CocoaPods can finish with a partial provider when this expires.
The iOS release launcher gives the scanner 90 seconds only in the provider
generator process. It checks release Haptics registration before archiving,
retries a failed scan once through Expo's own generated script and rechecks
the generated provider and signed executable after archiving.

To retry an existing staging project after a failed scan, wait for Xcode to
exit. Use Bash with the same staging environment from `apps/mobile`.

```bash
source scripts/ios-autolinking-env.sh
(cd ios && PODS_ROOT="$PWD/Pods" bash 'Pods/Target Support Files/Pods-MCPEmails/expo-configure-project.sh')
bash scripts/check-ios-provider.sh 'ios/Pods/Target Support Files/Pods-MCPEmails/ExpoModulesProvider.swift'
```

Only continue if both generation and the check succeeded. Include
`"NODE_OPTIONS=$NODE_OPTIONS"` in the archive command as a build setting.
Xcode's configure phase generates the provider again. Recheck the resulting
archive in a fresh output directory.

## Browser handoff rehearsal on managed staging

The public download QR is independent of setup. It carries only the store
router URL. The optional setup link is for an already installed companion.
It never signs in, authorizes a connection or transfers a login session.

1. On the managed staging web project only, supply `APPLE_TEAM_ID` from the
   staging app's verified application identifier prefix and `MOBILE_CERT_SHA256`
   from the dedicated staging signing key above. Each platform returns 404
   until its own identity is configured. Never use a debug certificate.
2. On `https://mcp-emails-web-staging.vercel.app` check both
   `/.well-known/apple-app-site-association` and `/.well-known/assetlinks.json`.
   Require direct JSON responses for the matching staging identities and
   the five inbox and assistant paths. Leave the dashboard on
   `staging.mcpemails.com` so the tap crosses hosts.
3. Enable Associated Domains on the staging iOS app identifier and refresh
   its profile before building. Set `MOBILE_STAGING_APP_LINKS=enabled` at
   native generation for the staging builds. Check the signed entitlement
   and Android App Links verification on freshly installed builds.
4. Tap from a real browser on both platforms with an installed app and with
   no app. Check new onboarding and an existing dashboard, signed out,
   mismatched account or workspace, cancellation, and a completed inbox.
   Confirm the original form survives cancellation and no store opens.
   The manual staging link only exercises custom schemes. It cannot verify
   OS association.

Keep production setup disabled until a separately signed store build
supports the intended production host, both associations are verified
against the distributed binaries and the browser-return tests pass.
