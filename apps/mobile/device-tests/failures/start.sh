#!/bin/bash
# Launch a local fixture and Metro from an isolated snapshot of HEAD.
set -euo pipefail
cd "$(dirname "$0")/../../../.."
repo=$PWD
deps=${DEPS_ROOT:-$repo}
test -x "$deps/node_modules/.bin/expo" && test -d "$deps/apps/mobile/node_modules" || {
  echo "Set DEPS_ROOT to an absolute repo path with npm dependencies installed." >&2
  exit 1
}
for port in 8197 55473; do
  if lsof -nP -iTCP:"$port" -sTCP:LISTEN >/dev/null; then echo "Port $port is busy." >&2; exit 1; fi
done
lab=$(mktemp -d /tmp/mcp-faults.XXXXXX)
echo "LAB=$lab"
git archive HEAD apps/mobile package.json apps/web/components/dashboard/clientLogos.js \
  apps/web/src/lib/clients/{install-links,custom-setup,mcp-url}.mjs \
  apps/web/src/lib/{onboarding/connect-steps,acquisition-device}.mjs | tar -x -C "$lab"
ln -s "$deps/node_modules" "$lab/node_modules"
cd "$lab/apps/mobile"
ln -s "$deps/apps/mobile/node_modules" node_modules
# Only the temporary simulator transport gets the hosted recovery endpoint.
node <<'JS'
const fs = require('node:fs');
const p = 'src/auth/fixtureClient.ts';
const original = fs.readFileSync(p,'utf8');
const probe = "!paths.has(method + ' ' + path)";
if (!original.includes(probe)) throw Error("Recheck fixture transport before running.");
fs.writeFileSync(p, original.replace(probe, "(!(method === 'PATCH' && path === '/settings') && " + probe + ")"));
JS
cat >metro.config.js <<'JS'
const config = require('expo/metro-config').getDefaultConfig(__dirname);
config.watchFolders.push(...['../../node_modules','node_modules'].map(p => require('fs').realpathSync(p)));
module.exports = config;
JS
export EXPO_PUBLIC_AUTH_ENV=staging EXPO_PUBLIC_STAGING_PROJECT_REF=eustaging
export EXPO_PUBLIC_SUPABASE_URL=https://staging.mcpemails.com EXPO_PUBLIC_TEST_SIGN_IN=enabled
export CI=1 EXPO_OFFLINE=1
echo online >"$lab/mode"
node "$repo/apps/mobile/device-tests/failures/lab.mjs" "$lab/mode" >"$lab/server.log" 2>&1 &
server=$!
trap 'kill "$server" 2>/dev/null || true' EXIT
sleep 1
kill -0 "$server"
../../node_modules/.bin/expo start --dev-client --localhost --port 8197 --max-workers 2
