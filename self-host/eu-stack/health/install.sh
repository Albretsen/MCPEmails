#!/usr/bin/env bash
# Read the reviewed, checksum-pinned git archive on stdin. Supply the
# credential separately with systemd-creds, never to this installer.
set -euo pipefail
umask 077
[[ $EUID == 0 && $# == 3 && $(hostname) == eu-core-staging ]]
sha=$1 image=$2 digest=$3
[[ $sha =~ ^[0-9a-f]{40}$ && $image =~ ^sha256:[0-9a-f]{64}$ && $digest =~ ^[0-9a-f]{64}$ ]]
[[ $(findmnt -n -o SOURCE -T /srv/eu) == /dev/mapper/eu_stage ]]
[[ $(docker --host unix:///var/run/docker.sock image inspect --format '{{.Id}}' "$image") == "$image" ]]
base=/srv/eu/mail-health
[[ ! -L $base && ! -e $base/$sha ]]
install -d -o root -g deploy -m 0750 "$base"
touch "$base/lock"
chown root:deploy "$base/lock"
chmod 0440 "$base/lock"
tmp=$(mktemp -d "$base/.verify.XXXXXXXX")
trap 'find "$tmp" -depth -delete' EXIT
cat > "$tmp/release.tar"
echo "$digest  $tmp/release.tar" | sha256sum --check --strict --quiet
mkdir "$tmp/source"
cd "$tmp/source"
tar --no-same-owner --no-same-permissions -xf "$tmp/release.tar"
[[ -z $(find . ! -type d ! -type f -print -quit) ]]
health=self-host/eu-stack/health
[[ -f $health/run.sh && -f self-host/eu-stack/provider/read.ts && -f self-host/eu-stack/proofs/smtp.ts ]]
# Shared templates change only as an explicit operator action, so staging
# another release cannot silently switch existing timers to a new service.
for ext in service timer; do
  unit=eu-mail-health@.$ext
  if [[ -e /etc/systemd/system/$unit ]]; then
    cmp "$health/$unit" "/etc/systemd/system/$unit"
  else
    install -o root -g root -m 0644 "$health/$unit" /etc/systemd/system/
  fi
done
printf '%s\n' "$image" >IMAGE
find . -type f -print0 | LC_ALL=C sort -z | xargs -0 sha256sum > "$tmp/MANIFEST"
mv "$tmp/MANIFEST" .
chown -R root:deploy .
find . -type f -exec chmod 0440 {} +
find . -type d -exec chmod 0550 {} +
mv -T "$tmp/source" "$base/$sha"
cd "$base"
systemctl daemon-reload
systemd-analyze verify "eu-mail-health@$sha.service" "eu-mail-health@$sha.timer"
echo "Installed $sha. Timer remains disabled until the initial check passes."
