#!/usr/bin/env bash
# Called by proofs/run.sh with its pinned mail image and reviewed Migadu
# targets. For a no-egress local rehearsal pass --rehearse instead of targets.
set -euo pipefail
umask 077
image=${1:?mail image}
targets=${2:?reviewed destinations or --rehearse}
[[ $# == 2 && $image =~ ^sha256:[0-9a-f]{64}$ && -z ${DOCKER_HOST:-} ]]
[[ $(docker context inspect --format '{{.Endpoints.docker.Host}}') == unix:* ]]
if [[ $targets != --rehearse ]]; then
  [[ $(hostname) == eu-core-staging && $(id -un) == deploy && $HOME == /srv/eu/deploy ]]
  [[ $targets == *:993,* && $targets == *:465,* && $targets =~ ^[0-9.,:]+$ && ! -t 0 ]]
fi
here=$(cd "$(dirname "$0")" && pwd)
cd "$here/.."
src=$(cd ../.. && pwd)/supabase/functions
base=$(mktemp -d "$HOME/eu-durable.XXXXXXXX")
state=$base/state
mkdir "$base/handoff"
project=""
dc() {
  env -i HOME="$HOME" PATH="$PATH" timeout 90 docker compose --env-file "$state/compose.env" -f compose.yml "$@" </dev/null
}
cleanup() {
  local status=$?
  trap - EXIT
  if [[ $project =~ ^eustack[0-9a-f]{12}$ ]]; then
    for role in write dispatch receipt; do
      timeout 15 docker container stop -t 1 "$project-$role" >/dev/null 2>&1 || true
    done
    dc --profile migrate down --volumes >"$base/cleanup.log" 2>&1 || {
      echo "Check cleanup of disposable project $project" >&2; exit 1;
    }
  fi
  [[ $base == "$HOME"/eu-durable.???????? && -d $base && ! -L $base ]] && find "$base" -depth -delete
  exit "$status"
}
trap cleanup EXIT
trap 'exit 1' INT TERM HUP
timeout 45 ./stack init "$state" </dev/null
project=$(sed -n 's/^COMPOSE_PROJECT_NAME=//p' "$state/compose.env")
[[ $project =~ ^eustack[0-9a-f]{12}$ ]]
timeout 180 ./stack prepare "$state" </dev/null >"$base/setup.log" 2>&1
dc up -d --no-build --pull never --wait --wait-timeout 60 gateway >>"$base/setup.log" 2>&1
network=${project}_core
[[ $(docker network inspect "$network" --format '{{.Internal}}') == true ]]
limits=(--rm --pull never --read-only --log-driver=none --cap-drop ALL --security-opt no-new-privileges:true
  --user "$(id -u):$(id -g)" --pids-limit 128 --cpus=2 --memory=768m
  -v "$src:/code/supabase/functions:ro" -v "$here:/code/self-host/eu-stack/provider:ro"
  -e DENO_NO_UPDATE_CHECK=1 -e OUTBOUND_RECIPIENT_ALLOWLIST=staging-b@mcpemails.com --entrypoint deno)
worker() {
  timeout 190 docker run "${limits[@]}" --name "$project-$1" --network "$network" \
    --env-file "$state/mail.env" -e MCP_SERVER_NO_LISTEN=1 -v "$base/handoff:/handoff" \
    "$image" run --cached-only --no-config --allow-env --allow-net=gateway:80 \
    --allow-read=/handoff --allow-write=/handoff /code/self-host/eu-stack/provider/durable.ts "$1" </dev/null
}
worker write
# Recreate the DB and gateway containers against the same disposable volume.
dc down >>"$base/setup.log" 2>&1
dc up -d --no-build --pull never --wait --wait-timeout 60 gateway >>"$base/setup.log" 2>&1
[[ $(docker network inspect "$network" --format '{{.Internal}}') == true ]]
worker dispatch &
pid=$!
for _ in {1..90}; do
  [[ -f $base/handoff/request ]] && break
  kill -0 "$pid"
  sleep 0.5
done
[[ -f $base/handoff/request && ! -L $base/handoff/request && ! -e $base/handoff/ack ]]
opts=(--network none -e STAGING_DELIVERY=offline)
net=()
if [[ $targets != --rehearse ]]; then
  opts=(-i --network bridge -e STAGING_DELIVERY=staging-b-self)
  net=(--allow-net="$targets")
fi
# This is the only process with provider credentials. It sees neither the
# queue nor the DB keys and mounts just the generated message read-only.
timeout 145 docker run "${limits[@]}" --name "$project-receipt" "${opts[@]}" \
  -v "$base/handoff/request:/handoff/request:ro" "$image" run --cached-only --no-config \
  --allow-env --allow-read=/handoff/request ${net[@]+"${net[@]}"} /code/self-host/eu-stack/provider/durable-deliver.ts
printf verified >"$base/handoff/result"
mv "$base/handoff/result" "$base/handoff/ack"
wait "$pid"
