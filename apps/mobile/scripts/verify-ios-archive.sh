#!/bin/bash
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
out=${1:?Supply the absolute directory containing Staging.xcarchive}
: "${MOBILE_APPLE_TEAM:?Supply the trusted staging team}"
app="$out/Staging.xcarchive/Products/Applications/MCPEmails.app"
codesign --verify --deep --strict "$app"
provider='ios/Pods/Target Support Files/Pods-MCPEmails/ExpoModulesProvider.swift'
if [[ -f "$out/ExpoModulesProvider.swift" ]]; then
  provider="$out/ExpoModulesProvider.swift"
fi
bash scripts/check-ios-provider.sh "$provider"
# Swift class names survive release stripping as runtime metadata. Check the
# actual executable too, in case the local provider came from another build.
LC_ALL=C grep -aFq 'HapticsModule' "$app/MCPEmails" || { echo 'Archived HapticsModule missing' >&2; exit 1; }
if [[ "$provider" != "$out/ExpoModulesProvider.swift" ]]; then
  cp "$provider" "$out/ExpoModulesProvider.swift"
fi
codesign -d --entitlements - --xml "$app" > "$out/entitlements.plist"
[[ $(plutil -extract CFBundleIdentifier raw "$app/Info.plist") == com.mcpemails.staging ]] || exit 1
plutil -extract CFBundleURLTypes json -o - "$app/Info.plist" | grep -Fq '"mcpemails-dev"' || exit 1
extension="$app/PlugIns/MCPEmailsReview.appex"
[[ $(plutil -extract aps-environment raw "$out/entitlements.plist") == development ]] || exit 1
[[ $(plutil -extract CFBundleIdentifier raw "$extension/Info.plist") == com.mcpemails.staging.review ]] || exit 1
for component in "$app" "$extension"; do
  [[ $(plutil -extract CFBundleVersion raw "$component/Info.plist") == "$MOBILE_BUILD_NUMBER" ]] || exit 1
  [[ $(plutil -extract MCPReviewTeam raw "$component/Info.plist") == "$MOBILE_APPLE_TEAM" ]] || exit 1
  kind=app
  if [[ "$component" == "$extension" ]]; then kind=review; fi
  codesign -d --entitlements - --xml "$component" | plutil -convert json -o - - | node scripts/signed-config.cjs "$kind"
done
otool -L "$extension/MCPEmailsReview" | grep -Fq 'UserNotificationsUI.framework'
node scripts/check-bundle.mjs "$app/main.jsbundle"
