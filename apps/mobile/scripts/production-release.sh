#!/bin/bash
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
target=${1:?Specify export, android or ios}
out=${2:?Supply an unused absolute directory outside Git}
[[ "$out" == /* && ! -e "$out" ]] || exit 1
parent=$(cd "$(dirname "$out")" && pwd -P)
[[ "$parent/" != "$(git rev-parse --show-toplevel)/"* ]] || exit 1
export EXPO_NO_DOTENV=1 NODE_ENV=production CI=1
export MOBILE_BUILD_PROFILE=production-release EXPO_PUBLIC_MOBILE_PROFILE=production-release
export EXPO_PUBLIC_TEST_SIGN_IN=disabled
node -e 'require("./app.config.js")({config:require("./app.json").expo})'
# Store binaries only. A bare export is a rehearsal and is never uploaded.
[[ "$target" == export ]] || node scripts/check-release.mjs --store
mkdir "$out"
expo="$PWD/../../node_modules/.bin/expo"
case "$target" in
  export)
    "$expo" export --platform ios --platform android --max-workers 3 --output-dir "$out"
    node scripts/check-bundle.mjs "$out"/_expo/static/js/{android,ios}/*.hbc
    ;;
  ios)
    : "${MOBILE_APPLE_TEAM:?Supply the production team}"
    : "${MOBILE_HOST_PROFILE:?}" "${MOBILE_REVIEW_PROFILE:?}" "${MOBILE_NOTIFY_PROFILE:?}" "${MOBILE_WIDGET_PROFILE:?}"
    [[ ! -e ios ]] || { echo 'Use a fresh checkout without ios'; exit 1; }
    "$expo" prebuild --platform ios --no-install
    source scripts/ios-autolinking-env.sh
    (cd ios && LANG=en_US.UTF-8 pod install)
    provider='Pods/Target Support Files/Pods-MCPEmails'
    if ! bash scripts/check-ios-provider.sh "ios/$provider/ExpoModulesProvider.swift"; then
      (cd ios && PODS_ROOT="$PWD/Pods" bash "$provider/expo-configure-project.sh")
      bash scripts/check-ios-provider.sh "ios/$provider/ExpoModulesProvider.swift"
    fi
    bash scripts/wire-notification-extension.sh
    xcodebuild -workspace ios/MCPEmails.xcworkspace -scheme MCPEmails -configuration Release \
      -destination 'generic/platform=iOS' -archivePath "$out/MCPEmails.xcarchive" \
      "NODE_OPTIONS=$NODE_OPTIONS" -derivedDataPath "$out/Derived" -jobs 4 archive
    bash scripts/verify-ios-archive.sh "$out"
    ;;
  android)
    : "${MOBILE_UPLOAD_KEYSTORE:?}" "${MOBILE_UPLOAD_PASS_FILE:?}" "${MOBILE_UPLOAD_ALIAS:?}" "${MOBILE_CERT_SHA256:?}" "${BUNDLETOOL_JAR:?}"
    [[ ! -e android ]] || { echo 'Use a clean Android checkout'; exit 1; }
    "$expo" prebuild --platform android --no-install
    sed -i '' '/^        release {/,/^        }/s/signingConfig signingConfigs.debug/signingConfig null/' android/app/build.gradle
    grep -q 'signingConfig null' android/app/build.gradle
    (cd android && ./gradlew --no-daemon :app:bundleRelease --max-workers=4)
    aab=android/app/build/outputs/bundle/release/app-release.aab
    jarsigner -keystore "$MOBILE_UPLOAD_KEYSTORE" -storepass:file "$MOBILE_UPLOAD_PASS_FILE" \
      -signedjar "$out/MCPEmails.aab" "$aab" "$MOBILE_UPLOAD_ALIAS"
    bash scripts/verify-android-bundle.sh "$out/MCPEmails.aab"
    ;;
  *) exit 1 ;;
esac
