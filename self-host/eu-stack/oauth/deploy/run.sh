#!/usr/bin/env bash
set -euo pipefail
[[ $# == 1 && $1 =~ ^[0-9a-f]{40}$ && $PWD == "/srv/eu/mail-oauth/$1" ]]
[[ $(hostname) == eu-core-staging && $(id -un) == deploy ]]
[[ $(findmnt -n -o SOURCE -T /srv/eu) == /dev/mapper/eu_stage ]]
sha256sum --check --strict --quiet MANIFEST >/dev/null
# One writer even if two service revisions are accidentally requested.
exec flock -n -F ../run/worker.lock env -i PATH=/usr/bin:/bin \
  CREDENTIALS_DIRECTORY="${CREDENTIALS_DIRECTORY:?}" \
  /srv/eu/deploy/bin/node self-host/eu-stack/oauth/deploy/server.mjs
