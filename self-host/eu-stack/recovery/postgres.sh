#!/bin/sh
# Executed in the dedicated staging Postgres container. No TCP replication.
set -eu
umask 077
hba=/etc/postgresql/pg_hba.conf
rule="local replication supabase_admin scram-sha-256 # eu-hot-backup"
test -f "$hba"
test "$PGDATA" = /var/lib/postgresql/data
reload() {
  psql -XAtq -U supabase_admin -d postgres -v ON_ERROR_STOP=1 -c 'select pg_reload_conf()' | grep -qx t
}
tmp=$(mktemp -d)
grep -Fvx "$rule" "$hba" > "$tmp/original"
{ cat "$tmp/original"; printf '%s\n' "$rule"; } > "$tmp/with-rule"
cleanup() {
  if cmp -s "$tmp/with-rule" "$hba"; then
    cat "$tmp/original" > "$hba"
  else
    echo "HBA changed concurrently. Inspect staging backup rule." >&2
    return 1
  fi
  rm "$tmp/original" "$tmp/with-rule"
  rmdir "$tmp"
  reload
}
trap cleanup EXIT
cat "$tmp/with-rule" > "$hba"
reload
sleep 1
PGPASSWORD="$POSTGRES_PASSWORD" pg_basebackup -w -h /run/postgresql -U supabase_admin \
  -D - -Ft -Xfetch -c fast --no-manifest
