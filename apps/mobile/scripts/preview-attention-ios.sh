#!/bin/zsh
# Load fictional Attention data in the installed development app. Do not
# terminate the app, revoke a session or write any account state.
set -e
cd "${0:A:h}/.."
scenario=${1:-populated}
case "$scenario" in
  welcome|populated|clear|walkthrough|offline|error|loading|ask|ask-one|ask-mixed|ask-locked|ask-paused|ask-fail|held|held-expiring|held-changing|workspaces) ;;
  drafts|drafts/clear|drafts/loading|drafts/error) ;;
  *) print -u2 -- "Choose welcome, populated, clear, walkthrough, offline, error, loading, ask, ask-one, ask-mixed, ask-locked, ask-paused, ask-fail, held, held-expiring, held-changing, workspaces, drafts, drafts/clear, drafts/loading or drafts/error."; exit 2 ;;
esac
if ! grep -qx 'EXPO_PUBLIC_AUTH_ENV=staging' .env.local 2>/dev/null; then
  print -u2 -- "Configure the staging development build as documented in docs/mobile/native.md."
  exit 1
fi
if [[ -z "$SIMULATOR_UDID" ]]; then
  export SIMULATOR_UDID=$(xcrun simctl list devices available | sed -nE 's/^ +iPhone 17 \(([A-F0-9-]+)\).*/\1/p' | head -1)
fi
[[ -n "$SIMULATOR_UDID" ]] || { print -u2 -- "Set SIMULATOR_UDID to an installed iPhone simulator."; exit 1; }
scripts/preview-ios.sh --check
xcrun simctl bootstatus "$SIMULATOR_UDID" -b
xcrun simctl get_app_container "$SIMULATOR_UDID" com.mcpemails.staging >/dev/null 2>&1 || {
  print -u2 -- "Install the staging development build first. See docs/mobile/native.md."
  exit 1
}
developer_dir=${DEVELOPER_DIR:-$(xcode-select -p)}
if [[ -d "$developer_dir/../Applications/DeviceHub.app" ]]; then
  open "$developer_dir/../Applications/DeviceHub.app" --args -CurrentDeviceUDID "$SIMULATOR_UDID"
else
  open -a Simulator --args -CurrentDeviceUDID "$SIMULATOR_UDID"
fi
# A cold dev client keeps an external URL pending until a Metro project is
# selected. Queue the exact preview path first so auth never needs to run.
preview="com.mcpemails.staging://preview/attention/$scenario"
if [[ "$scenario" == welcome ]]; then
  preview="com.mcpemails.staging://preview/welcome"
elif [[ "$scenario" == drafts* ]]; then
  preview="com.mcpemails.staging://preview/$scenario"
fi
xcrun simctl openurl "$SIMULATOR_UDID" "$preview"
device=$(xcrun simctl list devices booted | awk -v id="$SIMULATOR_UDID" 'index($0, id) { sub(/^ +/, ""); print substr($0, 1, index($0, id) - 3); exit }')
attention_connected() {
  curl -fsS --max-time 2 http://127.0.0.1:8087/json/list | grep -Fq "com.mcpemails.staging ($device)"
}
# A running app receives the plain URL directly. Do not reload its session.
if ! attention_connected; then
  sleep .5
  launch='__expo_url=http%3A%2F%2F127.0.0.1%3A8087&__expo_disable_fab=1&__expo_disable_auto_launch=1&__expo_disable_onboarding=1'
  xcrun simctl openurl "$SIMULATOR_UDID" "$preview?$launch"
  for attempt in {1..60}; do
    if attention_connected; then
      # Some client versions consume the pending URL while attaching.
      sleep 1
      xcrun simctl openurl "$SIMULATOR_UDID" "$preview"
      exit 0
    fi
    sleep .5
  done
  print -u2 -- "The iPhone did not connect to Metro on port 8087."
  exit 1
fi
