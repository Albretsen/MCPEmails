#!/bin/sh
# Standalone development instance. No project credentials, webhooks, or mail.
set -eu
cd "$(dirname "$0")"
umask 077
if [ ! -e .env.mobile-auth ]; then
  printf 'MOBILE_DB_PASSWORD=%s\nMOBILE_SIGNING_KEY=%s\n' \
    "$(openssl rand -hex 32)" "$(openssl rand -hex 32)" > .env.mobile-auth
fi
compose_auth() {
  docker compose --env-file .env.mobile-auth -f auth.compose.yaml "$@"
}
if [ "${1:-}" = stop ]; then
  compose_auth stop
  exit
fi
compose_auth up -d --wait database
compose_auth exec -T database psql -U postgres -v ON_ERROR_STOP=1 -c "CREATE SCHEMA IF NOT EXISTS auth"
compose_auth up -d auth
for attempt in $(seq 1 30); do
  if curl -fs http://127.0.0.1:55471/health >/dev/null; then
    echo 'Local Supabase Auth is ready on port 55471.'
    exit
  fi
  sleep 1
done
echo 'Local Supabase Auth did not become ready.' >&2
exit 1
