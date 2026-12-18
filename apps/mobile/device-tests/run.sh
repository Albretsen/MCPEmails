#!/bin/bash
set -euo pipefail
umask 077
here=$(cd "$(dirname "$0")" && pwd)
device=${1:?Supply a physical iPhone UDID}
mode=${2:-test}
case "$mode" in test|build-for-testing) ;; *) exit 2;; esac
work=$(mktemp -d "${TMPDIR:-/tmp}/staging-ux.XXXXXXXX")
cd "$work"
trap 'rm -r "$work"' EXIT
[[ "$device" =~ ^[A-Fa-f0-9]{8}-[A-Fa-f0-9]{16}$ ]] || exit 2
if [[ "$mode" == test ]]; then
  xcrun devicectl device info lockState --device "$device" --json-output lock.json >/dev/null
  [[ $(plutil -extract result.passcodeRequired raw lock.json) == false ]] || { echo "Blocked: device locked"; exit 3; }
  xcrun devicectl device info apps --device "$device" --filter 'bundleIdentifier == "com.mcpemails.staging"' --json-output apps.json >/dev/null
  version=$(plutil -extract result.apps.0.bundleVersion raw apps.json)
  echo "Staging build $version"
  [[ "$version" =~ ^[0-9]+$ && "$version" -ge 31 ]] || { echo "Requires staging build 31 or newer"; exit 4; }
  [[ "$version" == "${3:?Provide expected build number}" ]] || exit 4
fi
export GEM_HOME="$(brew --prefix cocoapods)/libexec"
"$(brew --prefix ruby)/bin/ruby" "$here/project.rb"
if xcodebuild -project StagingUITests.xcodeproj -scheme StagingUITests -destination "platform=iOS,id=$device" -derivedDataPath "$work/build" -parallel-testing-enabled NO -collect-test-diagnostics never "$mode" >test.log 2>&1; then
  if [[ "$mode" == test ]]; then
    grep '^UX_' test.log || true
    grep -q UX_COMPLETE test.log || { echo "Verify test execution"; exit 5; }
  fi
  echo "Succeeded: $mode"
else
  grep '^UX_' test.log || true
  echo "Test failed. Review the last UX_CHECK or verify Xcode signing and device access."
  exit 1
fi
