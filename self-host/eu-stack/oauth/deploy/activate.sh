#!/usr/bin/env bash
# Run the installed script from the reviewed release as root on German staging.
set -euo pipefail
umask 077
[[ $EUID == 0 && $(hostname) == eu-core-staging && $# == 3 ]]
sha=$1 previous=$2 node_hash=$3
[[ $sha =~ ^[0-9a-f]{40}$ && $previous =~ ^([0-9a-f]{40}|none)$ && $previous != "$sha" ]]
[[ $node_hash =~ ^[0-9a-f]{64}$ ]]
base=/srv/eu/mail-oauth
[[ $(findmnt -n -o SOURCE -T "$base") == /dev/mapper/eu_stage ]]
cd "$base/$sha"
sha256sum --check --strict --quiet MANIFEST >/dev/null
exec 8>"$base/activation.lock"
flock -n 8
unit=eu-mail-oauth@$sha.service
old=eu-mail-oauth@$previous.service
drop=/etc/systemd/system/$unit.d
[[ $(stat -c %U:%G:%a "$base") == root:deploy:750 ]]
for p in state run accounts.cred key.cred node; do [[ ! -L $base/$p ]]; done
for p in accounts key; do [[ $(stat -c %U:%a "$base/$p.cred") == root:600 ]]; done
if [[ $previous != none ]]; then
  systemctl is-active --quiet "$old"
  systemctl is-enabled --quiet "$old"
else
  [[ -z $(ls -A "$base/state") && -z $(ls -A "$base/run") ]]
fi
if ! id eu-grants >/dev/null 2>&1; then
  useradd --system --user-group --no-create-home --home-dir /nonexistent --shell /usr/sbin/nologin eu-grants
fi
[[ $(id -Gn eu-grants) == eu-grants && $(id -u eu-grants) != 0 ]]
[[ $(getent passwd eu-grants | cut -d: -f6-) == /nonexistent:/usr/sbin/nologin ]]
if [[ ! -e $base/node ]]; then
  tmp=$(mktemp "$base/.node.XXXXXXXX")
  trap 'rm -f "$tmp"' EXIT
  install -m 0550 -o root -g deploy /srv/eu/deploy/bin/node "$tmp"
  echo "$node_hash  $tmp" | sha256sum --check --strict --quiet
  mv -T "$tmp" "$base/node"
  trap - EXIT
fi
[[ $(stat -c %U:%G:%a "$base/node") == root:deploy:550 ]]
echo "$node_hash  $base/node" | sha256sum --check --strict --quiet
install -d -m 0755 "$drop"
install -m 0644 self-host/eu-stack/oauth/deploy/isolation.conf "$drop/20-isolation.conf"
systemctl daemon-reload
systemd-analyze verify "$unit"
[[ $(systemctl show "$unit" -p User --value) == eu-grants ]]
cd "$base"
prior=$(stat -c %U state)
[[ $prior == deploy || $prior == eu-grants || ( $prior == root && $previous == none ) ]]
change_owner() {
  local user=$1 file
  [[ ! -L state && ! -L run ]]
  if [[ -S run/dashboard.sock && ! -L run/dashboard.sock ]]; then unlink run/dashboard.sock; fi
  for file in state/*.grant run/worker.lock; do
    [[ -e $file || -L $file ]] || continue
    [[ -f $file && ! -L $file && $(stat -c %h "$file") == 1 ]]
    chown -h "$user:deploy" "$file"
  done
  chown -h "$user:deploy" state run
  chmod 0700 state run
  if [[ $user == eu-grants ]]; then chmod 0710 run; fi
}
rollback() {
  trap - EXIT
  systemctl stop "$unit"
  systemctl disable "$unit" || true
  change_owner "$prior"
  if [[ $previous != none ]]; then systemctl enable --now "$old"; fi
  echo "Activation failed. Check previous worker status." >&2
  exit 1
}
trap rollback EXIT
if [[ $previous != none ]]; then systemctl stop "$old"; fi
change_owner eu-grants
systemctl start "$unit"
for _ in {1..20}; do
  if [[ -S run/dashboard.sock ]]; then break; fi
  sleep 1
done
systemctl is-active --quiet "$unit"
[[ $(stat -c %U:%G:%a run/dashboard.sock) == eu-grants:deploy:660 ]]
# The API response contains operator identifiers. Never print or save it.
runuser -u deploy -- curl -fsS --max-time 4 --unix-socket "$base/run/dashboard.sock" \
  -H 'Host: eu-staging.mcpemails.com' -H 'X-EU-Authenticated: 1' http://localhost/api/eu/accounts >/dev/null
systemctl enable "$unit"
if [[ $previous != none ]]; then systemctl disable "$old"; fi
trap - EXIT
echo 'Isolated worker active. Verify provider timestamps separately.'
