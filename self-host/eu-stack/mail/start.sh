#!/bin/sh
set -eu
[ "$SUPABASE_URL" = http://gateway ] && [ "$MCP_EU_CORE" = 1 ] && [ "$IMAP_PASSWORD" = "$FIXTURE_PASSWORD" ] || exit 1
deno run --cached-only --allow-net=gateway:80 --allow-env cli/mcpe.ts provision-inbox \
  --email probe@fixture.invalid --imap-host fixture.invalid --smtp-host fixture.invalid
exec deno run --cached-only --import-map=import-map.json --allow-env \
  --allow-net=0.0.0.0:8000,gateway:80,fixture.invalid:3993,fixture.invalid:3465 \
  --allow-read=/tls/ca.crt,/run/mcp.key server.ts
