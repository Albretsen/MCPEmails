#!/bin/bash
set -euo pipefail
umask 077
here=$(cd "$(dirname "$0")" && pwd)
device=${1:?iPhone UDID required}
build=${2:?Expected staging build required}
[[ $device =~ ^[A-Fa-f0-9]{8}-[A-Fa-f0-9]{16}$ && $build =~ ^[0-9]+$ && $build -ge 31 ]]
work=$(mktemp -d "${TMPDIR:-/tmp}/approval-ux.XXXXXXXX")
cd "$work"
cleanup() {
  if [[ -f pending ]]; then
    node "$here/event.mjs" cleanup || { echo "Cleanup required in $work"; return 1; }
  fi
  rm -r "$work"
}
trap cleanup EXIT
xcrun devicectl device info lockState --device "$device" --json-output lock.json >/dev/null
[[ $(plutil -extract result.passcodeRequired raw lock.json) == false ]]
xcrun devicectl device info apps --device "$device" --filter 'bundleIdentifier == "com.mcpemails.staging"' --json-output apps.json >/dev/null
[[ $(plutil -extract result.apps.0.bundleVersion raw apps.json) == "$build" ]]
export GEM_HOME="$(brew --prefix cocoapods)/libexec"
export PATH="$(brew --prefix libpq)/bin:$PATH"
cp "$here/../project.rb" .
"$(brew --prefix ruby)/bin/ruby" project.rb
node "$here/event.mjs" preflight
shift 2
if [[ $# == 0 ]]; then set -- foreground peer schedule background expanded cold cold cold; fi
for mode in "$@"; do
  case "$mode" in foreground|peer|schedule|background|expanded|cold) ;; *) exit 2;; esac
  subject="UX-$(uuidgen)"
  echo "let mode = \"$mode\", subject = \"$subject\"" > StagingUITests.swift
  cat "$here/Exercise.swift" >> StagingUITests.swift
  : > test.log
  xcodebuild -project StagingUITests.xcodeproj -scheme StagingUITests -destination "platform=iOS,id=$device" -derivedDataPath "$work/build" -parallel-testing-enabled NO -collect-test-diagnostics never test >test.log 2>&1 &
  pid=$!
  for ((i=0;i<180;i++)); do
    if grep -q '^UX_TRIGGER' test.log; then
      node "$here/event.mjs" seed "$subject" "$mode" || { wait "$pid" || true; exit 1; }
      break
    fi
    kill -0 "$pid" 2>/dev/null || break
    sleep 1
  done
  if [[ "$mode" == peer ]]; then
    for ((i=0;i<90;i++)); do
      if grep -q '^UX_PEER' test.log; then
        node "$here/event.mjs" withdraw || { wait "$pid" || true; exit 1; }
        break
      fi
      kill -0 "$pid" 2>/dev/null || break
      sleep 1
    done
  fi
  result=0
  wait "$pid" || result=$?
  grep '^UX_' test.log || true
  [[ $result == 0 && -f pending ]]
  grep -q "^UX_COMPLETE $mode" test.log
  node "$here/event.mjs" "$mode"
done
