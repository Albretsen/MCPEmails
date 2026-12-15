# German host inventory

Use the existing administrator SSH function with its pinned host key. From
this directory run the local tests, then stream the reviewed script directly
to the approved host. No install or temporary copy on the host is needed.

```sh
python3 -B host_test.py
rootremote python3 -IB - < host.py
```

A zero exit means the requested metadata was collected. Inspect the JSON
values for failed checks and residual risks. The inventory refuses a different
instance or absent LUKS2 mount. It requires one active OAuth worker and one
health timer. A successful health oneshot is normally inactive between ticks.
Docker mounts, grant files and credential files are inspected by metadata.
No credential, mailbox address, IP address, callback parameter or journal
message is included in output. The 48-hour summary uses the eu-private journal namespace when active and the default journal otherwise. A volatile journal may have a shorter history. The summary classifies
only recognized labels and counts all other non-manager records as unknown.
It does not assess every host log, deleted entries or downstream copies.

## Interpreting the evidence

* A dedicated OAuth UID should have primary group deploy, no Docker socket
  group, zero effective capabilities, private 0700 state and 0600 grants.
  The shared run directory is 0710 and its dashboard socket is 0660. The
  legacy deploy worker is recognized for migration comparisons. Its Docker
  membership means it can control the host even with no Linux capabilities.
* The template check counts the base encrypted inputs. After [credential
  migration](seal.md), the template drop-ins replace them with root-only
  credential sockets. Check the scoped key, private readers, socket modes
  and both template bindings. The global systemd key remains on its
  original filesystem and cannot unwrap the current envelopes. Verify the
  nested rollback and socket bytes separately with the migration script.
* The systemd credential checks cover declared encrypted inputs, file
  permissions and the runtime mount. They do not establish hardware-backed
  key isolation. The host key can decrypt the corresponding credential
  envelopes if both are obtained. Keep LUKS unlock material separately,
  restrict administrative access and prefer a dedicated EU key service with
  an independently enforced release policy for customer workloads. Moving
  the host key next to its encrypted credentials alone adds no independent
  barrier. Never replace existing keys during an audit.
* A journal outside the staging volume, a crash handler or an unexpected
  report needs separate review. A count does not identify the process or
  establish that a report contains mailbox data. Check crash reporting and
  forwarding before introducing customer data. Limit core dumps on the
  backup units as well as the workers.
* The backup marker records the last successful archive download and
  signature and digest checks. The script pins the reviewed backup and
  recovery utilities by SHA-256. Recheck hashes after a reviewed release
  change. A marker cannot establish ongoing remote retention, immutable
  storage, or a successful restore of the newest archive. The online backup
  covers the synthetic database and selected state files, excluding the
  separate health and OAuth credentials and grants. Those accounts require
  reprovisioning and consent after loss. See the
  [recovery guide](../recovery/README.md) for separate restore drills.

## Temporary files for backup jobs

On eu-core-staging only, install the reviewed 20-private-temporary.conf under
/etc/systemd/system/eu-offsite@.service.d/ with root ownership and mode 0644.
Reload systemd, then start eu-offsite@verify.service. This downloads the
latest encrypted archive, compares its signature and digests and removes
the transient local copy. It does not restore, publish or prune data.
Confirm Result=success and LimitCORE=0 on the verifier and LimitCORE=0 on
the backup and prune units. If verification fails after installation, remove
only this drop-in and reload the manager. Check the normal job results
after their next scheduled run. Memory-backed temporary directories and
the core limit reduce exposure. The host crash collector and system logs
need independent review.

## Isolated service journal

On the pinned staging host, copy the reviewed diagnostics directory together
and run its install script as root. It installs an eu-private namespace for
the OAuth, health, backup and pruning units. New process output goes to a
volatile journal with a 16 MiB cap and two-day retention target. Forwarding
to syslog, console, wall and kernel logging is disabled. Existing system
logs remain untouched. The installer checks Apport's application exclusions
for the staging Node binaries and backup entry point, then verifies an
encrypted backup without writing to the remote store.

Already running processes adopt the namespace on their next start. Confirm
it with journalctl --namespace=eu-private and the host inventory. The system
journal can still contain unit lifecycle events, system logs and older
entries. Apport remains enabled for the operating system. These controls
do not purge historic reports or cover every subprocess.
