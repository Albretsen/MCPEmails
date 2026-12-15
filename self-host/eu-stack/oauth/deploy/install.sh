#!/usr/bin/env bash
# Read the reviewed git archive on stdin, never the grant credentials.
set -euo pipefail
umask 077
[[ $EUID == 0 && $# == 2 && $(hostname) == eu-core-staging ]]
sha=$1 digest=$2
[[ $sha =~ ^[0-9a-f]{40}$ && $digest =~ ^[0-9a-f]{64}$ ]]
[[ $(findmnt -n -o SOURCE -T /srv/eu) == /dev/mapper/eu_stage ]]
base=/srv/eu/mail-oauth
[[ ! -L $base && ! -e $base/$sha ]]
if [[ ! -d $base ]]; then
  install -d -o root -g deploy -m 0750 "$base"
fi
[[ $(stat -c %U:%G:%a "$base") == root:deploy:750 ]]
for dir in state run; do
  [[ ! -L $base/$dir ]]
  [[ -d $base/$dir ]] || install -d -o root -g root -m 0700 "$base/$dir"
done
tmp=$(mktemp -d "$base/.verify.XXXXXXXX")
trap 'find "$tmp" -depth -delete' EXIT
cat > "$tmp/release.tar"
echo "$digest  $tmp/release.tar" | sha256sum --check --strict --quiet
mkdir "$tmp/source"
cd "$tmp/source"
tar --no-same-owner --no-same-permissions -xf "$tmp/release.tar"
[[ -z $(find . ! -type d ! -type f -print -quit) ]]
oauth=self-host/eu-stack/oauth
for path in deploy/run.sh deploy/server.mjs deploy/routes.mjs live/verify.mjs persistent/accounts.mjs dashboard/page.mjs; do
  [[ -f $oauth/$path ]]
done
unit=eu-mail-oauth@.service
if [[ -e /etc/systemd/system/$unit ]]; then
  cmp "$oauth/deploy/$unit" "/etc/systemd/system/$unit"
else
  install -o root -g root -m 0644 "$oauth/deploy/$unit" /etc/systemd/system/
fi
find . -type f -print0 | LC_ALL=C sort -z | xargs -0 sha256sum > "$tmp/MANIFEST"
mv "$tmp/MANIFEST" .
chown -R root:deploy .
find . -type f -exec chmod 0440 {} +
find . -type d -exec chmod 0550 {} +
mv -T "$tmp/source" "$base/$sha"
cd "$base"
systemctl daemon-reload
systemd-analyze verify "eu-mail-oauth@$sha.service"
echo "Installed $sha. Provision encrypted credentials before starting."
