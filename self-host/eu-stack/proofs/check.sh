#!/usr/bin/env bash
# Operator-side wrapper. Pipe only the dedicated staging password over pinned SSH.
set -euo pipefail
cd "$(dirname "$0")/../../.."
keys="$HOME/.config/mcpemails-staging/eu-core-staging"
host=$(cat "$keys/server.ip")
[[ "$host" =~ ^[0-9.]+$ ]]
release=eu-release
if [[ ${EU_PROOF_CANDIDATE:-} == 1 ]]; then
  release=eu-parity-$(git rev-parse HEAD)
  [[ $release =~ ^eu-parity-[0-9a-f]{40}$ && ${1:-} =~ ^(provider|smtp|deliver|schedule|durable)$ ]]
fi
case "${1:-}" in
  deliver|schedule|durable) [[ $# == 2 && $2 == --send-staging-b-to-self ]] || exit 2; mode=$1 ;;
  prepare|inference|migadu|smtp|invoice|provider) mode=$1 ;;
  *) echo "Expected prepare, inference, migadu, smtp, provider or invoice" >&2; exit 2 ;;
esac
remote() {
  ssh -T -F /dev/null -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes \
    -o ConnectTimeout=10 -o BatchMode=yes -o ForwardAgent=no -o UserKnownHostsFile="$keys/known_hosts" \
    -i "$keys/operator" "deploy@$host" "$@"
}
if [[ $mode =~ ^(provider|deliver|schedule|durable)$ || $release != eu-release ]]; then
  # Verify the reviewed release before piping a credential. Run with the
  # unmodified shared host guard from this tree, never the fixture import map.
  revision=$(git rev-parse HEAD)
  [[ $revision =~ ^[a-f0-9]{40}$ ]]
  paths=(supabase/functions self-host/eu-stack/{provider,proofs/run.sh,proofs/smtp.ts} deno.lock)
  if [[ $mode == durable ]]; then paths+=(self-host/eu-stack self-host/cli supabase/migrations); fi
  git diff --quiet HEAD -- "${paths[@]}"
  git ls-files --error-unmatch -z -- "${paths[@]}" | xargs -0 shasum -a 256 |
    remote "cd $release && test \"\$(cat REVISION)\" = '$revision' && sha256sum --check --strict --quiet"
fi
run() {
  remote "cd $release/self-host/eu-stack/proofs && bash run.sh $mode"
}
if [[ $mode == prepare || $mode == inference ]]; then
  run </dev/null
else
  node --input-type=module -e '
    import {readEnvFile, DEFAULT_STAGING_ENV, STAGING_SUPABASE_REF} from "./scripts/staging-lib.mjs";
    const env = readEnvFile(DEFAULT_STAGING_ENV);
    if (!env.STAGING_B_PASSWORD || env.SUPABASE_PROJECT_REF !== STAGING_SUPABASE_REF || process.stdout.isTTY) process.exit(1);
    process.stdout.write(env.STAGING_B_PASSWORD);
  ' | run
fi
