#!/usr/bin/env bash
# Operator-side wrapper. Pipe only the dedicated staging password over pinned SSH.
set -euo pipefail
cd "$(dirname "$0")/../../.."
keys="$HOME/.config/mcpemails-staging/eu-core-staging"
host=$(cat "$keys/server.ip")
[[ "$host" =~ ^[0-9.]+$ ]]
case "${1:-}" in
  prepare|inference|migadu|smtp|invoice) mode=$1 ;;
  *) echo "Expected prepare, inference, migadu, smtp or invoice" >&2; exit 2 ;;
esac
remote() {
  ssh -T -F /dev/null -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes \
    -o BatchMode=yes -o ForwardAgent=no -o UserKnownHostsFile="$keys/known_hosts" \
    -i "$keys/operator" "deploy@$host" "$@"
}
run() {
  remote "cd eu-release/self-host/eu-stack/proofs && bash run.sh $mode"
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
