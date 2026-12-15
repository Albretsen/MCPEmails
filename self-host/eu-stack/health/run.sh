#!/usr/bin/env bash
# Only the fixed status labels emitted here reach the system journal.
set -euo pipefail
umask 077
phase=configuration
trap 'rc=$?; if (( rc )); then echo "FAIL EU staging mailbox health ($phase)"; fi' EXIT
exec 2>/dev/null
[[ $# == 1 && $1 =~ ^[0-9a-f]{40}$ && $PWD == "/srv/eu/mail-health/$1" ]]
[[ $(hostname) == eu-core-staging && $(id -un) == deploy ]]
[[ $(findmnt -n -o SOURCE -T /srv/eu) == /dev/mapper/eu_stage ]]
exec 9<../lock
flock -n 9
secret=${CREDENTIALS_DIRECTORY:?}/staging-b
[[ -s $secret && $(stat -c %s "$secret") -le 512 ]]
phase=integrity
sha256sum --check --strict --quiet MANIFEST >/dev/null
image=$(cat IMAGE)
[[ $image =~ ^sha256:[0-9a-f]{64}$ ]]
# Resolve and validate both hostnames before submitting any credential.
destinations() {
  local server=$1 addr targets=""
  while read -r addr; do
    case "$server:$addr" in
      smtp.migadu.com:141.94.97.118|smtp.migadu.com:51.210.223.36|smtp.migadu.com:57.128.22.240) targets="${targets:+$targets,}$addr:465" ;;
      imap.migadu.com:51.210.3.20|imap.migadu.com:51.210.3.23|imap.migadu.com:54.38.178.38) targets="${targets:+$targets,}$addr:993" ;;
      *) return 1 ;;
    esac
  done < <(getent ahostsv4 "$server" | awk '{print $1}' | sort -u)
  [[ -n $targets ]] || return 1
  printf '%s,185.12.64.1:53,185.12.64.2:53' "$targets"
}
phase=destinations
imap=$(destinations imap.migadu.com)
smtp=$(destinations smtp.migadu.com)
probe() {
  local script=$1 targets=$2 label=$3
  # Pin the local Docker socket and ignore the operator's Docker settings.
  timeout --kill-after=10 115 env -i PATH=/usr/bin:/bin HOME=/tmp \
    docker --host unix:///var/run/docker.sock run --rm -i --pull never \
    --user "$(id -u):$(id -g)" --network bridge --log-driver=none --read-only \
    --cap-drop ALL --security-opt no-new-privileges:true --memory=768m \
    --ulimit core=0 --pids-limit 128 --cpus=2 -e DENO_NO_UPDATE_CHECK=1 \
    -v "$PWD/supabase/functions:/code/supabase/functions:ro" \
    -v "$PWD/$script:/code/$script:ro" --entrypoint deno "$image" \
    run --cached-only --no-config --allow-env --allow-net="$targets" "/code/$script" \
    <"$secret" | grep -Fx "$label" >/dev/null
}
phase=imap
probe self-host/eu-stack/provider/read.ts "$imap" 'PASS Migadu application search, read and attachment digest'
echo 'PASS EU staging IMAP read and attachment digest'
phase=smtp
probe self-host/eu-stack/proofs/smtp.ts "$smtp" 'PASS Migadu SMTP TLS, authentication and quit without delivery'
echo 'PASS EU staging SMTP authentication and QUIT'
