# Private EU staging rehearsal

This deployment runs the shared Next.js app, Supabase Auth, Postgres 17, the
repository migrations, PostgREST and the shared mail handlers. It accepts only
synthetic data. GreenMail handles IMAP and SMTP in memory. The browser and
MCP client connect to the same TLS origin on loopback. A remote operator
uses SSH forwarding. There is no DNS change, public web listener, CDN or ACME.

**Base Compose scope.** The operator login, seeded inbox and a limited set of mail workflows
are exercised. Real provider connections, public registration, storage API,
Edge dispatch endpoints, payment and third-party integrations are unavailable.
Storage runs only to prepare its schema. Database cron is off and all jobs are
paused. The private fixture worker dispatches its own synthetic queue.
Messages and drafts disappear on restart. Use no customer mail, production
credentials, production database restores or operator personal data.
The region check confirms inventory only. It does not establish EU residency
for a browser, operator, dependencies, logs, backups or real mail providers.

The optional [operator dashboard](oauth/dashboard/README.md) and
[provider health timer](health/README.md) run separately. The dashboard
displays the approved test addresses and verification status to the signed-in
operator. Only the grant worker retains encrypted refresh credentials.
Keep this deployment separate from the synthetic queue and its backups.

## Local proof

Use a clean checkout, a non-root deployment user with a local Unix Docker
socket, Compose v2.35 or later, Bash, Git, curl, OpenSSL, Deno 2, Node 24,
tar and age. Docker access is privileged. Keep state on a private encrypted
disk. From this directory, use a new path outside the checkout, with no spaces.

```sh
state="$HOME/eu-stack-test"
./stack init "$state"
./stack build "$state"
./stack prepare "$state"
./stack up "$state"
./stack check "$state"
./stack status "$state"
```

Initialization generates fresh keys and passwords. Builds require dependency
downloads and receive only public browser settings. The private web and mail
containers have no Internet route. The TLS proxy alone has a second Docker
network to publish 127.0.0.1:18443 and proxies to fixed internal destinations.
Its separate CSP limits the browser to same-origin requests. Logs are disabled
at the Compose driver. Keep local migration logs private. Do not print
expanded Compose configuration or pass secrets as command arguments.

Preparation waits for both provider schemas, removes Storage, replays all
repository SQL in filename order and installs a single synthetic tenant.
It refuses to resume a partial initialization. On failure, inspect the
private state logs, stop the failed project and start in a fresh directory.
The wrapper checks the schema checksum before startup. Rebuild from fresh
state after changing migrations. Keep only one project running at a time.

The check command verifies TLS, blocked routes, internal networks, a failed
outbound connection and the [mail workflow](mail/README.md). It creates
synthetic draft and delivery records. Run the [browser check](web/README.md)
separately for sign-in, reload, inbox, logout and browser isolation.
The synthetic account is eustaging@fixture.invalid. Use the private
admin.password file and trust the private CA only for this test. The
leaf certificates expire after 21 days. Recreate synthetic state before expiry.

## Private German host

Use only an approved dedicated host in the eu-staging context. Confirm project
identity, Ubuntu image, region, disk encryption and resource limits in the
provider console. Require an operator-only SSH firewall, a dedicated SSH
identity and independently verified host key in a dedicated known_hosts file.
Disable password login and agent forwarding. Limit SSH local forwarding to
127.0.0.1:18443. Keep the provider token on the operator machine. Provision
a dedicated non-root deployment account with the dependencies above.

From the operator's clean checkout use an approved commit with passing CI.
Check its revision and the one IPv4 address allowed for SSH. The read-only
check refuses other locations, public ports, additional addresses or rules.
Stop if any check fails. Verify the host key fingerprint against the provider
console before connecting.

```sh
node verify-host.mjs --test
ip=$(node verify-host.mjs "$OPERATOR_IPV4") || exit 1
keys="$HOME/.config/mcpemails-staging/eu-core-staging"
remote() {
  ssh -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes -o ForwardAgent=no \
    -o UserKnownHostsFile="$keys/known_hosts" -i "$keys/operator" "deploy@$ip" "$@"
}
remote 'hostname; ip -4 addr; df -h /; docker compose version'
```

Confirm the same hostname and IPv4 on the machine. Transfer committed source
only from the repository root. Never transfer the local test project, state,
cloud credentials or any .env file. Run the build on the host with fresh keys.
Use a new release directory, and keep the remote state path outside it.

```sh
cd ../..
set -o pipefail
git archive HEAD | remote 'set -e; umask 077; mkdir eu-release; tar -x -C eu-release'
remote 'set -e; cd eu-release/self-host/eu-stack; state=$HOME/eu-state
  for task in init build prepare up check status; do ./stack "$task" "$state"; done'
remote 'ss -lnt; docker ps --format "{{.Names}} {{.Ports}}"'
```

Only SSH may accept external traffic. Stop the local rehearsal before opening
the tunnel. In a dedicated terminal use the same verified SSH options.

```sh
ssh -N -o ExitOnForwardFailure=yes -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes \
  -o UserKnownHostsFile="$keys/known_hosts" -i "$keys/operator" \
  -L 127.0.0.1:18443:127.0.0.1:18443 "deploy@$ip"
```

For browser verification use the remote test CA and leaf certificate and
the generated synthetic password through a private temporary directory on
the approved operator machine. Keep the database keys, private TLS keys and
MCP key on the server. Remove temporary browser material after verification.
Close the tunnel and run `./stack down "$state"` on the host to stop service.
Stopping does not release cloud charges or delete the database.

## Encrypted cold recovery

Use a trusted external age recipient. Keep its private identity separate from
the host and backups. The operation stops service. Both encrypted files are
required. Store and process them only in an approved location. A physical
restore requires the same CPU architecture, Postgres image and source
revision. Use only a trusted backup, verify its provenance separately and
check certificate validity. Restore brings back app state and credentials.
GreenMail starts empty and reseeds its welcome message.

```sh
./stack backup "$state" "$HOME/eu-snapshot" "$AGE_RECIPIENT"
restored="$HOME/eu-restored"
./stack restore "$restored" "$HOME/eu-snapshot" "$IDENTITY_PATH"
./stack build "$restored"
./stack up "$restored"
./stack check "$restored"
```

Use a new directory for each recovery. Compare synthetic scheduled-send IDs
and statuses before and after restore, then rerun browser checks. Restore
refuses an existing target and a digest mismatch. Leave the source stopped.
Rollback by stopping the restored project and restarting the original with
its own checkout and unchanged state. Rotate by recreating fresh synthetic
state if credentials are compromised. Never run two copies of one queue.

## Milestone 1 verification

Use disposable synthetic state. Keep the existing German operator installation
and its backup source separate from any fresh migration rehearsal. Run
`./stack check "$state"` and the [dashboard test](web/README.md) first.
On an idle test project, run `./stack check-restart "$state"`. This stops
only the mail worker twice. It leaves GreenMail running, proves a due row
remains pending during downtime, then verifies the sent timestamp and a
single matching received attachment after another worker start. Do not
interrupt a shared queue. This covers downtime before dispatch, not a crash
between SMTP acceptance and database acknowledgement.

From the repository root, run the two offline provider suites.

```sh
node --permission --allow-fs-read=. self-host/eu-stack/oauth/routes.test.mjs
deno test --no-config --allow-env self-host/eu-stack/provider/read.test.ts
```

For a German run verify inventory using the approved operator IPv4 and
`node verify-host.mjs "$OPERATOR_IPV4" --mtls`. Use the
[operator checks](ingress/README.md) for dashboard and TLS verification.
Use a reviewed matching release for the [provider checks](proofs/README.md).
Record only the revision, region, time and pass or fail for each step.

| Live evidence | Completion criterion |
| --- | --- |
| German application | Matching revision passes the browser, TLS, mail, cancellation and worker restart checks in Germany. |
| External test mailbox | Real provider search, read, attachment and SMTP authentication pass. Verify immediate and scheduled delivery to dedicated test recipients separately with approval. |
| Gmail and Microsoft | Follow the [OAuth prerequisites](oauth/README.md) and confirm actual consent, callback, read, refresh, revocation and reconnection for each. |
| Background processing | Verify delivery, cancellation, duplicate prevention and provider renewal on the deployed worker. Record disabled jobs and unsupported operations. |

The offline suites use simulated providers. The isolated worker sends to
GreenMail only. Record the live evidence separately for every rehearsal.

### Falkenstein operator rehearsal, 15 December 2026

| UTC | Revision | Verified outcome |
| --- | --- | --- |
| 13:33–13:34 | Candidate later committed as 7b6765d1d | Disposable application passed dashboard, synthetic attachment, cancellation and single delivery after worker restart. |
| 13:51 | 95d9492f9 mail overlay | Existing private stack passed draft, immediate and scheduled delivery, attachment and replay checks. |
| Before 15:43 | c0dc40cf0 and 95d9492f9 | Dedicated external test mailbox passed IMAP search, read, attachment digest and SMTP self-delivery. The separate durable dispatcher survived database recreation without replay. |
| 15:43–15:49 | 88b3eac55 | Both providers passed consent, callback, mailbox metadata, refresh on restart, provider-side revocation, reconnect and dashboard refresh. The gateway denied signed-out reads. |

The two owner-approved accounts used [operator consent](oauth/deploy/README.md)
via registered localhost redirects. The German worker reads only the Gmail
profile address or Microsoft inbox folder ID and verifies identity. Positive
consent through the private hostname was not exercised. The regular private
dashboard cannot browse or send personal mail. The external delivery proof
uses a dedicated mailbox and a separate adapter. App cron and general
background jobs remain paused. The fixture dispatcher, backup and pruning,
external mailbox check and grant worker are separate. See [mail limits](mail/README.md)
for attachment restrictions. The replay test covers worker downtime before
dispatch. It gives no exactly-once guarantee if SMTP accepts a message before
the database records it.

The [hosted staging runbook](../../docs/runbooks/eu-staging.md) describes
the separate regional checks. Before production, review ingress, operator
access, external processors, keys, backups, logs, deletion, failover and
recovery across the full data path.
