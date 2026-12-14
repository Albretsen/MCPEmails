#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(dirname "$0")"
case "${1:-}" in
  --synthetic)
    site=local-test
    addr=127.0.0.1
    host=localhost
    port=$(( 31000 + RANDOM % 20000 ))
    ;;
  --germany)
    read -r site addr < <(node site.mjs --germany)
    host=eu-core-staging.mcpemails.com
    port=443
    ;;
  *) echo 'Disabled. Use --synthetic to run a local test.'; exit 2 ;;
esac
[[ -z ${DOCKER_HOST:-} && $(env -i HOME="$HOME" PATH="$PATH" docker context inspect --format '{{.Endpoints.docker.Host}}') = unix:* ]] || { echo 'Local Docker required'; exit 1; }
state=$(mktemp -d)
name="eu-fixture-$(openssl rand -hex 6)"
dc() {
  env -i HOME="$HOME" PATH="$PATH" docker compose -p "$name" --env-file "$state/env" -f compose.yml --profile synthetic "$@"
}
cleanup() {
  if [[ -f $state/env ]]; then dc down -v --remove-orphans --rmi local >/dev/null 2>&1 || echo "Inspect $name cleanup"; fi
  rm -rf "$state"
}
trap cleanup EXIT
mkdir "$state/tls"
openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj '/CN=Local test CA' -keyout "$state/ca.key" -out "$state/tls/ca.crt" >/dev/null 2>&1
for leaf in server fixture; do
  cn=$host
  [[ $leaf = fixture ]] && cn=fixture.invalid
  openssl req -new -newkey rsa:2048 -nodes -subj "/CN=$cn" -keyout "$state/tls/$leaf.key" -out "$state/$leaf.csr" >/dev/null 2>&1
  echo "subjectAltName=DNS:$cn" > "$state/ext"
  openssl x509 -req -days 1 -CA "$state/tls/ca.crt" -CAkey "$state/ca.key" -CAcreateserial -in "$state/$leaf.csr" -extfile "$state/ext" -out "$state/tls/$leaf.crt" >/dev/null 2>&1
done
deno run --no-config --allow-env ../cli/mcpe.ts gen-secrets > "$state/env"
base="https://$host"
if [[ "$port" != 443 ]]; then base="$base:$port"; fi
cat >>"$state/env" <<VARS
RUN_UID=$(id -u)
RUN_GID=$(id -g)
BIND_ADDRESS=$addr
TLS_PORT=$port
BASE_URL=$base
EU_SITE=$site
TLS_PATH=$state/tls
FIXTURE_PASSWORD=$(openssl rand -hex 24)
VARS
dc up --build -d
cli(){ dc exec -T api deno run --cached-only --allow-net=gateway:80 --allow-env cli/mcpe.ts "$@"; }
for i in {1..20}; do
  if cli provision-inbox --email probe@fixture.invalid --imap-host fixture.invalid >/dev/null 2>"$state/err"; then break; fi
  if [[ $i = 20 ]]; then dc ps -a; echo 'Fixture provisioning failed';exit 1; fi
  sleep 1
done
cli create-key --scopes read:email --inbox probe@fixture.invalid --expires-days 1 | awk '/^    mcpe_/{print $1}' > "$state/key"
for i in {1..20}; do curl --noproxy "*" --cacert "$state/tls/ca.crt" -4 -s -o /dev/null --max-time 2 "https://$host:$port/api/mcp" && break; sleep 1; done
node verify.mjs "$state" "$port" "$host" "$site"
