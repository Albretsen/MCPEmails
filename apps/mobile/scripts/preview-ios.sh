#!/bin/zsh
# Open the installed iPhone simulator development build. Never replace another listener.
set -e
cd "${0:A:h}/.."
fail() { print -u2 -- "$*"; exit 1; }
if [[ -f "$HOME/.config/mobile-agent/env.zsh" ]]; then
  source "$HOME/.config/mobile-agent/env.zsh"
fi
if ! command -v node >/dev/null || [[ "$(node -p 'process.versions.node.split(".")[0]')" != 24 ]]; then
  node_bins=("$HOME"/.nvm/versions/node/v24.*/bin(Nn))
  (( $#node_bins )) || fail "Activate Node 24 first."
  export PATH="$node_bins[-1]:$PATH"
fi
[[ -x ../../node_modules/.bin/expo ]] || fail "Run npm ci from the repository root first."
udid=${SIMULATOR_UDID:-$(xcrun simctl list devices available -j | node -e '
const list = JSON.parse(require("fs").readFileSync(0)).devices;
console.log(Object.values(list).flat().find(d => d.name === "iPhone 17")?.udid ?? "");
')}
[[ -n "$udid" ]] || fail "Set SIMULATOR_UDID to the desired installed iPhone simulator."
listeners() { lsof -nP -tiTCP:"$1" -sTCP:LISTEN || true; }
for pid in $(listeners 8087); do
  lsof -a -p "$pid" -d cwd -Fn | grep -Fxq "n$PWD" || fail "Port 8087 belongs to another project."
done
# Only the fictional fixture needs Docker. Staging is opt-in per checkout.
unset EXPO_PUBLIC_AUTH_ENV EXPO_PUBLIC_STAGING_PROJECT_REF EXPO_PUBLIC_SUPABASE_URL EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY
if [[ -f .env.local ]] && grep -qx 'EXPO_PUBLIC_AUTH_ENV=staging' .env.local; then
  node scripts/verify-staging.mjs || fail "Check the staging configuration before opening the app."
  print "Using staging sign-in."
elif [[ -f .env.local ]] && grep -qx 'EXPO_PUBLIC_AUTH_ENV=fixture' .env.local; then
  if ! docker info >/dev/null 2>&1; then
    [[ "$(docker context show)" == "desktop-linux" ]] || fail "Start your local Docker runtime first."
    open -a Docker
    for attempt in {1..60}; do
      docker info >/dev/null 2>&1 && break
      sleep 1
    done
    docker info >/dev/null 2>&1 || fail "Check Docker Desktop startup."
  fi
  auth_dir=$(docker ps -a --filter label=com.docker.compose.project=mcpemails-mobile-auth \
    --filter label=com.docker.compose.service=auth --format '{{.Label "com.docker.compose.project.working_dir"}}')
  [[ -z "$auth_dir" || "$auth_dir" == "$PWD/tests" ]] || fail "A different checkout owns the auth containers."
  if [[ -n "$(listeners 55471)" ]]; then
    docker ps --filter label=com.docker.compose.project=mcpemails-mobile-auth \
      --filter label=com.docker.compose.service=auth --format '{{.Ports}}' | grep -Fq '127.0.0.1:55471->9999/tcp' \
      || fail "Another service uses port 55471."
  else
    sh tests/auth-local.sh
  fi
  curl -fsS --max-time 4 http://127.0.0.1:55471/health | grep -q GoTrue || fail "Local auth is unavailable."
else
  fail "Configure apps/mobile/.env.local as described in docs/mobile/native.md."
fi
if [[ -z "$(listeners 8087)" ]]; then
  mkdir -p .expo
  nohup ../../node_modules/.bin/expo start --dev-client --localhost --port 8087 </dev/null >.expo/preview.log 2>&1 &
  metro_pid=$!
  for attempt in {1..60}; do
    kill -0 "$metro_pid" 2>/dev/null || fail "Metro exited. See apps/mobile/.expo/preview.log"
    curl -fs --max-time 1 http://127.0.0.1:8087/status >/dev/null && break
    sleep 1
  done
  print "Started Metro (PID $metro_pid)."
fi
url=$(curl -fsS --max-time 15 'http://127.0.0.1:8087/_expo/open?platform=ios' | node -e '
const info = JSON.parse(require("fs").readFileSync(0));
// Expo generates the same dev-client scheme for both installed builds.
const launch = new URL(info.url);
if (info.appId !== "com.mcpemails.staging" || launch.searchParams.get("__expo_url") !== "http://127.0.0.1:8087") process.exit(1);
launch.protocol = info.appId + ":";
if (launch.protocol !== "com.mcpemails.staging:") process.exit(1);
console.log(launch.href);
') || fail "Check that port 8087 serves this development build."
[[ "$1" != "--check" ]] || exit 0
xcrun simctl bootstatus "$udid" -b
xcrun simctl get_app_container "$udid" com.mcpemails.staging >/dev/null 2>&1 \
  || fail "Install the iOS development build first. See docs/mobile/native.md."
developer_dir=${DEVELOPER_DIR:-$(xcode-select -p)}
if [[ -d "$developer_dir/../Applications/DeviceHub.app" ]]; then
  open "$developer_dir/../Applications/DeviceHub.app" --args -CurrentDeviceUDID "$udid"
else
  open -a Simulator --args -CurrentDeviceUDID "$udid"
fi
xcrun simctl openurl "$udid" "$url"
