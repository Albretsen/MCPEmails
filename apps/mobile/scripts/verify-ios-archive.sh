#!/bin/bash
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
out=${1:?Supply the absolute directory containing Staging.xcarchive}
app="$out/Staging.xcarchive/Products/Applications/MCPEmails.app"
codesign --verify --deep --strict "$app"
codesign -d --entitlements - --xml "$app" > "$out/entitlements.plist"
[[ $(plutil -extract CFBundleIdentifier raw "$app/Info.plist") == com.mcpemails.staging ]]
extension="$app/PlugIns/MCPEmailsReview.appex"
if [[ "${MOBILE_BUILD_PROFILE:-staging-release}" == managed-staging-release ]]; then
  [[ ! -e "$extension" ]]
  [[ $(plutil -extract CFBundleVersion raw "$app/Info.plist") == "$MOBILE_BUILD_NUMBER" ]]
  if plutil -extract aps-environment raw "$out/entitlements.plist" >/dev/null 2>&1; then exit 1; fi
else
  [[ $(plutil -extract aps-environment raw "$out/entitlements.plist") == development ]]
  [[ $(plutil -extract CFBundleIdentifier raw "$extension/Info.plist") == com.mcpemails.staging.review ]]
  for component in "$app" "$extension"; do
    [[ $(plutil -extract CFBundleVersion raw "$component/Info.plist") == "$MOBILE_BUILD_NUMBER" ]]
    codesign -d --entitlements - --xml "$component" | plutil -extract keychain-access-groups xml1 -o - - | grep -Fq '.com.mcpemails.staging.review</string>'
  done
  otool -L "$extension/MCPEmailsReview" | grep -Fq 'UserNotificationsUI.framework'
fi
node scripts/check-bundle.mjs "$app/main.jsbundle"
