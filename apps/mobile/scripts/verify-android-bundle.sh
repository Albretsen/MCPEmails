#!/bin/bash
set -euo pipefail
aab=${1:?Supply an absolute path to the signed AAB}
: "${BUNDLETOOL_JAR:?}" "${MOBILE_CERT_SHA256:?}" "${MOBILE_UPLOAD_KEYSTORE:?}" "${MOBILE_UPLOAD_PASS_FILE:?}" "${MOBILE_UPLOAD_ALIAS:?}"
[[ "$MOBILE_BUILD_PROFILE" == production-release && "$MOBILE_CERT_SHA256" =~ ^[a-f0-9]{64}$ ]] || exit 1
cd "$(dirname "$0")/.."
jarsigner -verify -strict -keystore "$MOBILE_UPLOAD_KEYSTORE" -storepass:file "$MOBILE_UPLOAD_PASS_FILE" "$aab" "$MOBILE_UPLOAD_ALIAS"
cert=$(keytool -J-Duser.language=en -printcert -jarfile "$aab" | awk '/SHA256:/{print $2}' | tr -d ':' | tr A-F a-f)
[[ "$cert" == "$MOBILE_CERT_SHA256" ]] || exit 1
bundletool() { java -jar "$BUNDLETOOL_JAR" "$@" --bundle="$aab"; }
bundletool validate
manifest=$(bundletool dump manifest)
node scripts/android-permissions.cjs <<< "$manifest"
grep -Fq 'package="com.mcpemails.mobile"' <<< "$manifest"
grep -Fq "android:versionCode=\"$MOBILE_BUILD_NUMBER\"" <<< "$manifest"
grep -Fq 'android:localeConfig="@xml/mcp_locales"' <<< "$manifest"
grep -Fq 'android:scheme="mcpemails"' <<< "$manifest"
grep -Fq 'android:name="expo.modules.airpreview.WaitingWidget"' <<< "$manifest"
if grep -Eq 'mcpemails-dev|com\.mcpemails\.staging|android:(testOnly|debuggable|allowBackup)="true"|expo\.modules\.(devlauncher|devmenu)\.' <<< "$manifest"; then exit 1; fi
unzip -p "$aab" base/assets/index.android.bundle | node scripts/check-bundle.mjs /dev/stdin
bundletool dump resources --values | node scripts/check-firebase.cjs
echo 'Verified production Android App Bundle'
