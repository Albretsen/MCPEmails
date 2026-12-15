# Hourly German staging checks

This opt-in service verifies the synthetic staging-b account using IMAP
EXAMINE, the expected seeded contract and attachment digest, and SMTP over
TLS through AUTH and QUIT. It never submits a message. A failed read stops
the run before SMTP. These probes run in short-lived containers on the bridge
network, separate from the private application. They do not check OAuth, the
customer interface or delivery, and they do not page anyone.

## Pin the reviewed source

On a trusted checkout, use the reviewed commit and an immutable local mail
image ID from the German host, as used by the provider proof. Check the
release locally with ShellCheck and an offline simulation. The simulation
uses fake Docker, DNS, systemd and credential responses inside an isolated
Linux container without access to the Docker socket.

```bash
sha=$(git rev-parse HEAD)
health=self-host/eu-stack/health
shellcheck "$health"/{run,install,test}.sh
bash "$health/test.sh" "$local_mail_image_id"
bundle=$(mktemp)
git archive --format=tar "$sha" supabase/functions "$health" \
  self-host/eu-stack/{provider/read.ts,proofs/smtp.ts} > "$bundle"
digest=$(shasum -a 256 "$bundle" | cut -d' ' -f1)
```

Use the pinned administrator SSH connection. Install a trusted copy of
`install.sh` as root, then pipe the archive to that script's stdin. The digest
must come from the reviewed checkout. As root on eu-core-staging run the
equivalent of the following, using the values above.

```bash
bash /root/install.sh "$sha" "$image" "$digest" < "$bundle"
```

This creates a read-only release at `/srv/eu/mail-health/$sha`. It refuses
replacement of an existing release or mismatched unit templates. Every run
checks the file hashes before reading the credential. Keep the pinned mail
image available locally. No image is pulled by the service.

## Supply the credential and verify

Pipe only the synthetic staging-b password, without a newline, over the
pinned SSH session to this root command. Never pass the password as an
argument. Use this once for initial setup.

```bash
umask 077
cred=/srv/eu/mail-health/staging-b.cred
test ! -e "$cred" && systemd-creds encrypt --with-key=host --name=staging-b - "$cred"
```

The encrypted file lives on the encrypted staging volume. The systemd host
key binds it to this machine. The service receives a transient credential
file and pipes it via stdin. The dedicated deploy user, Docker administrators
and host root remain trusted. The service journal receives only fixed check
labels and systemd metadata.

```bash
unit=eu-mail-health@$sha
systemctl start "$unit.service" && systemctl enable --now "$unit.timer"
systemctl show "$unit.service" -p Result -p ExecMainExitTimestamp -p ExecMainStatus
systemctl list-timers "$unit.timer"
journalctl -u "$unit.service" --since today --no-pager
```

Expect two PASS labels and status zero per successful run. Repeat the last
three commands after the next hourly check, scheduled at minute 23 UTC plus
up to two minutes of jitter and one minute of timer accuracy. There is no
catch-up or automatic retry. Investigate credential, seed or provider
address changes before enabling a failing service.

## Stop, rotate or roll back

```bash
systemctl disable --now "$unit.timer"
systemctl stop "$unit.service"
```

Stop the active timer and service before changing credentials or switching
versions. For rotation, encrypt the new value into a fresh root-only file
beside the old one with the same credential name. Rename it atomically over
the old file and rerun the manual check before re-enabling. For rollback,
use the previous verified SHA in the start and verification commands. Run
only one timer. On retirement revoke the dedicated credential and remove
its encrypted copy after checking for other consumers.
