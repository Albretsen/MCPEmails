#!/usr/bin/env bash
# Test the real ingress config with a local-only profile and socket fixture.
set -euo pipefail
umask 077
cd "$(dirname "$0")"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
../../ingress/issue "$tmp/mtls" >/dev/null 2>&1
sed -e 's/set \$web eu-web;/set $web 127.0.0.1;/' -e '$d' ../../ingress/tls.conf > "$tmp/test.conf"
cat >> "$tmp/test.conf" <<'MOCK'
  server {
    listen 127.0.0.1:3000;
    location = /api/user/profile {
      if ($request_method != GET) { return 405; }
      if ($http_cookie != "session=test") { return 401; }
      return 200 "profile";
    }
    location / {
      default_type text/html;
      return 200 "<html><body>Dashboard</body></html>";
    }
  }
  server {
    listen unix:/run/eu-oauth/dashboard.sock;
    if ($http_cookie != "") { return 403; }
    if ($http_authorization != "") { return 403; }
    if ($http_host != eu-staging.mcpemails.com) { return 403; }
    location = /eu-provider-link.js { return 200 "script"; }
    location / {
      if ($http_x_eu_authenticated != 1) { return 403; }
      return 200 "private";
    }
  }
}
MOCK
docker run --pull never --rm --network none -i --entrypoint sh \
  -v "$tmp:/proof:ro" -v "$tmp/mtls/server:/tls:ro" --tmpfs /run/eu-oauth nginx:1.28-alpine -es <<'CHECK'
nginx -c /proof/test.conf
name=eu-staging.mcpemails.com
request() {
  curl -fsS --noproxy '*' --connect-to "$name:443:127.0.0.1:8443" \
    --cacert /tls/ca.crt --cert /proof/mtls/operator.crt --key /proof/mtls/operator.key "$@"
}
expect() {
  code=$1
  path=$2
  shift 2
  actual=$(request -s -o /dev/null -w '%{http_code}' "https://$name$path" "$@" 2>/dev/null || true)
  [ "$code" = "$actual" ] || { echo "$path expected $code, received $actual"; exit 1; }
}
for route in login dashboard dashboard/inboxes; do
  request "https://$name/$route" | grep -q '/eu-provider-link.js'
done
expect 200 /eu-provider-link.js
expect 404 /_eu_profile
expect 403 /api/eu/outlook/send
expect 403 /auth/gmail
for route in /api/eu/accounts /dashboard/providers; do
  expect 401 "$route" -H 'X-EU-Authenticated: 1'
  expect 401 "$route" -b 'session=wrong'
  expect 200 "$route" -b 'session=test' -H 'Authorization: no-forward'
done
for route in /api/eu/gmail/refresh /api/eu/outlook/disconnect; do
  expect 405 "$route"
  expect 403 "$route" -X POST -b 'session=test'
  expect 403 "$route" -X POST -H "Origin: https://$name" -b 'session=test'
  expect 401 "$route" -X POST -H "Origin: https://$name" -H 'X-EU-Action: 1'
  expect 200 "$route" -X POST -H "Origin: https://$name" -H 'X-EU-Action: 1' -b 'session=test'
done
echo 'mTLS dashboard ingress checks passed.'
CHECK
