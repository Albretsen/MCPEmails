# Public staging DNS

Use only for `staging.mcpemails.com` and `app-staging.mcpemails.com`.
The script expects the two original Vercel aliases. It refuses another
record type, conflicting records, a proxied entry, unexpected metadata or a
different alias. The API token needs DNS Edit on mcpemails.com. Provide the
zone ID explicitly to avoid needing zone-list access. Supply the token via
stdin from an approved secret source or an existing CLOUDFLARE_API_TOKEN
environment variable. Never pass the token as a command argument.
A Wrangler zone-read grant alone cannot edit DNS.

## Before cutover

Run these checks in the DNS helper directory with Python 3, dig and the
hcloud CLI. Supply a private snapshot directory outside the checkout.
Keep the snapshot and sibling .target file until rollback is retired.

```sh
python3 -B -m unittest test_staging_dns
python3 -B staging_dns.py check --original
umask 077
mkdir -m 700 "$HOME/staging-dns-cutover"
snapshot="$HOME/staging-dns-cutover/before.json"
python3 -B staging_dns.py preflight --snapshot "$snapshot" --zone-id "$zone_id"
python3 -B staging_dns.py tls --ip "$ip"
```

The preflight writes a local snapshot. It cannot prove DNS write permission.
The TLS check independently checks the running eu-public-staging server
in Falkenstein, validates each public certificate with SNI against the
specified IP and requires the exact per-host response at
`/.well-known/eu-staging`. Provision certificates before switching DNS.
Keep both old Vercel deployments operational. Review web, client, OAuth,
background processing and mailbox checks independently before applying.

## Apply and verify

```sh
python3 -B staging_dns.py apply --ip "$ip" --snapshot "$snapshot" --confirm apply-two-staging-hosts
python3 -B staging_dns.py check --ip "$ip"
```

Apply repeats the inventory and TLS checks, compares both records to the
snapshot, and replaces them with DNS-only IPv4 records at TTL 60. The script
uses the [Cloudflare batch API](https://developers.cloudflare.com/api/dns/records/methods/bulk-apply/)
and immediately reads both records back. DNS propagation can differ by
hostname and resolver. The check queries A, AAAA and CNAME answers at both
authoritative nameservers. Verify the customer-facing paths again after
the previous DNS TTL. Avoid concurrent edits during the change window since
Cloudflare may receive a separate edit between the final read and write.

## Rollback

```sh
python3 -B staging_dns.py rollback --snapshot "$snapshot" --confirm rollback-two-staging-hosts
python3 -B staging_dns.py check --original
```

Rollback compares the two records to the exact planned targets before
restoring the Vercel CNAMEs, TTLs, tags and comments. It also works if the
new origin is unavailable. Interrupted writes require inspecting the actual
Cloudflare state first. The helper makes no automatic write retries. Check
both Vercel deployments after DNS convergence.

## Public staging TLS renewal

The first Let's Encrypt certificate used a separate account without an
email address and a manual DNS-01 challenge for both hosts. Keep its
account, private keys, challenge state and Certbot logs under the encrypted
root-only /srv/eu/acme tree. Do not put certificates or ACME credentials in
the checkout. This setup targets only eu-public-staging, instance 180989073.
Changing the origin requires reviewing the host and address pins in these
scripts first.

Once both public names point to this machine, verify port 80 serves the
ACME challenge path from the front's read-only /acme mount. The following
commands assume the pinned public staging SSH helper, the existing
eu-public-staging certificate lineage, Ubuntu Certbot 2.9 and the original
encrypted volume mounted. The initial reconfiguration tests HTTP-01 against
the Let's Encrypt staging CA before saving the renewal settings.

```sh
source ~/.config/mcpemails-staging/eu-public-staging/ssh.sh
python3 -B staging_dns.py check --ip "$(cat "$publicstagingdir/ip")"
python3 -B staging_dns.py tls --ip "$(cat "$publicstagingdir/ip")"
for file in deploy renew; do
  publicroot "install -m 700 /dev/stdin /srv/eu/acme/bin/$file" <"$file"
done
publicroot '/srv/eu/acme/bin/renew configure'
publicroot '/srv/eu/acme/bin/renew test'
for file in eu-direct-renew.service eu-direct-renew.timer; do
  publicroot "install -m 644 /dev/stdin /etc/systemd/system/$file" <"$file"
done
publicroot 'systemctl daemon-reload && systemctl start eu-direct-renew.service && systemctl enable --now eu-direct-renew.timer'
```

Leave the default certbot.timer disabled on this dedicated host. It uses
a different configuration directory. The dedicated timer checks twice a
day. After manual volume recovery and Docker startup, run the service once
to catch up. The service compares the certificate presented by both TLS
hosts to the current lineage, restores the current pair on mismatch, checks
nginx configuration, reloads it and verifies both names again. The deploy
script keeps the previous pair in a mode 0700 tls-previous directory on
encrypted storage. On a failed move or nginx command it restores that pair.
If the wrong certificate is still served or less than seven days remain,
the service fails. Inspect the timer and result periodically. There is no
external expiration alert configured by this helper.

```sh
publicroot 'systemctl list-timers eu-direct-renew.timer && systemctl show eu-direct-renew.service -p Result -p ExecMainStatus'
publicroot 'systemctl start eu-direct-renew.service'
```

Before reverting DNS, disable renewal with
`publicroot 'systemctl disable --now eu-direct-renew.timer'` and wait for
any active service to finish. Preserve the encrypted lineage and deployment
files. After restoring the German endpoint and checking DNS and TLS,
repeat the test and service checks before enabling the timer again.
