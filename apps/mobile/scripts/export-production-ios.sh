#!/bin/bash
# Export locally only. No store login, upload or automatic profile changes.
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
out=${1:?Supply the absolute directory containing MCPEmails.xcarchive}
[[ "$out" == /* && "$MOBILE_BUILD_PROFILE" == production-release && ! -e "$out/export" ]] || exit 1
: "${MOBILE_APPLE_TEAM:?}" "${MOBILE_HOST_PROFILE:?}" "${MOBILE_REVIEW_PROFILE:?}" "${MOBILE_NOTIFY_PROFILE:?}" "${MOBILE_WIDGET_PROFILE:?}"
bash scripts/verify-ios-archive.sh "$out"
options="$out/ExportOptions.plist"
plutil -create xml1 "$options"
plutil -insert method -string app-store-connect "$options"
plutil -insert destination -string export "$options"
plutil -insert signingStyle -string manual "$options"
plutil -insert signingCertificate -string 'Apple Distribution' "$options"
plutil -insert manageAppVersionAndBuildNumber -bool NO "$options"
plutil -insert teamID -string "$MOBILE_APPLE_TEAM" "$options"
profiles=$(node -p "const { env } = process, id = 'com.mcpemails.mobile'; JSON.stringify({ [id]: env.MOBILE_HOST_PROFILE,
  [id + '.review']: env.MOBILE_REVIEW_PROFILE, [id + '.notify']: env.MOBILE_NOTIFY_PROFILE, [id + '.widget']: env.MOBILE_WIDGET_PROFILE })")
plutil -insert provisioningProfiles -json "$profiles" "$options"
# Xcode starts /usr/bin/rsync and resolves its peer via PATH. Both must
# understand Apple's extended attributes even when MacPorts is installed.
PATH="/usr/bin:/bin:/usr/sbin:/sbin:$PATH" xcodebuild -exportArchive -archivePath "$out/MCPEmails.xcarchive" -exportOptionsPlist "$options" -exportPath "$out/export"
tmp=$(mktemp -d "$out/verify.XXXXXX")
mkdir -p "$tmp/MCPEmails.xcarchive/Products"
ditto -x -k "$out/export/MCPEmails.ipa" "$tmp/unpacked"
mv "$tmp/unpacked/Payload" "$tmp/MCPEmails.xcarchive/Products/Applications"
cp "$out/ExpoModulesProvider.swift" "$tmp/"
bash scripts/verify-ios-archive.sh "$tmp"
rm -r "$tmp"
shasum -a 256 "$out/export/MCPEmails.ipa"
