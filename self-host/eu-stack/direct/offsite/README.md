# Off-host backup and recovery

The public server in Falkenstein uses a separate subaccount on the existing
Helsinki Storage Box. The subaccount home is `direct-staging`. Its SFTP key
cannot access the sibling private rehearsal archives. External access, Samba
and WebDAV are disabled. SSH uses the port 23 Ed25519 fingerprint from
[Hetzner's Storage Box reference](https://docs.hetzner.com/storage/storage-box/general/).
The parent account still has access to the ciphertext. This is a second
location with the same provider. There is no immutable retention guarantee.

## Setup

1. Install the [recovery scripts](../recovery) first. Keep the operator's
   age identity and independent signing public key outside the two hosts.
   The staging operator folder is `~/.config/mcpemails-staging/eu-public-staging`.
   Back up operator credentials separately before any production use.
2. As deploy in `~/eu-direct/backup`, mode 0700, generate a dedicated
   Ed25519 SSH key named `hel1`. Install only its public half in
   `direct-staging/.ssh/authorized_keys` using the Storage Box owner.
   Set the subaccount login in `user`, and its pinned port 23 entry in
   `known_hosts`. The connection uses the parent endpoint with the subaccount
   login and pinned host alias. Never put the owner key on public staging.
3. Install `offsite` mode 0700 in that folder. As root install the four
   service and timer files in /etc/systemd/system. Run systemd-analyze
   verify, daemon-reload and enable --now for both timers. Trigger
   `systemctl start eu-direct-backup.service eu-direct-prune.service`
   and check both results. Backup runs daily at 02:45 UTC. The first
   verified archive must exist before pruning.
4. Every upload uses a pending directory followed by a rename. All four
   files are downloaded again and checked against the source and signing
   key before last-verified changes. Hourly pruning at minute 12 handles
   completed and interrupted transfers aged 167 hours or more. The most
   recent verified remote archive is protected even when overdue. Local
   copies except the latest archive are eligible after 24 hours. Check
   monitor alerts for stale backups or missed pruning.

## Rehearse a recovery

Run from the operator device. Verify the destination and the timestamp
against the monitoring record before restoring. The only use of the age
identity on the German host is during an operator-initiated recovery.

```sh
set -euo pipefail
d="$HOME/.config/mcpemails-staging/eu-public-staging"
source "$d/ssh.sh"
publicremote 'cat ~/eu-direct/backup/signing.pub' | cmp - "$d/recovery.signing.pub"
publicremote 'cd ~/eu-direct/backup && ./offsite readback'
stamp=$(publicremote 'cat ~/eu-direct/backup/last-verified')
[[ $stamp =~ ^[0-9]{8}T[0-9]{6}Z$ ]]
publicremote "cd ~/eu-direct/backup && ./recovery rehearse $stamp readback" <"$d/recovery.agekey"
```

A host-loss recovery requires an independent storage login via the parent
account or a replacement subaccount key, the operator's signing pin and
age identity, a rebuilt encrypted host, the matching release and images.
Never repoint public traffic to the disposable drill. Keep the old host
fenced, user writes closed and dispatch paused until identity, queue and
object checks have passed. See [migration](../migration) for rollback.
