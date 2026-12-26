#!/bin/bash
set -euo pipefail
umask 077
cd "$(dirname "$0")/.."
out=${1:?Supply the absolute directory containing Staging.apk}
: "${MOBILE_CERT_SHA256:?Supply the staging signer fingerprint}" "${ANDROID_HOME:?}" "${MOBILE_BUILD_NUMBER:?}"
[[ "$out" == /* && "$MOBILE_CERT_SHA256" =~ ^[0-9a-f]{64}$ && "$MOBILE_BUILD_NUMBER" =~ ^[1-9][0-9]{0,8}$ ]] || exit 1
apk="$out/Staging.apk"
signer="$(find "$ANDROID_HOME/build-tools" -name apksigner | sort -V | tail -1)"
"$signer" verify --print-certs "$apk" > "$out/signer.txt"
# Build Tools 37 labels the signing scheme. Older versions number signers.
# Reject extra or unrecognized signers even if one certificate matches.
awk -v pin="$MOBILE_CERT_SHA256" '
  /certificate SHA-256 digest:/ {
    if ($0 !~ /^(Signer #1|V[1234](\.[0-9]+)? Signer:) certificate SHA-256 digest: [a-f0-9]+$/ || $NF != pin) exit 1
    matched++
  }
  END { if (matched != 1) exit 1 }
' "$out/signer.txt"
badging=$("${signer%/*}/aapt" dump badging "$apk")
[[ "$badging" == "package: name='com.mcpemails.mobile.dev' versionCode='$MOBILE_BUILD_NUMBER' "* ]] || exit 1
if grep -q '^application-debuggable' <<< "$badging"; then exit 1; fi
manifest=$("${signer%/*}/aapt" dump xmltree "$apk" AndroidManifest.xml)
grep -Eq 'android:scheme\([^)]*\)="mcpemails-dev"' <<< "$manifest" || exit 1
grep -Eq 'android:name\([^)]*\)="expo\.modules\.airpreview\.WaitingWidget"' <<< "$manifest" || exit 1
if grep -Eq 'expo\.modules\.(devlauncher|devmenu)\.|android:testOnly\(' <<< "$manifest"; then
  echo 'Unexpected development component in signed APK' >&2
  exit 1
fi
"${signer%/*}/aapt2" dump resources "$apk" | node scripts/signed-config.cjs android
unzip -p "$apk" assets/index.android.bundle | node scripts/check-bundle.mjs /dev/stdin
echo 'Verified signed Android staging APK, package, build number and embedded bundle'
