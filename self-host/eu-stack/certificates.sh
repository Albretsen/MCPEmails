#!/usr/bin/env bash
set -euo pipefail
umask 077
state=${1:?private state created by stack}
openssl req -x509 -newkey rsa:3072 -nodes -days 30 -subj '/CN=Synthetic EU staging only' \
  -keyout "$state/ca.key" -out "$state/ca.crt" >/dev/null 2>&1
for leaf in front fixture; do
  cn=localhost
  [[ $leaf = fixture ]] && cn=fixture.invalid
  path="$state/certs/$leaf"
  openssl req -new -newkey rsa:2048 -nodes -subj "/CN=$cn" -keyout "$path/$leaf.key" -out "$state/request.csr" >/dev/null 2>&1
  printf 'subjectAltName=DNS:%s\nextendedKeyUsage=serverAuth\n' "$cn" > "$state/ext"
  openssl x509 -req -days 21 -CA "$state/ca.crt" -CAkey "$state/ca.key" -CAcreateserial \
    -in "$state/request.csr" -extfile "$state/ext" -out "$path/$leaf.crt" >/dev/null 2>&1
done
cp "$state/ca.crt" "$path/ca.crt"
openssl pkcs12 -export -inkey "$path/fixture.key" -in "$path/fixture.crt" \
  -name fixture -out "$path/fixture.p12" -passout env:FIXTURE_PASSWORD
rm "$state"/{request.csr,ext,ca.key,ca.srl} "$path/fixture.key"
