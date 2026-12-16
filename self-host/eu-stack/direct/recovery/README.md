# Public staging database recovery

Only use on the dedicated German staging host, inside the encrypted volume.
The restore command **always destroys its isolated copy** when the drill ends.
It does not replace a running database, activate a queue, or route traffic.

## Installation

Install `recovery` (0700) and `cleanup.sql` (0600) as deploy in
`~/eu-direct/backup` (0700). Prerequisites include Docker, the pinned staging
Postgres image, age, zstd, Python 3, OpenSSL 3, flock, Bash, and GNU coreutils and tar.
Keep the exact live release source and database image available separately.
The backup uses the existing `../../recovery/postgres.sh` from that release.
It temporarily enables local SCRAM replication via a Unix socket, removes
its rule on exit, and checks that it is gone. Inspect the HBA after a crash.

Generate an age identity on a trusted operator device with `age-keygen`.
Only its public recipient goes in `recipient` on the server. Independently
protect and escrow the private identity. Generate an Ed25519 signing key with
`openssl genpkey -algorithm Ed25519 -out signing.key` under umask 077 on
the staging server. Export `openssl pkey -in signing.key -pubout -out signing.pub`.
Independently pin this **public** key with the operator. A compromised server
can sign new backups. The signature detects tampering at the storage location,
but does not independently attest freshness or prevent deletion.

## Capture and restore drill

As deploy, `./recovery backup` prints the UTC directory name only on success.
The separate transport must upload the entire archive, verify it at the
destination, and enforce retention. The four files are two age ciphertexts,
a SHA-256 manifest and its Ed25519 signature. The archive includes a PostgreSQL
physical backup with WAL, its pgsodium key, environment and login credentials,
fixture state and certificates, deployment revision and image ID. All sensitive
state must remain encrypted in transit and at rest. Never put keys in logs.
A change in the recorded identity or queue inventory during capture rejects
the attempt. Retry after checking the database. An idle staging test is not
evidence of production backup throughput.

Use `./recovery verify STAMP` on local archives. Retrieve an independent copy
to `~/eu-direct/backup/readback/STAMP` for a remote restore drill. Confirm
the signing key against the operator pin. Then run from the operator machine
using the pinned SSH helper. Replace STAMP with the exact UTC directory.

```sh
publicremote '~/eu-direct/backup/recovery restore STAMP readback' < "$d/recovery.agekey"
```

Omit `readback` to test the local archive. Only use a trusted German host.
The host briefly has the identity in process memory. It checks the signature,
hashes, state file digests and DB image before starting a private Docker copy
with no networking, TCP listener, or scheduled jobs. It compares account,
workspace, inbox and API key ID sets and inventory counts for provider grants,
schedules, rules, buckets and tables. It checks roles and the original
pgsodium key, clears transient object references, and takes a full logical
dump to a null sink. It never uses the restored grants. After an interrupted
drill, inspect and clean only that drill's temporary directory, container
and volume on encrypted storage. These resources are normally removed on exit.

## Recovery boundaries

The short-lived attachment object bytes and volatile GreenMail contents are
deliberately excluded. The encrypted physical snapshot still contains transient
metadata until backup expiry. Run `cleanup.sql` against a disconnected clone
before any service restoration and start with empty attachment storage.
Invalidate stale links. Retain queue history and reconcile each pending or
uncertain send before enabling dispatch. Never import secrets or a database
from staging into production. Host provisioning, disk unlock keys, offsite
credentials, the operator identity and third-party recovery are independent
requirements. A verified DB drill alone is not a full host failover.

## Isolated service restart

Install `services` (0700) and `validate.cjs` (0600) beside `recovery`. For a
service rehearsal run the same readback command with
`rehearse` in place of `restore`. Backups capture the running gateway configuration and the image IDs for
PostgreSQL, Auth, PostgREST, nginx and the active web slot. The encrypted state now includes the five images as
`images.tar.zst`. Capture and restore both match the OCI index against all
five IDs. The drill uses the installed images by ID and never imports or
pulls images onto the serving host.

On a trusted replacement host, verify the independent signature pin and
manifest first. In an isolated encrypted workspace, recover only the image
archive from the verified snapshot. Use `age -d -i "$identity" state.age |
tar -xOf - ./images.tar.zst | zstd -dc | docker image load` with pipefail.
Check all five digests before starting any recovered service. Re-provision
the host and update its identity checks separately. Earlier archives with
only the image list require those images from a trusted independent source.
The first commissioning snapshots without the service image list require
the original matching release and its trial image.

The helper first completes the DB drill, then reopens its disposable volume
on a new internal Docker network. Five services run with no published ports,
external provider network, app jobs or database cron. The staging test user
signs in to the local Auth copy with the recovered password. The drill
checks the identity, one-workspace REST visibility, anonymous dashboard
redirect, an authenticated HTML response using the restored web cookie
settings and local logout. No message content is requested. The web entry
point is exercised internally with the staging Host and HTTPS forwarding
headers. This does not test public DNS, external providers, or TLS cutover.
