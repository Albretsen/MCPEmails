#!/bin/bash
# On-demand AXe replay. Only run on a dedicated iOS simulator at Attention.
set -euo pipefail
: "${LAB:?Use the LAB path from start.sh}"
: "${UDID:?Supply the dedicated simulator UDID}"
axe=${AXE:-$HOME/.local/share/mobile-agent/node_modules/mobilebuildmcp/bundled/axe}
test -f "$LAB/mode"
xcrun simctl get_app_container "$UDID" com.mcpemails.staging app >/dev/null
screen() { "$axe" describe-ui --udid "$UDID"; }
wait_for() {
  for ((i=0; i<12; i++)); do
    if grep -Fq "$1" <<<"$(screen)"; then return; fi
    sleep 0.6
  done
  echo "Missing $1. Inspect the simulator before continuing." >&2
  exit 1
}
tap() { "$axe" tap --tap-style physical --udid "$UDID" --id "$1"; sleep 0.7; }
mode() { echo "$1" >"$LAB/mode"; }
capture() { xcrun simctl io "$UDID" screenshot "$LAB/$1.png"; }
wait_for mobile@fixture.invalid
wait_for attention-failed-0
mode online
sleep 2
tap attention-failed-0
mode reset
wait_for approval-notification
tap approval-notification
wait_for edit-draft
tap edit-draft
mode stale
wait_for request-close
capture changed
tap request-close
wait_for open-settings
capture returned
mode online
tap open-settings
tap settings-notifications
tap settings-mailbox-0
tap show-details
tap quiet-hours
tap BackButton
tap settings-mailbox-0
wait_for 22:00
capture persisted
mode fail
tap show-details
wait_for 'Check web notifications'
capture failed
mode offline
sleep 3
capture paused
mode online
"$axe" tap --tap-style physical --udid "$UDID" --label OK
sleep 7
capture restored
echo "Review screenshots and PATCH counts in $LAB."
