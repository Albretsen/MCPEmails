# Persistent mailbox checks on private German staging

Use dedicated test accounts by default. Any personal verification requires explicit owner approval. This service keeps encrypted
OAuth refresh credentials on the encrypted German volume. It verifies the
expected account and limited mailbox access on connection, at startup and
hourly. The dashboard shows verification status. The service has no message
retrieval or delivery endpoint. It is separate from the synthetic PostgreSQL
deployment and its backup. Loss of this state requires new consent.

## Install a pinned revision

Use Node 24 on the operator machine and the German host. Run on the trusted
workstation from a reviewed checkout.

```bash
sha=$(git rev-parse HEAD)
dir=self-host/eu-stack/oauth
node --test "$dir"/deploy/*.test.mjs "$dir"/persistent/*.test.mjs
bundle=$(mktemp)
git archive --format=tar "$sha" "$dir" > "$bundle"
digest=$(shasum -a 256 "$bundle" | cut -d' ' -f1)
```

Transfer a trusted copy of `deploy/install.sh` and the bundle over pinned
administrator SSH. Run the following on eu-core-staging as root with the
SHA and digest from the workstation. Use stdin for the archive.

```bash
bash /root/install.sh "$sha" "$digest" < "$bundle"
```

The installer creates the root-owned, checksummed release, a private socket
directory and a separate private grant directory. It refuses replacement of
an existing release or a different systemd template. Install before creating
the dashboard ingress mount. The existing deploy user needs Node 24 at
`/srv/eu/deploy/bin/node` and current TLS material in
`/srv/eu/deploy/eu-state/operator-tls`. Treat deploy, root and Docker
administrators as trusted operators.

## Select the installed worker

The operator's `./connect gmail` and `./connect outlook` commands default to
the last Git commit touching this OAuth directory. If the working tree has
newer documentation, code or tests, or a different release is active, set
`EU_OAUTH_REVISION` to the full reviewed SHA in the running unit name.
The launcher verifies remote file hashes against Git objects from that
revision and requires a matching local loopback bridge. For the original
deployment, use this command from the repository root.

```bash
EU_OAUTH_REVISION=88b3eac55c1dfd1fba47825e55773e93131cd151 self-host/eu-stack/oauth/connect gmail
```

## Credentials and startup

Once only, create the grant encryption key on the German host. Never
regenerate the key for existing state.

```bash
set -euo pipefail
umask 077
base=/srv/eu/mail-oauth
test ! -e "$base/key.cred"
openssl rand -hex 32 | systemd-creds encrypt --with-key=host --name=key - "$base/key.cred"
```

Separately pipe the JSON array of [dedicated test registrations](../live/README.md)
from the approved operator source through pinned administrator SSH to
the following command. Keep this input out of arguments, environment,
files, logs and browser traces. Use one object per provider with
`provider`, `email`, `clientId`, `clientSecret` and `loopbackCallback: true`.
For an Outlook personal desktop registration use `personalDesktop: true`
and omit `clientSecret`. A stored grant is bound to its email, registration
and provider. A configuration change that invalidates this binding needs
a disconnect first.

```bash
umask 077
cred=/srv/eu/mail-oauth/accounts.cred
test ! -e "$cred" && systemd-creds encrypt --with-key=host --name=accounts - "$cred"
```

Activate from the installed archive. Pin the SHA-256 of the approved Node 24
binary independently. Set previous to the full active release SHA, or none
for an empty installation. Activation creates a non-login eu-grants account
without Docker membership. Its primary service group is deploy so the mTLS
gateway can traverse the run directory and reach the socket. The service
cannot read the deployment home or Docker socket. A root-owned Node copy
executes the verified release. Systemd supplies TLS material and encrypted
credentials through the service credential directory. The separate systemd
host key remains on the root filesystem. Never place a copy of that key in
the grant directory. Runtime tmp directories are memory-backed.

```bash
unit=eu-mail-oauth@$sha.service
bash "/srv/eu/mail-oauth/$sha/self-host/eu-stack/oauth/deploy/activate.sh" "$sha" "$previous" "$node_hash"
systemctl is-active "$unit"
test -S /srv/eu/mail-oauth/run/dashboard.sock
systemctl is-enabled "$unit"
```

Once the mTLS ingress is installed, confirm that unauthenticated requests
to the providers page and accounts API fail. Open the dashboard with
the operator certificate and sign in. Use the operator's approved
loopback bridge for consent (`oauth/connect gmail` or `oauth/connect outlook` from eu-stack). It reaches the German mTLS listener on
127.0.0.1 port 19443. The dashboard only talks over the Unix socket.
Confirm that the expected account is connected. Restart the unit, wait for
the verification timestamp to advance and confirm it advances again after
an hour. Check `systemctl show "$unit" -p ActiveState -p NRestarts`
for repeated failures. Restart the unit after rotating the TLS certificates.

## Rollback and retirement

Activation checks the socket from the gateway account and restores previous
ownership and the previous service on failure. For a later rollback between
isolated releases, use the same activation command with reversed SHAs.
The following manual commands are only for releases with the same service UID.
Before restoring a pre-isolation release stop both units, confirm there are
no live writers, remove the stale dashboard socket, restore deploy ownership
on state, run, the grant files and the worker lock and restore mode 0700 on
both directories. This reintroduces membership in the Docker group.

Disable and stop the current revision before starting a previously verified
compatible one with the same credentials and grant directory. Retain the
latest state because earlier refresh credentials may have been superseded.
Restore the previous ingress separately when removing the dashboard. The
service never changes the original loopback front or mail network.

```bash
systemctl disable --now "$unit"
systemctl enable --now "eu-mail-oauth@$previous_sha.service"
```

To retire a connection, disconnect it on the dashboard while the service
runs, revoke access at the provider and verify the disconnected status.
Local disconnection alone does not revoke provider consent. Stop and
disable the service when retiring the host. Do not copy grants or host
keys to a workstation.
