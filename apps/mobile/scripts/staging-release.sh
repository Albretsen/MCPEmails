#!/bin/bash
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
target=${1:?Specify export, ios or android}
out=${2:?Supply an unused absolute output directory outside the checkout}
[[ "$out" == /* && ! -e "$out" && "$out" != "$(git rev-parse --show-toplevel)"* ]] || exit 1
# Keep signing passwords away from Expo, Metro and Gradle subprocesses.
store_password=${MOBILE_STORE_PASSWORD-}
key_password=${MOBILE_KEY_PASSWORD-}
unset MOBILE_STORE_PASSWORD MOBILE_KEY_PASSWORD
export EXPO_NO_DOTENV=1 NODE_ENV=production CI=1
export MOBILE_BUILD_PROFILE=staging-release EXPO_PUBLIC_MOBILE_PROFILE=staging-release
export EXPO_PUBLIC_TEST_SIGN_IN=disabled
node -e 'require("./app.config.js")({config:require("./app.json").expo})'
mkdir "$out"
expo="$PWD/../../node_modules/.bin/expo"
case "$target" in
  export)
    "$expo" export --platform ios --platform android --max-workers 3 --output-dir "$out"
    node scripts/check-bundle.mjs "$out"/_expo/static/js/{android,ios}/*.hbc
    ;;
  ios)
    : "${MOBILE_APPLE_TEAM:?Supply the staging team}"
    [[ ! -e ios ]] || { echo 'Use a fresh checkout without ios'; exit 1; }
    "$expo" prebuild --platform ios --no-install
    (cd ios && LANG=en_US.UTF-8 pod install)
    bash scripts/wire-notification-extension.sh
    xcodebuild -workspace ios/MCPEmails.xcworkspace -scheme MCPEmails -configuration Release \
      -destination 'generic/platform=iOS' -archivePath "$out/Staging.xcarchive" \
      DEVELOPMENT_TEAM="$MOBILE_APPLE_TEAM" CODE_SIGN_IDENTITY='Apple Development' archive
    app="$out/Staging.xcarchive/Products/Applications/MCPEmails.app"
    codesign --verify --deep --strict "$app"
    codesign -d --entitlements - "$app" > "$out/entitlements.plist"
    [[ $(plutil -extract aps-environment raw "$out/entitlements.plist") == development ]]
    [[ $(plutil -extract CFBundleIdentifier raw "$app/Info.plist") == com.mcpemails.staging ]]
    extension="$app/PlugIns/MCPEmailsReview.appex"
    [[ $(plutil -extract CFBundleIdentifier raw "$extension/Info.plist") == com.mcpemails.staging.review ]]
    for component in "$app" "$extension"; do
      [[ $(plutil -extract CFBundleVersion raw "$component/Info.plist") == "$MOBILE_BUILD_NUMBER" ]]
      codesign -d --entitlements - "$component" | plutil -extract keychain-access-groups xml1 -o - - | grep -Fq '.com.mcpemails.staging.review</string>'
    done
    otool -L "$extension/MCPEmailsReview" | grep -Fq 'UserNotificationsUI.framework'
    node scripts/check-bundle.mjs "$app/main.jsbundle"
    ;;
  android)
    : "${MOBILE_STAGING_KEYSTORE:?}" "${MOBILE_STAGING_ALIAS:?}" "${store_password:?}" "${key_password:?}"
    : "${MOBILE_CERT_SHA256:?Supply the staging signer fingerprint}" "${ANDROID_HOME:?}"
    [[ ! -e android ]] || { echo 'Use a fresh checkout without android'; exit 1; }
    "$expo" prebuild --platform android --no-install
    # Refuse to use the Expo template's debug keystore for Release.
    sed -i '' '/^        release {/,/^        }/s/signingConfig signingConfigs.debug/signingConfig null/' android/app/build.gradle
    grep -q 'signingConfig null' android/app/build.gradle
    (cd android && ./gradlew --no-daemon :app:assembleRelease --max-workers=4)
    apk=android/app/build/outputs/apk/release/app-release-unsigned.apk
    signer="$(find "$ANDROID_HOME/build-tools" -name apksigner | sort -V | tail -1)"
    MOBILE_STORE_PASSWORD="$store_password" MOBILE_KEY_PASSWORD="$key_password" "$signer" sign --ks "$MOBILE_STAGING_KEYSTORE" --ks-key-alias "$MOBILE_STAGING_ALIAS" \
      --ks-pass env:MOBILE_STORE_PASSWORD --key-pass env:MOBILE_KEY_PASSWORD --out "$out/Staging.apk" "$apk"
    "$signer" verify --print-certs "$out/Staging.apk" > "$out/signer.txt"
    grep -Fxq "Signer #1 certificate SHA-256 digest: $MOBILE_CERT_SHA256" "$out/signer.txt"
    unzip -p "$out/Staging.apk" assets/index.android.bundle | node scripts/check-bundle.mjs /dev/stdin
    ;;
  *) exit 1 ;;
esac
