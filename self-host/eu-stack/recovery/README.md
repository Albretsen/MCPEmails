# Encrypted online backups for the synthetic EU deployment

The approved staging server in Falkenstein writes to a dedicated BX11 in
Helsinki. The box accepts connections from the Hetzner network only. Its SSH
host key is pinned against [Hetzner's published fingerprints](https://docs.hetzner.com/storage/storage-box/general/).
The source and destination share a provider. A server compromise could still
delete remote files. There are no immutable snapshots or live paging.

## Scope and prerequisites

* Run as deploy on the pinned German instance with the encrypted filesystem
  mounted, the shared app and private filesystem storage initialized, and a
  single synthetic operator. No existing production accounts are accepted.
* Keep the release under ~/eu-release with the exact source SHA in REVISION.
  Extract tracked code with umask 022 inside a private 0700 release directory
  so non-root containers can read packaged code. Keep state separate at 0700.
* Use ~/.config/eu-backup/user for the Storage Box account, known_hosts for
  its pinned Ed25519 key on port 23 and ~/.ssh/eu-hel1 for its dedicated SSH
  identity. Keep ~/backup.recipient as the public age recipient. Generate
  signing.key and signing.pub under ~/.config/eu-backup with OpenSSL Ed25519.
  Pin the public signing key independently with the operator. Keep the age
  identity, separate Storage Box password and source archive off the server.
* Data includes the PostgreSQL cluster, Supabase Auth and synthetic workspace,
  queue, private bucket files, fixture TLS and login material. The live backup
  briefly adds a Unix-socket-only SCRAM replication rule inside the database
  container and removes it on exit. No TCP replication or exported database
  port. The WAL-inclusive backup fails if PostgreSQL recycles required WAL.
* No GreenMail message persistence. External ingress identities, operator
  keys, system configuration and third-party providers are outside scope.
  Quiesce writes to private storage for a coordinated restore point. A file
  tree change during capture fails the backup, but file and database capture
  are separate operations. Do not use this design for a live customer store.

## Schedule and checks

Install the service and timers under /etc/systemd/system as root. Run these
commands on the approved host only.

```sh
systemctl daemon-reload
systemctl enable --now eu-offsite@backup.timer eu-offsite@prune.timer
systemctl start eu-offsite@backup.service
systemctl start eu-offsite@prune.service
systemctl list-timers 'eu-offsite*'
journalctl -u eu-offsite@backup.service -u eu-offsite@prune.service -n 20
```

Daily at 01:30 UTC the job streams encrypted database and state archives,
signs the timestamped manifest, publishes by SFTP rename and downloads both
files again for verification. No plaintext database file is staged. The
source retains only a last-verified pointer. Hourly at minute 17 the job
expires its completed and pending directories aged at least 167 hours,
including the last copy if necessary to meet the seven-day ceiling.
It expires the original ~/eu-cold/db.age and state.age at the same age.
A missing or 27-hour-old latest backup fails the check. Check the service
logs daily. There is no external alert delivery. If the host or network is
offline, retention can slip. After unlocking the disk and starting Docker,
run both services manually to catch up. If the server is lost, clean up
expired copies directly from the Storage Box through an approved EU host.

## Recovery drill

In self-host/eu-stack, run recovery/offsite verify as deploy to check the
last archive against the signing key, digest and current release. For the
isolated drill, stream the age identity over the pinned SSH connection to
recovery/offsite recover. The identity is temporarily held in a restricted
tmpfs file. The command refuses an existing ~/eu-drill. Then run
recovery/prove. It starts only the restored database on an internal network,
checks the disabled jobs, seeded tenant, inbox, queue, private object metadata,
file bytes and credentials, then stops the drill containers. Remove only
the drill volume and restored directory once verified. Leave eu-state live.

For total host loss, use an approved replacement EU server on the Hetzner
network. Authenticate with the independent operator credentials and pinned
host key. Select a completed eu- followed by a ten-digit Unix timestamp.
Download db.age, state.age, manifest and signature into a new private folder.
Check the directory against line one and restore the matching commit from
line two. Never bypass a failed signature or mix archives. On Linux, from
the downloaded directory, using the independently pinned public key:

```sh
set -euo pipefail
openssl pkeyutl -verify -rawin -pubin -inkey "$PINNED_SIGNING_PUBLIC_KEY" \
  -in manifest -sigfile signature
test "$(sed -n 1p manifest)" = "$(basename "$PWD")"
test "$(sed -n 2p manifest)" = "$(cat "$HOME/eu-release/REVISION")"
tail -n 2 manifest | sha256sum --check --strict
```

Use the original Postgres image and architecture. Run the parent stack
restore command with the private archive directory and age identity. For an
older archive, install its matching release first. Do not start two active
queues. Check certificate lifetime and retention. Recreate the private ingress,
mounts, new signing keys and scheduled backups separately after recovery.
