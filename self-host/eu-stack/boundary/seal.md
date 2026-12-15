# Private staging service key

This migration changes the wrapping key for the German test registrations,
grant encryption key and test mailbox login. The actual grant encryption key,
OAuth grants and provider passwords stay unchanged. It requires root on the
pinned German host and a mounted LUKS2 volume. Only one installed OAuth
worker and one health timer may be active. Do not run another activation,
change credentials or start browser consent while migrating.

## Rehearse and install

From this directory use the approved administrator SSH function with pinned
host keys. The scripts never print grant inputs, wrapped files or their hashes.
The offline tests do not change the host.

```sh
python3 -B -m unittest host_test seal_test
rootremote python3 -IB - prepare < seal.py
```

Prepare once only. It creates the root-only directory /srv/eu/mail-seal,
generates an independent systemd host key inside a private mount namespace
and rewraps each input through memory. The existing global key stays in
place. Preparation checks that the new envelopes fail under the global key
and decrypt to the same bytes under the scoped key.

To repeat the optional dummy check before activation, place the two reviewed
Python files in an otherwise empty root-owned private directory on the host
and run `python3 -B seal_test.py --live-dummy` from there. It uses an
independent random value, a temporary socket and a transient test service,
then removes the test files and reloads systemd.

```sh
rootremote python3 -IB - activate < seal.py
rootremote python3 -IB - verify < seal.py
rootremote python3 -IB - < host.py
```

Activation pauses the health timer and installs template drop-ins that apply
to subsequent worker versions. The socket readers load only the named
credential using a read-only bind over the systemd secret in their private
mount namespace. Only PID 1 and trusted root processes should reach the
0600 sockets inside their 0700 directory. The service manager hands transient
copies to the workers. The OAuth drop-in explicitly preserves the three TLS
inputs because resetting encrypted credentials also clears ordinary inputs
on this host.

Activation compares the exact bytes loaded by systemd, verifies five
nonempty inputs in a network-isolated service using the worker configuration,
runs the authentication-only health check, restarts OAuth and checks its
dashboard socket. A failure attempts to restore the previous files, service
settings and timer. Check both worker states after any interruption.
No PostgreSQL or public network changes are involved.

Verify the authenticated dashboard, provider statuses, timers and private
journal. Then protect the prior encrypted files with an additional layer
under the scoped key. Finalization verifies that the original file bytes are
recoverable and that the global key alone cannot open the outer envelopes.

```sh
rootremote python3 -IB - finalize < seal.py
rootremote python3 -IB - verify < seal.py
```

## Recovery and updates

To restore the pre-migration systemd configuration use the same reviewed
script with `rollback`. This requires both the LUKS-backed key and the
original global key. It refuses changed managed units and credential files.
It restores the original encrypted inputs, restarts OAuth and re-arms the
timer. Run and verify the health service separately. The private candidate
and nested backups remain available for a subsequent activation. Do not
replace any key or envelope while a migration is incomplete.

```sh
rootremote python3 -IB - rollback < seal.py
```

After reboot, unlock and mount /srv/eu with the existing approved host
recovery procedure first. Start the enabled OAuth worker and health timer
after the mount is ready. The worker dependencies start their own sockets.
Check `verify` and the health service before relying on the worker.
The migration does not automate volume unlocking. No reboot is required
for deployment.

For future application versions keep the socket drop-ins in place. Use
the updated [Google revocation launcher](../oauth/persistent/revoke-google)
from a trusted root-owned copy if the installed release predates this change.
It checks the enabled and stopped worker revision, its manifest and the
pinned revocation module before requesting the two OAuth inputs. Only run
a real revocation with authorization for that staging account. A new test
client or password needs a separate coordinated credential rotation. The
original provisioning commands encrypt with the global key and cannot be
used directly on the migrated service.

## Limits

The host key, envelopes and grant files are on the same encrypted volume.
A party with access to the unlocked volume and root privileges, including
Docker administrators, remains trusted. This does not provide an independent
key custodian, secure erasure of older disk blocks, or location attestation.
The encrypted synthetic database backup excludes the new credential tree.
After loss of the volume, reprovision the test registrations and reconnect
the accounts. Rehearse a full cold restart separately before any customer use.
