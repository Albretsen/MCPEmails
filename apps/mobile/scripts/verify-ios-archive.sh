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
extensions="$app/PlugIns"
[[ $(plutil -extract aps-environment raw "$out/entitlements.plist") == "$apns" ]] || exit 1
# A silent push keeps the number on the widget and the icon right. Any other mode needs a reason for App Review.
[[ $(plutil -extract UIBackgroundModes json -o - "$app/Info.plist") == '["remote-notification"]' ]] \
  || { echo 'Unexpected background modes' >&2; exit 1; }
[[ $(cd "$extensions" && echo *) == 'MCPEmailsNotify.appex MCPEmailsReview.appex MCPEmailsWidget.appex' ]] \
  || { echo 'Unexpected extensions in the archive' >&2; exit 1; }
for name in MCPEmails MCPEmailsReview MCPEmailsNotify MCPEmailsWidget; do
  component="$extensions/$name.appex" kind=$(tr '[:upper:]' '[:lower:]' <<< "${name#MCPEmails}")
  if [[ "$name" == MCPEmails ]]; then component="$app" kind=app; fi
  [[ "$kind" == app || $(plutil -extract CFBundleIdentifier raw "$component/Info.plist") == "$bundle.$kind" ]] || exit 1
  [[ $(plutil -extract CFBundleVersion raw "$component/Info.plist") == "$MOBILE_BUILD_NUMBER" ]] || exit 1
  [[ $(plutil -extract MCPReviewTeam raw "$component/Info.plist") == "$MOBILE_APPLE_TEAM" ]] || exit 1
  codesign -d --entitlements - --xml "$component" | plutil -convert json -o - - | node scripts/signed-config.cjs "$kind"
  if [[ "$archive" == MCPEmails ]] && LC_ALL=C grep -aEq 'staging.mcpemails.com|com.mcpemails.staging' "$component/$name"; then
    echo "Staging address in the production $name" >&2
    exit 1
  fi
done
if [[ "$archive" == MCPEmails ]]; then
  LC_ALL=C grep -aFq 'https://mcpemails.com/api/mobile/handoff' "$app/MCPEmails"
  LC_ALL=C grep -aFq 'https://mcpemails.com/api/mobile/settings' "$extensions/MCPEmailsReview.appex/MCPEmailsReview"
fi
otool -L "$extensions/MCPEmailsReview.appex/MCPEmailsReview" | grep -Fq 'UserNotificationsUI.framework'
node scripts/check-bundle.mjs "$app/main.jsbundle"
