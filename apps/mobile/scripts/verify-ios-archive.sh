#!/bin/bash
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
out=${1:?Supply the absolute directory containing the archive}
: "${MOBILE_APPLE_TEAM:?Supply the trusted staging team}"
archive=Staging
bundle=com.mcpemails.staging
scheme=mcpemails-dev
apns=development
if [[ "${MOBILE_BUILD_PROFILE:-}" == production-release ]]; then
  archive=MCPEmails
  bundle=com.mcpemails.mobile
  scheme=mcpemails
  apns=production
fi
app="$out/$archive.xcarchive/Products/Applications/MCPEmails.app"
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
[[ $(plutil -extract CFBundleIdentifier raw "$app/Info.plist") == "$bundle" ]] || exit 1
plutil -extract CFBundleURLTypes json -o - "$app/Info.plist" | grep -Fq "\"$scheme\"" || exit 1
extension="$app/PlugIns/MCPEmailsReview.appex"
[[ $(plutil -extract aps-environment raw "$out/entitlements.plist") == "$apns" ]] || exit 1
[[ $(plutil -extract CFBundleIdentifier raw "$extension/Info.plist") == "$bundle.review" ]] || exit 1
for component in "$app" "$extension"; do
  [[ $(plutil -extract CFBundleVersion raw "$component/Info.plist") == "$MOBILE_BUILD_NUMBER" ]] || exit 1
  [[ $(plutil -extract MCPReviewTeam raw "$component/Info.plist") == "$MOBILE_APPLE_TEAM" ]] || exit 1
  kind=app
  if [[ "$component" == "$extension" ]]; then kind=review; fi
  codesign -d --entitlements - --xml "$component" | plutil -convert json -o - - | node scripts/signed-config.cjs "$kind"
done
if [[ "$archive" == MCPEmails ]]; then
  for binary in "$app/MCPEmails" "$extension/MCPEmailsReview"; do
    if LC_ALL=C grep -aEq 'staging.mcpemails.com|com.mcpemails.staging' "$binary"; then exit 1; fi
  done
  LC_ALL=C grep -aFq 'https://mcpemails.com/api/mobile/handoff' "$app/MCPEmails"
  LC_ALL=C grep -aFq 'https://mcpemails.com/api/mobile/settings' "$extension/MCPEmailsReview"
fi
otool -L "$extension/MCPEmailsReview" | grep -Fq 'UserNotificationsUI.framework'
node scripts/check-bundle.mjs "$app/main.jsbundle"
