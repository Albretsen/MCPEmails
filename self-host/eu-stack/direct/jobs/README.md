# Synthetic jobs on German public staging

This Compose project runs separately from the public gateway. Its only
database is the new German backend. A single worker invokes the shared
scheduled-send and triage dispatch handlers in process, waits for both
handlers to complete, then sleeps ten seconds. The worker never starts an
HTTP server. It does not enable database cron, old hosted jobs, real provider
connections, webhooks or push.

The dedicated worker has access to the internal PostgREST gateway and two
TLS sockets on a second internal network. Only the worker, its transient
check and the in-memory GreenMail server join that second network.
The fixture-only import map replaces the application's TCP connector only
inside the derived image. No staging service accepts real mail at these
addresses. Synthetic SMTP is local to GreenMail. This project cannot
exercise the public application's live provider connectors.

Dispatch reads and conditional updates, including stale leases, receive
additional PostgREST filters for the synthetic workspace and the two
fixed synthetic inbox IDs in `scope.ts`. These are application checks.
The worker uses a privileged backend credential. Keep the worker image,
release tree, local state and operator account private. The setup refuses
to replace an existing inbox whose settings conflict with the fixture.
A private test key permits only the two fixture inboxes and six scopes.

## Deploy

Run as deploy on eu-public-staging after starting the matching direct
backend release. Keep `../../mail/{compose.yml,fixture-only.ts,import-map.json}`
beside the direct tree. The root directory of the build context is eu-stack.

```sh
# Exactly once on a new project
./control init

# After each successful backend rollout, from the corresponding source
./control build
./control up
./control status
./control smoke

# Separate active synthetic test
./control check
```

The build derives its image from the active mcp image. Do not run it in
parallel with a backend build. Both tests require matching images and a
healthy worker, no host ports, internal networks and disabled Docker logs.
The smoke test checks the synthetic database metadata, disabled database
cron, both IMAP logins, folders and a TLS SMTP greeting without writing
messages or records. The active check invokes the authenticated MCP handler with generated mail and compares
the schedule, automation run and IMAP state. It leaves synthetic database
history, message and draft fixtures. Run only one check at a time.
GreenMail 2.1.5 may close IMAP on deletion of a previously populated
folder. The probe reuses SyntheticChecks for moves and tests folder
deletion on a new empty folder only. A health
tick indicates recent dispatch completion. Run the complete check to prove
SMTP, IMAP and an actual scheduled automation. `./control once` performs
a further real tick against these synthetic rows only.

## Rollback and recovery

Run `./control stop` to suspend dispatch while retaining the server,
database and files. Redeploy the matching earlier backend, then repeat
build, up and check from its corresponding release. Never repeat init.
The credentials and fixture CA are under the private encrypted
`~/eu-direct/state/jobs` directory. Keep this directory with the backend
state. The fixture leaf certificate lasts 360 days. Rotate it before
expiry. A restart of GreenMail loses synthetic messages and drafts. A
restart of just the worker preserves them. Queue and automation history
reside in PostgreSQL. Verify the fixture by rerunning the check after a
restart. Never route fixture.invalid to a real provider to restore access.

Local checks use `deno test --no-config scope_test.ts`, `deno lint *.ts`,
`deno fmt --check *.ts` and `shellcheck control`.


The application-only approval, editor, bulk and automation cards are
tested separately. From supabase/functions/mcp-server, run

```sh
deno test --no-config --cached-only --allow-env --allow-read --no-check mcp-app-{approvals,automation,bulk,drafts,drafts-lineage}.test.ts
```
